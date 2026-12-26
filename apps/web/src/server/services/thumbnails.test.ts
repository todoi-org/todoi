import { randomBytes } from "node:crypto";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { thumbHashFromBase64, thumbHashToApproximateAspectRatio, thumbHashToAverageRGBA } from "../../shared/thumbhash";
import { previewType } from "../../shared/uploads";
import { derivedRoom } from "./quota";
import { drawSvg, SVG_VIEW_MAX_BYTES, type SvgDrawing } from "./svgDrawing";
import { DRAWING_HALF_LIFE_MS, makePreview, makeThumbnail, onPreviewSaved, reservedDerivedBytes, SVG_RESERVED_BYTES, THUMB_MAX_BYTES, THUMB_RESERVED_BYTES, THUMB_MAX_PX, thumbnailFirst, thumbnailSoon, thumbnailsSettled } from "./thumbnails";
import { readUpload, saveDerived, uploadExists, uploadHead } from "./uploads";

// Storage and the database read the server configuration; making a thumbnail or a preview needs only the bytes. A
// preview saved updates one row, on Item "item1".
const saving = vi.hoisted(() => {
  const chain = { set: () => chain, where: () => chain, returning: async () => [{ itemId: "item1" }] };
  const rows = { from: () => rows, where: () => rows };
  return { tx: { execute: async () => undefined, select: () => rows, update: () => chain } };
});
vi.mock("../db", () => ({ db: { transaction: async (run: (tx: unknown) => unknown) => run(saving.tx) }, outsideTransaction: <T>(run: () => T) => run() }));
vi.mock("./uploads", () => ({
  readUpload: vi.fn(),
  removeUpload: vi.fn(),
  saveDerived: vi.fn(),
  thumbKeyOf: (k: string) => `${k}.thumb`,
  viewKeyOf: (k: string) => `${k}.view`,
  uploadExists: vi.fn(),
  uploadHead: vi.fn(),
  uploadImageInput: (k: string) => k,
  derivedBytesOf: async () => 0,
}));
vi.mock("./svgDrawing", async (original) => ({ ...(await original<typeof import("./svgDrawing")>()), drawSvg: vi.fn() }));
// No uploader's quota to keep unless a test says so
vi.mock("./quota", () => ({ derivedRoom: vi.fn(async () => null), audienceOfUser: vi.fn(async () => "account") }));
// The Item is locked before its file (routes/lockOrder.integration.test.ts, on a real database).
vi.mock("./lifecycle", () => ({ takeItems: vi.fn(async () => undefined) }));

const photo = (width: number, height: number, format: "jpeg" | "png" | "gif" = "jpeg", orientation?: number) => {
  let image = sharp({ create: { width, height, channels: 3, background: { r: 30, g: 120, b: 200 } } }).withMetadata(orientation ? { orientation } : {});
  image = format === "jpeg" ? image.jpeg({ quality: 95 }) : format === "png" ? image.png() : image.gif();
  return image.toBuffer().then((b) => new Uint8Array(b));
};

describe("makeThumbnail", () => {
  it("shrinks a large photo to WebP within THUMB_MAX_PX, keeping its shape", async () => {
    const original = await photo(4000, 3000);
    const thumb = (await makeThumbnail(original))!;
    expect(previewType(thumb)).toBe("image/webp");
    const meta = await sharp(thumb).metadata();
    expect([meta.width, meta.height]).toEqual([THUMB_MAX_PX, 768]);
    expect(thumb.byteLength).toBeLessThan(original.byteLength);
  });

  it("never enlarges a small image", async () => {
    const meta = await sharp((await makeThumbnail(await photo(300, 200, "png")))!).metadata();
    expect([meta.width, meta.height]).toEqual([300, 200]);
  });

  it("turns a photo upright by its EXIF orientation and drops the metadata", async () => {
    // Orientation 6: stored landscape, shown rotated 90° (a phone held upright)
    const thumb = (await makeThumbnail(await photo(2000, 1000, "jpeg", 6)))!;
    const meta = await sharp(thumb).metadata();
    expect([meta.width, meta.height]).toEqual([512, THUMB_MAX_PX]);
    expect(meta.orientation).toBeUndefined();
    expect(meta.exif).toBeUndefined();
  });

  it("reads an image from its file's path", async () => {
    const { mkdtemp, writeFile } = await import("node:fs/promises");
    const path = `${await mkdtemp(`${(await import("node:os")).tmpdir()}/thumb-`)}/photo.jpg`;
    await writeFile(path, await photo(2048, 1024));
    const meta = await sharp((await makeThumbnail(path))!).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["webp", THUMB_MAX_PX, 512]);
  });

  it("keeps a GIF's first frame", async () => {
    expect(previewType((await makeThumbnail(await photo(1200, 1200, "gif")))!)).toBe("image/webp");
  });

  it("has none for bytes that aren't a previewable image, or don't decode", async () => {
    expect(await makeThumbnail(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull();
    // A PNG signature in front of a script: sniffed as an image, refused by the decoder
    const fake = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new TextEncoder().encode("<script>alert(1)</script>")]);
    expect(await makeThumbnail(fake)).toBeNull();
  });
});

