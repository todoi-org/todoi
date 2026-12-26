// Thumbnails: one compressed WebP per image attachment, at most THUMB_MAX_PX on
// its longer side. Board covers, the overlay's cover and its attachment tiles show it; Open, Download and the
// full-size preview keep the original. Thumbnails are only ever made in the background, one at a time, so a board
// of covers never holds up a request or crowds a small server: when an image arrives (once its rows commit), and
// for an older image when it is first asked for (that request gets the original). Stored beside the original
// (uploads.ts thumbKeyOf) and removed with it (removeUpload).
//
// With the thumbnail comes the image's preview (ThumbHash, shared/thumbhash.ts): ~30 characters on the attachment row
// that the client draws as a blurred placeholder at once, while the thumbnail itself is still on its way. Covers carry
// it on their Item (services/items.ts › withRelations), so a board's placeholders arrive with its items.
//
// From the same small raster comes the image's focus (shared/focus.ts): where its subject is, so a card's cover strip
// shows the subject rather than whatever is in the image's middle. A few milliseconds per image, once.
//
// An SVG (shared/uploads.ts › svgImage) is drawn instead (services/svgDrawing.ts): its thumbnail comes from the drawing,
// which is kept beside it as its view (uploads.ts viewKeyOf), what the Lightbox and Open show in its place. Its preview's
// size is the view's: a vector has no size of its own to keep.
//
// What these files take counts toward the uploader's quota with the file (attachments.derived_bytes), and each has a
// most it may take (THUMB_MAX_BYTES, svgDrawing.ts SVG_VIEW_MAX_BYTES): a 200-byte SVG of noise would otherwise draw as
// 7 MB, and a guest's 4 MB of them take terabytes. A file's rows are made counting about what its images take
// (reservedDerivedBytes), so the upload's quota check counts them; make() then makes them within that and whatever
// else the quota has free (quota.ts derivedRoom), never past it, and puts in what it wrote.
import { and, eq, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";

import { focusOf, formatFocus } from "../../shared/focus";
import { rgbaToThumbHash, thumbHashToBase64, THUMBHASH_MAX_PX } from "../../shared/thumbhash";
import { previewType, showsAsImage, SNIFF_BYTES, svgImage, type ImagePreview } from "../../shared/uploads";
import { db, outsideTransaction } from "../db";
import { attachments, items } from "../db/schema";
import { takeItems } from "./lifecycle";
import { audienceOfUser, derivedRoom } from "./quota";
import { drawSvg, SVG_TIME_LIMIT_MS, SVG_VIEW_MAX_BYTES, SvgDrawingUnavailable, type SvgDrawing } from "./svgDrawing";
import { asBackground, withAudience } from "./storagePurpose";
import { derivedBytesOf, readUpload, removeUpload, saveDerived, thumbKeyOf, uploadExists, uploadHead, uploadImageInput, viewKeyOf } from "./uploads";

/** Sharp enough for a 2× card cover and the overlay's cover strip, small enough to load at once (~15–150 kB). */
export const THUMB_MAX_PX = 1024;
/**
 * The most a thumbnail may take. Photos measured come to 20–180 kB, a very grainy one to 220 kB, an SVG around a large
 * photo to 270 kB; noise goes past it (random pixels: 430 kB, with random transparency 1.4 MB), and is made smaller
 * until it fits (webpWithin).
 */
export const THUMB_MAX_BYTES = 384 * 1024;
const QUALITY = 75;
/** A bigger image (about 7,000 × 7,000) isn't decoded: it would hold too much memory on a small server. */
const MAX_INPUT_PIXELS = 50_000_000;

// Loaded on first use, so a server where sharp's native library won't load still starts and serves originals.
// One thread per image and no decoded-image cache: thumbnails are made one at a time, then left alone.
let loaded: Promise<typeof import("sharp").default | null> | undefined;
const loadSharp = () =>
  (loaded ??= import("sharp").then(
    ({ default: sharp }) => {
      sharp.cache(false);
      sharp.concurrency(1);
      return sharp;
    },
    (error: unknown) => {
      console.error("Thumbnails are off: sharp didn't load", error);
      return null;
    },
  ));

/** sharp didn't load: no thumbnail can be made, though the image may be fine. */
class ThumbnailsOff extends Error {}

/**
 * The thumbnail of an image as WebP, from its bytes or its file's path; null when it isn't an image todoi previews
 * (PNG, JPEG, GIF, WebP — a path's caller has sniffed it) or doesn't decode. EXIF orientation is applied and
 * metadata (location included) is dropped. A smaller image is re-encoded at its own size, never enlarged; a GIF
 * keeps its first frame. At most `maxBytes`: one that takes more is made smaller (webpWithin), or has none.
 * Throws ThumbnailsOff when sharp isn't there.
 */
export async function makeThumbnail(input: Uint8Array | string, maxBytes = THUMB_MAX_BYTES): Promise<Uint8Array | null> {
  if (typeof input !== "string" && !previewType(input)) return null;
  const sharp = await loadSharp();
  if (!sharp) throw new ThumbnailsOff();
  const thumbnail = () =>
    sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" }).rotate().resize({ width: THUMB_MAX_PX, height: THUMB_MAX_PX, fit: "inside", withoutEnlargement: true });
  try {
    let out: Buffer | null = await thumbnail().webp({ quality: QUALITY }).toBuffer();
    // Noise: decoded once more, only for such an image
    if (out.length > maxBytes) out = await webpWithin(sharp, await thumbnail().raw().toBuffer({ resolveWithObject: true }), maxBytes);
    return out && new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
  } catch {
    return null;
  }
}

/** The lossy qualities a WebP over its most is tried at (webpWithin; svgDrawing.ts's child tries the same), then smaller at the last */
const SHRINK_QUALITIES = [60, 40] as const;
/** Smaller than this on its longer side, a thumbnail shows nothing worth keeping: there is none */
const SHRINK_MIN_PX = 64;

/**
 * Raw pixels as a WebP within `maxBytes`: at lower qualities, its transparency's too, then smaller, each step aiming a
 * little under, as its bytes go with its pixels. Null when only one under SHRINK_MIN_PX would fit.
 */
async function webpWithin(sharp: typeof import("sharp").default, { data, info }: { data: Buffer; info: import("sharp").OutputInfo }, maxBytes: number): Promise<Buffer | null> {
  const pixels = () => sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } });
  let out: Buffer | null = null;
  for (const quality of SHRINK_QUALITIES) {
    out = await pixels().webp({ quality, alphaQuality: quality }).toBuffer();
    if (out.length <= maxBytes) return out;
  }
  const quality = SHRINK_QUALITIES.at(-1);
  for (let scale = 1; out && out.length > maxBytes; ) {
    scale *= Math.min(0.9, 0.9 * Math.sqrt(maxBytes / out.length));
    if (Math.max(info.width, info.height) * scale < SHRINK_MIN_PX) return null;
    out = await pixels()
      .resize({ width: Math.max(1, Math.round(info.width * scale)), height: Math.max(1, Math.round(info.height * scale)), fit: "fill" })
      .webp({ quality, alphaQuality: quality })
      .toBuffer();
  }
  return out;
}