describe("a thumbnail's bytes", () => {
  // The two encoding-heavy tests get 30 s: on a loaded machine they pass 5 s (pre-push, 2026-12-23)
  /** Random pixels, transparency too: what no encoder shrinks, as an SVG's noise filter draws */
  const noise = async (width: number, height: number) => new Uint8Array(await sharp(randomBytes(width * height * 4), { raw: { width, height, channels: 4 } }).png().toBuffer());
  const grainy = async () => new Uint8Array(await sharp({ create: { width: 2000, height: 1500, channels: 3, background: "#808080", noise: { type: "gaussian", mean: 128, sigma: 20 } } }).jpeg({ quality: 90 }).toBuffer());

  it("are at most THUMB_MAX_BYTES: noise is made at a lower quality, then smaller, its shape and its preview's size kept", async () => {
    const original = await noise(1200, 900);
    const thumb = (await makeThumbnail(original))!;
    expect(thumb.byteLength).toBeLessThanOrEqual(THUMB_MAX_BYTES);
    const meta = await sharp(thumb).metadata();
    expect(meta.width).toBeLessThan(THUMB_MAX_PX);
    expect(meta.width! / meta.height!).toBeCloseTo(4 / 3, 1);
    expect(await makePreview(thumb, original)).toMatchObject({ width: 1200, height: 900 });
  }, 30_000);

  it("leave a photo's thumbnail as it was, and make one just over at a lower quality, at its full size", async () => {
    const original = await grainy();
    const plain = (await makeThumbnail(original, Number.MAX_SAFE_INTEGER))!;
    expect(await makeThumbnail(original)).toEqual(plain);
    const tight = (await makeThumbnail(original, plain.byteLength - 1))!;
    expect(tight.byteLength).toBeLessThan(plain.byteLength);
    expect((await sharp(tight).metadata()).width).toBe(THUMB_MAX_PX);
  }, 30_000);

  it("have none when only a sliver would fit", async () => {
    expect(await makeThumbnail(await noise(600, 600), 100)).toBeNull();
  });

  it("are reserved by the file's type, about what they take: a thumbnail for an image, with a view for an SVG, none for another file", async () => {
    expect(reservedDerivedBytes(await photo(10, 10, "png"))).toBe(64 * 1024);
    expect(reservedDerivedBytes(new TextEncoder().encode('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>'))).toBe(128 * 1024);
    // By the bytes, never the name or type: a PNG's name on text reserves nothing
    expect(reservedDerivedBytes(new TextEncoder().encode("just text"))).toBe(0);
  });
});

describe("an upload's images and its uploader's quota", () => {
  const svgOf = (key: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" id="${key}"/>`);
  beforeEach(() => {
    vi.mocked(uploadHead).mockImplementation(async (key) => svgOf(key));
    vi.mocked(readUpload).mockImplementation(async (key) => (key.includes(".") ? null : svgOf(key)));
    vi.mocked(uploadExists).mockResolvedValue(true);
    vi.mocked(drawSvg).mockReset().mockResolvedValue(null);
  });
  afterEach(() => vi.mocked(derivedRoom).mockResolvedValue(null));

  it("are made within the room it has for them: an SVG's thumbnail a third, its view the rest; within their most without an uploader", async () => {
    vi.mocked(derivedRoom).mockResolvedValue(300_000);
    thumbnailSoon(["room-tight"]);
    await thumbnailsSettled();
    expect(vi.mocked(drawSvg).mock.lastCall?.[1]).toMatchObject({ thumbMaxBytes: 100_000, viewMaxBytes: 200_000 });
    // Never less than what a new row reserves
    vi.mocked(derivedRoom).mockResolvedValue(3_000);
    thumbnailSoon(["room-none"]);
    await thumbnailsSettled();
    const { thumbMaxBytes, viewMaxBytes } = vi.mocked(drawSvg).mock.lastCall![1];
    expect(thumbMaxBytes! + viewMaxBytes!).toBe(SVG_RESERVED_BYTES);
    vi.mocked(derivedRoom).mockResolvedValue(null);
    thumbnailSoon(["room-open"]);
    await thumbnailsSettled();
    expect(vi.mocked(drawSvg).mock.lastCall?.[1]).toMatchObject({ thumbMaxBytes: THUMB_MAX_BYTES, viewMaxBytes: SVG_VIEW_MAX_BYTES });
  });

  it("makes a typical thumbnail when the quota has no room: a file never loses its preview for it", async () => {
    const { mkdtemp, writeFile } = await import("node:fs/promises");
    const dir = await mkdtemp(`${(await import("node:os")).tmpdir()}/room-`);
    const png = await photo(800, 600, "png");
    for (const name of ["full.png", "roomy.png"]) await writeFile(`${dir}/${name}`, png);
    vi.mocked(uploadHead).mockResolvedValue(png.subarray(0, 64));
    vi.mocked(derivedRoom).mockResolvedValue(0);
    thumbnailSoon([`${dir}/full.png`]);
    await thumbnailsSettled();
    vi.mocked(derivedRoom).mockResolvedValue(null);
    thumbnailSoon([`${dir}/roomy.png`]);
    await thumbnailsSettled();
    // As small as a row reserves, at most
    const full = vi.mocked(saveDerived).mock.calls.find(([, key]) => key === `${dir}/full.png.thumb`);
    expect(full?.[0].byteLength).toBeGreaterThan(0);
    expect(full![0].byteLength).toBeLessThanOrEqual(THUMB_RESERVED_BYTES);
    expect(saveDerived).toHaveBeenCalledWith(expect.any(Uint8Array), `${dir}/roomy.png.thumb`);
  });

  it("are asked for again when saving that a file has none failed: only a saved mark keeps it from the queue", async () => {
    const update = saving.tx.update;
    saving.tx.update = () => {
      throw new Error("The database is away");
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    thumbnailSoon(["unmarked"]);
    await thumbnailsSettled();
    expect(warn).toHaveBeenCalledWith("thumbnail unmarked: failed", expect.any(Error));
    saving.tx.update = update;
    warn.mockRestore();
    thumbnailSoon(["unmarked"]);
    await thumbnailsSettled();
    expect(drawSvg).toHaveBeenCalledTimes(2);
    // Saved this time: never asked again
    thumbnailSoon(["unmarked"]);
    await thumbnailsSettled();
    expect(drawSvg).toHaveBeenCalledTimes(2);
  });
});

describe("makePreview", () => {
  const previewOf = async (original: Uint8Array) => (await makePreview((await makeThumbnail(original))!, original))!;

  it("summarizes a photo in a short ThumbHash with its colour, and gives its full size", async () => {
    const preview = await previewOf(await photo(4000, 3000));
    expect([preview.width, preview.height]).toEqual([4000, 3000]);
    expect(preview.thumbhash.length).toBeLessThanOrEqual(40);
    const hash = thumbHashFromBase64(preview.thumbhash)!;
    expect(thumbHashToApproximateAspectRatio(hash)).toBeCloseTo(4 / 3, 0);
    // The photo is one flat blue (30, 120, 200)
    const { r, g, b, a } = thumbHashToAverageRGBA(hash);
    for (const [got, want] of [[r, 30], [g, 120], [b, 200]] as const) expect(Math.abs(got * 255 - want)).toBeLessThan(12);
    expect(a).toBe(1);
  });

  it("gives the size as the photo shows, turned upright by its EXIF orientation", async () => {
    const preview = await previewOf(await photo(2000, 1000, "jpeg", 6));
    expect([preview.width, preview.height]).toEqual([1000, 2000]);
    expect(thumbHashToApproximateAspectRatio(thumbHashFromBase64(preview.thumbhash)!)).toBeLessThan(1);
  });

  it("keeps an image's transparency in its hash", async () => {
    const png = new Uint8Array(await sharp({ create: { width: 400, height: 400, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0 } } }).composite([{ input: { create: { width: 200, height: 200, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 1 } } } }]).png().toBuffer());
    const preview = await previewOf(png);
    expect(thumbHashToAverageRGBA(thumbHashFromBase64(preview.thumbhash)!).a).toBeLessThan(1);
  });

  it("has none for bytes that don't decode", async () => {
    expect(await makePreview(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 3]))).toBeNull();
  });
});