/**
 * What an image's row counts for its thumbnail until it is made: more than 9 in 10 take less (399 real images: p75
 * 27 kB, p90 49 kB, p95 57 kB; 97 in 100 fit), and a quota full of photos keeps room for their files.
 */
export const THUMB_RESERVED_BYTES = 64 * 1024;
/** What an SVG's row counts for its view and thumbnail until they are drawn: 9 in 10 take less (84 real drawings: p75 84 kB, p90 144 kB). */
export const SVG_RESERVED_BYTES = 128 * 1024;

/**
 * What a row made for a file counts for the images made from it (make) until they are, by its first bytes: an image's
 * thumbnail, an SVG's view and thumbnail; 0 for a file that has none. About what they take, so the upload's quota check
 * counts them; make() keeps them within it and whatever else the quota has free, and puts what they take in its place.
 */
export const reservedDerivedBytes = (bytes: Uint8Array) => (previewType(bytes) ? THUMB_RESERVED_BYTES : svgImage(bytes) ? SVG_RESERVED_BYTES : 0);

/**
 * The most the images made from an upload may take together: their most (`caps`), within its uploader's room
 * (derivedRoom), but never less than a typical one (`floor`, what a new row reserves): a row from before derived files
 * counted (measured 0, nothing made yet) or an account the change put past its quota still gets its preview, at most that
 * much past the quota, instead of losing it for good (the "" mark is never asked again).
 */
const budgetOf = async (storageKey: string, caps: number, floor: number) => Math.min(caps, Math.max(floor, (await derivedRoom(storageKey)) ?? caps));

/** An avatar shows at a few dozen pixels: kept at this size, twice its largest place. */
export const AVATAR_MAX_PX = 256;

/**
 * An uploaded avatar as a small WebP (at most AVATAR_MAX_PX a side, upright, metadata dropped, never enlarged, a GIF's
 * first frame); the bytes as they came when sharp isn't there or can't read them, so an avatar is never refused for it.
 */
export async function shrinkAvatar(bytes: Uint8Array): Promise<Uint8Array> {
  const sharp = await loadSharp();
  if (!sharp) return bytes;
  try {
    const out = await sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" })
      .rotate()
      .resize({ width: AVATAR_MAX_PX, height: AVATAR_MAX_PX, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();
    return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
  } catch {
    return bytes;
  }
}

/**
 * The preview of an image: the ThumbHash of its thumbnail (what covers show, orientation applied), where its subject is
 * in it, and the size of the original as it shows, read from its header. Null when the thumbnail doesn't decode. Throws
 * ThumbnailsOff when sharp isn't there.
 */
export async function makePreview(thumbnail: Uint8Array, original: Uint8Array | string): Promise<ImagePreview | null> {
  const sharp = await loadSharp();
  if (!sharp) throw new ThumbnailsOff();
  try {
    const { data, info } = await sharp(thumbnail, { failOn: "error" })
      .resize({ width: THUMBHASH_MAX_PX, height: THUMBHASH_MAX_PX, fit: "inside", withoutEnlargement: true })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const meta = await sharp(original, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
    const { width, height } = meta.autoOrient ?? meta;
    if (!width || !height) return null;
    return { thumbhash: thumbHashToBase64(rgbaToThumbHash(info.width, info.height, data)), width, height, focus: formatFocus(focusOf(info.width, info.height, data)) };
  } catch {
    return null;
  }
}

/** A row still to be given its preview: one without a ThumbHash, or an image whose preview was made before it had a focus. */
const lacksPreview = or(isNull(attachments.thumbhash), and(ne(attachments.thumbhash, ""), isNull(attachments.focus)));

/**
 * Put the preview on the rows holding these bytes that lack it (or its focus), or (null) mark that they can't have one
 * (thumbhash "", and focus "" on a row that had a ThumbHash, so the backfill passes them by, after a restart too);
 * `undefined` leaves previews as they are. First, on every row holding the bytes (set aside ones too), what the files
 * made from them take on disk (derived_bytes), in place of what the rows reserved for them (reservedDerivedBytes): a
 * write no device hears of. The preview's is "quiet" (todoi.quiet_stamp, drizzle/): it stamps the rows and their Items
 * for the change feed, so devices fetch it, but keeps their versions, so an edit made meanwhile isn't refused as a
 * conflict. updated_at stays: nobody changed the attachment.
 *
 * Then whoever listens is told (onPreviewSaved): the preview is made outside any request, and it moves a cover that may
 * already be on screen (its focus).
 */
/**
 * Saves the preview, or that there is none. Open tabs are told of a preview, and of none for a file whose first bytes
 * look like an image (`looksLikeImage`): the tab that attached it shows its tile as an image until then (an SVG that
 * can't be drawn, an image that doesn't decode). Any other file showed as a file all along.
 */
async function savePreview(storageKey: string, preview: ImagePreview | null | undefined, { looksLikeImage = false } = {}): Promise<void> {
  const derivedBytes = await derivedBytesOf(storageKey);
  const saved = await db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('todoi.quiet_stamp', 'on', true)`);
    await takeItems(tx, inArray(items.id, tx.select({ id: attachments.itemId }).from(attachments).where(eq(attachments.storageKey, storageKey))));
    await tx
      .update(attachments)
      .set({ derivedBytes, updatedAt: sql`${attachments.updatedAt}` })
      .where(and(eq(attachments.storageKey, storageKey), sql`${attachments.derivedBytes} is distinct from ${derivedBytes}`));
    if (preview === undefined) return [];
    return tx
      .update(attachments)
      .set({ ...(preview ?? { thumbhash: sql`coalesce(${attachments.thumbhash}, '')`, focus: "" }), updatedAt: sql`${attachments.updatedAt}` })
      .where(and(eq(attachments.storageKey, storageKey), lacksPreview))
      .returning({ itemId: attachments.itemId });
  });
  if ((preview || looksLikeImage) && saved.length) await previewSaved?.(saved.map((row) => row.itemId)).catch((error: unknown) => console.warn(`thumbnail ${storageKey}: couldn't tell open tabs`, error));
}

let previewSaved: ((itemIds: string[]) => Promise<void>) | undefined;
/**
 * Who hears of each preview saved (and of none, for a file that looked like an image: savePreview), with the Items it is on (app.ts: the nudge to open tabs, events.ts › nudgeItemViewers, so a board takes the
 * placeholder and the cover's place now instead of at the next minute's refresh). Set from outside: events.ts reaches
 * this file through its own imports.
 */
export function onPreviewSaved(listener: (itemIds: string[]) => Promise<void>): void {
  previewSaved = listener;
}

/** The stored thumbnail of an upload, or null when it has none (yet). Never makes one: see thumbnailSoon. */
export const storedThumbnail = (storageKey: string) => readUpload(thumbKeyOf(storageKey));
/** An SVG's stored view (its drawing at up to SVG_VIEW_MAX_PX), or null when it has none (yet). Never makes one. */
export const storedView = (storageKey: string) => readUpload(viewKeyOf(storageKey));

/** Whether an upload's bytes are an SVG, by its first bytes; false when it's gone. */
export const isStoredSvg = async (storageKey: string) => {
  const head = await uploadHead(storageKey, SNIFF_BYTES);
  return !!head && svgImage(head);
};

/**
 * The SVG drawn (services/svgDrawing.ts), at the sizes covers and the Lightbox show, its view and thumbnail together
 * within `maxBytes`; null when it can't be. Throws ThumbnailsOff without sharp.
 */
async function drawStoredSvg(storageKey: string, maxBytes: number): Promise<SvgDrawing | null> {
  if (!(await loadSharp())) throw new ThumbnailsOff();
  const svg = await readUpload(storageKey);
  // From its bytes, never its path: librsvg would resolve an <image> it names beside it, among other people's uploads.
  if (!svg) return null;
  // The thumbnail a third, as it comes to in real drawings (p75 to p90), the view the rest; each within its own most.
  const thumbMaxBytes = Math.min(THUMB_MAX_BYTES, Math.floor(maxBytes / 3));
  try {
    return await drawSvg(svg, { thumbPx: THUMB_MAX_PX, viewMaxBytes: Math.min(SVG_VIEW_MAX_BYTES, maxBytes - thumbMaxBytes), thumbMaxBytes, maxPixels: MAX_INPUT_PIXELS });
  } catch (error) {
    // The process didn't start: nothing is known about the file, so it isn't marked; a later request or backfill tries again.
    if (error instanceof SvgDrawingUnavailable) throw new ThumbnailsOff();
    throw error;
  }
}

// Uploads that can't have a thumbnail (not an image, it doesn't decode, or it's gone), so asking again doesn't queue them
// again. Bounded: forgotten when it grows, which costs each one more try. (One without a preview is marked on its rows.)
const unusable = new Set<string>();

function markUnusable(storageKey: string) {
  if (unusable.size >= 10_000) unusable.clear();
  unusable.add(storageKey);
}

/**
 * The thumbnail, made unless it's there, then the preview unless the rows have it (`withPreview` false). Made within the
 * room its uploader's quota has for them (budgetOf), smaller if need be: one that fits only under 64px, like a file that
 * can't have them, is marked on its rows (`thumbhash` ""), so neither the backfill nor a /thumb request asks again.
 * Either way its rows then count what the files made from it take (savePreview), in place of what they reserved.
 */
async function make(storageKey: string, withPreview: boolean): Promise<void> {
  // Sniffed from its first bytes, so a large PDF is never read for nothing; Sharp reads only identified images.
  // Gone (null): removed meanwhile (its rows with it), or a row whose file is missing.
  const head = await uploadHead(storageKey, SNIFF_BYTES);
  const svg = !!head && !previewType(head) && svgImage(head);
  let thumb: Uint8Array | null = await storedThumbnail(storageKey);
  let view: Uint8Array | null = null;
  const raster = head && previewType(head) && (!thumb || withPreview) ? await uploadImageInput(storageKey) : null;
  if (!thumb) {
    const drawing = svg ? await drawStoredSvg(storageKey, await budgetOf(storageKey, THUMB_MAX_BYTES + SVG_VIEW_MAX_BYTES, SVG_RESERVED_BYTES)) : null;
    thumb = drawing?.thumb ?? (raster ? await makeThumbnail(raster, await budgetOf(storageKey, THUMB_MAX_BYTES, THUMB_RESERVED_BYTES)) : null);
    if (!thumb) {
      await savePreview(storageKey, withPreview ? null : undefined, { looksLikeImage: !!head && showsAsImage(head) });
      // Once that's written: had it failed, its rows would keep their reservation, and the backfill must ask again.
      return markUnusable(storageKey);
    }
    // The view first: a stored thumbnail says the drawing is done (routes/attachments.ts waits for it).
    if (drawing) {
      view = drawing.view;
      await saveDerived(view, viewKeyOf(storageKey));
    }
    await saveDerived(thumb, thumbKeyOf(storageKey));
    // Removed while it was being made (removeUpload takes the original first): don't leave the thumbnail behind.
    if (!(await uploadExists(storageKey))) return void (await removeUpload(storageKey));
  }
  if (!withPreview) return savePreview(storageKey, undefined);
  // An SVG shows at the size of its drawing, as the Lightbox shows its view; a missing view leaves the thumbnail's shape.
  const original = svg ? (view ?? (await storedView(storageKey)) ?? thumb) : (raster ?? thumb);
  await savePreview(storageKey, await makePreview(thumb, original));
}

interface Job {
  storageKey: string;
  withPreview: boolean;
  /** Whose file it is (its row's uploadedBy), for the drawing lane's turns; "" when not known, one turn for all of those */
  uploader: string;
  /** Someone is waiting on it (thumbnailFirst): it goes ahead of the others in its lane (in `drawings`, of its uploader's own) */
  first: boolean;
  /** Resolves once the job has run, whatever came of it */
  done: Promise<void>;
  finish: () => void;
}
/**
 * Jobs in the order they run, in two lanes: SVGs in their own (`drawings`), as each drawing may take seconds
 * (SVG_TIME_LIMIT_MS), so a run of them never holds up other images. `waiting` sends each SVG there when its turn
 * comes. `jobs` holds them by key, with the ones running, so a key is queued once.
 *
 * The drawing lane takes turns by uploader, each one's drawings in the order they came: next is whoever has used the
 * least drawing time lately (`drawn`), so someone who adds a few SVGs is never stuck behind someone else's hundred. A
 * request waiting on a drawing moves it ahead of its uploader's own, never ahead of anyone else's: asking for one's
 * own again and again gains nothing. The lane never waits while there is a drawing to make: a busy drawer takes only
 * the CPU nothing else wants, as each drawing runs at a low priority (svgDrawing.ts).
 */
const waiting: Job[] = [];
const drawings = new Map<string, Job[]>();
const jobs = new Map<string, Job>();
let working: Promise<void> | null = null;
let drawing: Promise<void> | null = null;

/** Drawing time used wears off by half in this long. */
export const DRAWING_HALF_LIFE_MS = 5 * 60_000;

/** The drawing time each uploader has used lately: `ms` as of `at` (performance.now()), halving every DRAWING_HALF_LIFE_MS. */
const drawn = new Map<string, { ms: number; at: number }>();
const drawnBy = (uploader: string, now: number) => {
  const used = drawn.get(uploader);
  return used ? used.ms * 2 ** ((used.at - now) / DRAWING_HALF_LIFE_MS) : 0;
};

/** Adds a drawing's time to its uploader's; forgets whoever hasn't drawn for an hour (down to a 4096th, as good as none). */
function charge(uploader: string, since: number) {
  const now = performance.now();
  drawn.set(uploader, { ms: drawnBy(uploader, now) + now - since, at: now });
  for (const [who, used] of drawn) if (now - used.at > 12 * DRAWING_HALF_LIFE_MS) drawn.delete(who);
}

/** The queue runs in whichever request started it: each file's requests count for the person whose file it is. */
const forUploader = async <T>(job: Job, ask: () => Promise<T>): Promise<T> => withAudience(job.uploader ? await audienceOfUser(db, job.uploader) : "account", ask);

async function run(job: Job): Promise<void> {
  try {
    await forUploader(job, () => asBackground(() => make(job.storageKey, job.withPreview)));
  } catch (error) {
    if (!(error instanceof ThumbnailsOff)) console.warn(`thumbnail ${job.storageKey}: failed`, error);
  } finally {
    jobs.delete(job.storageKey);
    job.finish();
  }
}

async function work(): Promise<void> {
  for (let job = waiting.shift(); job; job = waiting.shift()) {
    let svg: boolean;
    try {
      svg = await forUploader(job, () => isStoredSvg(job.storageKey));
    } catch (error) {
      // Refused by the storage guard, or unreadable: only this one is given up, and a later request asks again.
      console.warn(`thumbnail ${job.storageKey}: failed`, error);
      jobs.delete(job.storageKey);
      job.finish();
      continue;
    }
    if (!svg) {
      await run(job);
      continue;
    }
    let queue = drawings.get(job.uploader);
    if (!queue) drawings.set(job.uploader, (queue = []));
    if (job.first) queue.unshift(job);
    else queue.push(job);
    drawing ??= outsideTransaction(draw);
  }
  working = null;
}

async function draw(): Promise<void> {
  while (drawings.size) {
    const now = performance.now();
    // Whoever has drawn least lately; of equals, whoever queued first.
    let uploader = "", least = Infinity;
    for (const queued of drawings.keys()) {
      const used = drawnBy(queued, now);
      if (used < least) [uploader, least] = [queued, used];
    }
    const queue = drawings.get(uploader)!;
    const job = queue.shift()!;
    if (!queue.length) drawings.delete(uploader);
    await run(job);
    charge(uploader, now);
  }
  drawing = null;
}

/**
 * Make these uploads' thumbnails and previews in the background, one at a time (and an SVG's drawing beside them), each
 * once; the caller doesn't wait.
 * `withPreview: false` when the rows already have theirs (a thumbnail file that went missing). `first` puts them ahead
 * of the others still waiting (an SVG's, of its uploader's own), for someone waiting on them (thumbnailFirst).
 * `uploader`: whose files they are (their rows' uploadedBy), whose turn an SVG's drawing takes.
 */
export function thumbnailSoon(storageKeys: string[], { withPreview = true, first = false, uploader }: { withPreview?: boolean; first?: boolean; uploader?: string | null } = {}): void {
  for (const storageKey of storageKeys) {
    if (unusable.has(storageKey)) continue;
    let job = jobs.get(storageKey);
    if (job) {
      if (!first) continue;
      job.first = true;
      const lane = waiting.includes(job) ? waiting : (drawings.get(job.uploader) ?? []);
      const at = lane.indexOf(job);
      // Running already (or changing lanes, where it goes ahead), or at the front
      if (at <= 0) continue;
      lane.splice(at, 1);
      lane.unshift(job);
      continue;
    }
    let finish!: () => void;
    job = { storageKey, withPreview, uploader: uploader ?? "", first, done: new Promise<void>((resolve) => (finish = resolve)), finish };
    jobs.set(storageKey, job);
    if (first) waiting.unshift(job);
    else waiting.push(job);
  }
  // Outside any request transaction: the work runs after the request ends, on its own connection.
  if (!working && waiting.length) working = outsideTransaction(work);
}

/** How long a request waits for an SVG's drawing: one drawing, and the image being made when it asked. */
export const SVG_WAIT_MS = SVG_TIME_LIMIT_MS + 5_000;

/**
 * Make this upload's thumbnail next (an SVG's drawing, next of its uploader's), and wait for it, at most `ms`: for an
 * SVG, which has no original to show while its drawing is made. Resolves at once when it can't have one.
 */
export async function thumbnailFirst(storageKey: string, { withPreview = true, uploader, ms = SVG_WAIT_MS }: { withPreview?: boolean; uploader?: string | null; ms?: number } = {}): Promise<void> {
  thumbnailSoon([storageKey], { withPreview, uploader, first: true });
  const job = jobs.get(storageKey);
  if (!job) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([job.done, new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)))]);
  clearTimeout(timer);
}