describe("the thumbnail queue", () => {
  it("draws SVGs in a lane of their own: however long a drawing takes, other images' thumbnails don't wait for it", async () => {
    const { mkdtemp, writeFile } = await import("node:fs/promises");
    const photoPath = `${await mkdtemp(`${(await import("node:os")).tmpdir()}/queue-`)}/photo.png`;
    const png = await photo(800, 600, "png");
    await writeFile(photoPath, png);
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"/>');
    vi.mocked(uploadHead).mockImplementation(async (key) => (key === photoPath ? png.subarray(0, 64) : svg));
    vi.mocked(readUpload).mockImplementation(async (key) => (key.startsWith("logo") && !key.includes(".") ? Buffer.from(svg) : null));
    vi.mocked(uploadExists).mockResolvedValue(true);
    // Drawings that finish only when the test says so
    const finish: Array<(drawing: SvgDrawing) => void> = [];
    vi.mocked(drawSvg).mockImplementation(() => new Promise((resolve) => finish.push(resolve)));
    const drawing = { view: new Uint8Array([1]), thumb: new Uint8Array([2]) };

    thumbnailSoon(["logo1", "logo2", photoPath, "logo3"], { withPreview: false });
    await vi.waitFor(() => expect(saveDerived).toHaveBeenCalledWith(expect.any(Uint8Array), `${photoPath}.thumb`));
    // One drawing at a time, the photo's thumbnail made meanwhile
    expect(finish).toHaveLength(1);
    // Someone waiting for logo3 puts it ahead of logo2 in its lane
    const waited = thumbnailFirst("logo3", { withPreview: false });
    finish[0]!(drawing);
    await vi.waitFor(() => expect(finish).toHaveLength(2));
    finish[1]!(drawing);
    await waited;
    expect(saveDerived).toHaveBeenCalledWith(drawing.thumb, "logo3.thumb");
    expect(saveDerived).not.toHaveBeenCalledWith(drawing.thumb, "logo2.thumb");
    await vi.waitFor(() => expect(finish).toHaveLength(3));
    finish[2]!(drawing);
    await thumbnailsSettled();
    expect(saveDerived).toHaveBeenCalledWith(drawing.view, "logo2.view");
  });

  it("tells open tabs when a file that looked like an image has none: the tab that attached it shows an image tile until then", async () => {
    const told: string[][] = [];
    onPreviewSaved(async (itemIds) => void told.push(itemIds));
    const heads: Record<string, Uint8Array> = {
      "heavy.svg": new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'),
      "broken.png": new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]),
      "notes.txt": new TextEncoder().encode("not an image"),
    };
    vi.mocked(uploadHead).mockImplementation(async (key) => heads[key] ?? null);
    vi.mocked(readUpload).mockImplementation(async (key) => (heads[key] ? Buffer.from(heads[key]) : null));
    // Too heavy to draw
    vi.mocked(drawSvg).mockResolvedValue(null);
    for (const key of Object.keys(heads)) {
      told.length = 0;
      thumbnailSoon([key]);
      await thumbnailsSettled();
      expect(told, key).toEqual(key === "notes.txt" ? [] : [["item1"]]);
    }
  });

  // Each test's uploaders are its own: the time they draw is kept as long as the module.
  describe("drawing lane turns", () => {
    const svgOf = (key: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" id="${key}"/>`);
    const started: Array<{ key: string; finish: () => void }> = [];
    const drawn = () => started.map((s) => s.key);
    const queue = (keys: string[], uploader: string) => thumbnailSoon(keys, { withPreview: false, uploader });
    /** Lets the queue go on to its next drawing, the clock standing still */
    const settle = async () => {
      for (let i = 0; i < 10; i++) await new Promise((resolve) => setImmediate(resolve));
    };
    /** The drawing under way takes `ms`, then the lane goes on */
    const takes = async (ms: number) => {
      vi.advanceTimersByTime(ms);
      started.at(-1)!.finish();
      await settle();
    };

    beforeEach(() => {
      // A clock that moves when a test says so, drawings that end when it says so
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
      started.length = 0;
      vi.mocked(uploadHead).mockImplementation(async (key) => svgOf(key));
      // The SVG, with no thumbnail ("key.thumb") yet
      vi.mocked(readUpload).mockImplementation(async (key) => (key.includes(".") ? null : svgOf(key)));
      vi.mocked(uploadExists).mockResolvedValue(true);
      vi.mocked(drawSvg).mockImplementation(
        (svg) => new Promise((resolve) => started.push({ key: /id="(\w+)"/.exec(Buffer.from(svg).toString())![1]!, finish: () => resolve({ view: new Uint8Array([1]), thumb: new Uint8Array([2]) }) })),
      );
    });
    afterEach(() => vi.useRealTimers());

    it("go to whoever has drawn least lately, each one's in the order they came: a few SVGs aren't stuck behind someone else's many", async () => {
      queue(["many1", "many2", "many3", "many4"], "busy");
      await settle();
      queue(["few1", "few2"], "brief");
      // Each of busy's takes 10 s, each of brief's half a second
      await takes(10_000);
      await takes(500);
      await takes(500);
      expect(drawn()).toEqual(["many1", "few1", "few2", "many2"]);
      for (let i = 0; i < 3; i++) await takes(10_000);
      await thumbnailsSettled();
      expect(drawn()).toEqual(["many1", "few1", "few2", "many2", "many3", "many4"]);
    });

    it("put a drawing someone waits for ahead of its uploader's own, never ahead of anyone else's", async () => {
      queue(["pile1", "pile2", "pile3"], "piler");
      await settle();
      queue(["mine1"], "other");
      // pile3's /thumb, asked again and again, puts it ahead of pile2 only; so does one for pile4, not queued till then
      const waited = [thumbnailFirst("pile3", { withPreview: false, uploader: "piler" }), thumbnailFirst("pile3", { withPreview: false, uploader: "piler" })];
      waited.push(thumbnailFirst("pile4", { withPreview: false, uploader: "piler" }));
      await takes(10_000);
      for (let i = 0; i < 3; i++) await takes(1_000);
      await Promise.all(waited);
      expect(drawn()).toEqual(["pile1", "mine1", "pile4", "pile3", "pile2"]);
      await takes(1_000);
      await thumbnailsSettled();
    });

    it("let the drawing time used wear off, by half every DRAWING_HALF_LIFE_MS", async () => {
      queue(["early1"], "earlier");
      await settle();
      await takes(20_000);
      vi.advanceTimersByTime(DRAWING_HALF_LIFE_MS);
      queue(["late1", "late2"], "later");
      await settle();
      queue(["early2"], "earlier");
      await takes(12_000);
      // earlier's 20 s are down to under 10 s, less than later's 12 s: early2 goes ahead of late2, queued before it
      expect(drawn()).toEqual(["early1", "late1", "early2"]);
      await takes(0);
      await takes(0);
      await thumbnailsSettled();
      expect(drawn()).toEqual(["early1", "late1", "early2", "late2"]);
    });

    it("go on after a file that can't be read, as when the storage guard refuses its uploader", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.mocked(uploadHead).mockRejectedValueOnce(new Error("refused"));
      queue(["refused1", "next1"], "someone");
      await settle();
      await takes(10);
      await thumbnailsSettled();
      expect(drawn()).toEqual(["next1"]);
    });

    it("never wait while there is one to make: whoever has drawn the most still goes on when alone", async () => {
      queue(["blur1", "blur2"], "blurry");
      await settle();
      // As long as many drawings
      await takes(120_000);
      expect(drawn()).toEqual(["blur1", "blur2"]);
      await takes(10_000);
      await thumbnailsSettled();
    });
  });
});