/** Images that have no preview yet (uploaded before previews or before a focus came with one, or their making failed), at most this many per run. */
const BACKFILL_BATCH = 200;

/**
 * Queue the images still without a preview (the "image-previews" job, jobKinds.ts): ones attached before previews
 * existed, ones whose preview has no focus yet, and any whose making was cut short by a restart. A file that turns out not to be an image, or doesn't decode,
 * is marked so (make) and never asked again. Returns how many it queued.
 */
export async function queueMissingPreviews(limit = BACKFILL_BATCH): Promise<number> {
  const rows = await db
    .select({ storageKey: attachments.storageKey, uploader: attachments.uploadedBy })
    .from(attachments)
    // Images by the type or name the uploader gave: the bytes decide in make(), this only skips the obvious others.
    .where(and(lacksPreview, sql`(${attachments.mime} like 'image/%' or ${attachments.name} ~* '\\.(png|jpe?g|gif|webp|svg)$')`))
    .orderBy(sql`${attachments.createdAt} desc`)
    .limit(limit);
  const queued = rows.filter((row) => !unusable.has(row.storageKey) && !jobs.has(row.storageKey));
  for (const row of queued) thumbnailSoon([row.storageKey], { uploader: row.uploader });
  return queued.length;
}

/** Files measured at a time by measureDerivedBytes, and at most how many times a run */
const MEASURE_BATCH = 500, MEASURE_BATCHES = 20;

/**
 * Measure what the files made from uploads take on disk for the rows that don't say (derived_bytes null: from before
 * which counted only the file), a batch at a time (the "image-previews" job, jobKinds.ts). No device
 * hears of it (derived_bytes alone moves no version and stamps nothing). Returns how many uploads it measured.
 */
export async function measureDerivedBytes(): Promise<number> {
  let measured = 0;
  for (let batch = 0; batch < MEASURE_BATCHES; batch++) {
    const { rows } = await db.execute<{ key: string }>(
      sql`select ${attachments.storageKey} as key from ${attachments} where ${attachments.derivedBytes} is null limit ${MEASURE_BATCH}`,
    );
    if (!rows.length) break;
    const sizes: SQL[] = [];
    for (const { key } of rows) sizes.push(sql`(${key}, ${await derivedBytesOf(key)}::integer)`);
    await db.transaction(async (tx) => {
      await tx.execute(sql`update ${attachments} set derived_bytes = measured.bytes from (values ${sql.join(sizes, sql`, `)}) as measured(key, bytes) where ${attachments.storageKey} = measured.key and ${attachments.derivedBytes} is null`);
    });
    measured += rows.length;
    if (rows.length < MEASURE_BATCH) break;
  }
  return measured;
}

/** Resolves once every thumbnail queued so far is made (tests). */
export async function thumbnailsSettled(): Promise<void> {
  // Work queued meanwhile runs in the same pass, or in a new one, in either lane: wait for each.
  for (let pass = working ?? drawing; pass; pass = working ?? drawing) await pass;
}
