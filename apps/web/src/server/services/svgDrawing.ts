// Drawing an SVG attachment as images (shared/uploads.ts › svgImage). An SVG can run script when a browser opens it, so
// todoi never serves one as itself: the server draws it with librsvg (in sharp), which runs no script and loads nothing
// outside the file, and serves the drawing instead: a thumbnail like any image's (covers, tiles, the Cover picker) and
// a larger view for the Lightbox and Open (routes/attachments.ts). Download gives the SVG.
//
// The drawing is made in a child process that is killed when it takes too long: a few kilobytes of blur filters keep
// librsvg busy for many seconds (for minutes with more of them), and nothing interrupts it inside a process. The child
// gets the bytes on stdin and no secrets in its environment.
//
// Text. librsvg draws it through pango and fontconfig, which the child sees with the fonts in src/server/fonts and no
// others (fonts.conf there): Liberation Sans, Serif and Mono for Arial and Helvetica, Times and Courier (they share
// their metrics), Inter, and Liberation Sans for a family it doesn't have. So a drawing looks the same in development,
// tests and the image (which has no fonts of its own), and nothing outside that folder is read as a font: librsvg
// ignores @font-face, and a family is only a name to match. Built, the folder is beside the bundle (build:server).
//
// Sizing. A vector has no pixels of its own, so only its shape is kept, and it is drawn at the view's size on its longer
// side whatever size it gives itself: a 24px icon and a 100000px plan both come out sharp and 2048px long. The shape is
// its viewBox's; without one, its width and height's (in any absolute unit), given to it as a viewBox of as many CSS
// pixels, as a browser maps them; without those either (none, one, or relative ones such as 100%), what it draws,
// measured by drawing it once small (prepareSvg). librsvg scales a drawing only through a viewBox: without one it drew a
// larger blank canvas with the drawing at its own size in a corner. One with nothing to draw (a zero width, height or
// viewBox, under a pixel, nothing visible) has no drawing and stays a file.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { setPriority } from "node:os";
import { join } from "node:path";

import { svgRootAt } from "../../shared/uploads";

/** The longer side of the view, the drawing the Lightbox and Open show (the thumbnail is made from it). */
export const SVG_VIEW_MAX_PX = 2048;
/**
 * The most a view may take, counted toward its uploader's quota (thumbnails.ts reservedDerivedBytes, budgetOf). Drawings measured
 * come to 10–100 kB, and one around a large photo to 750 kB; noise is what goes past it, a few bytes of feTurbulence
 * making 6 MB, and that is made smaller until it fits (the child's webp).
 */
export const SVG_VIEW_MAX_BYTES = 1024 * 1024;
/** How long one drawing may take before its process is killed; a heavy illustration takes a second or two. */
export const SVG_TIME_LIMIT_MS = 10_000;
/**
 * How much memory one drawing may hold. librsvg keeps each named filter result as a whole canvas (16 MB at 2048px) and
 * decodes each embedded image whole, so a few kilobytes of SVG can ask for gigabytes; a heavy illustration takes a few
 * hundred megabytes.
 */
export const SVG_MEMORY_LIMIT_BYTES = 768 * 1024 * 1024;
/** What the child may send back: two WebPs within SVG_VIEW_MAX_PX. Anything larger is cut off and has no drawing. */
const MAX_OUTPUT_BYTES = 48 * 1024 * 1024;

export interface SvgDrawing {
  /** WebP, at most `viewPx` on its longer side */
  view: Uint8Array;
  /** WebP, at most `thumbPx` on its longer side */
  thumb: Uint8Array;
}

// The child: CommonJS run with `node -e`, given [sharp's path, view px, thumb px, max pixels, time limit, memory limit,
// fitAt, view max bytes, thumb max bytes] as its argument; `fitAt` is where to give the root a size when it has none of its own (prepareSvg), else -1. Exit 0 with a
// 4-byte view length, the view and the thumbnail on stdout; any other exit means it can't be drawn.
const CHILD = String.raw`
const [sharpPath, viewPx, thumbPx, maxPixels, timeLimit, memoryLimit, fitAt, viewMaxBytes, thumbMaxBytes] = JSON.parse(process.argv[1]);
// Its own limit too, in case the server is gone and can't kill it: librsvg runs on another thread, so this still fires.
setTimeout(() => process.exit(4), timeLimit).unref();
// And its memory, looked at often enough that it can't grow far past the limit in between (librsvg fills about a
// gigabyte a second at most).
setInterval(() => {
  if (process.memoryUsage.rss() > memoryLimit) process.exit(5);
}, 10).unref();
// On Linux, also the first process the kernel ends if memory runs out anyway, before the server or its database.
try {
  require("node:fs").writeFileSync("/proc/self/oom_score_adj", "1000");
} catch {}
const sharp = require(sharpPath);
sharp.cache(false);
sharp.concurrency(1);
const chunks = [];
process.stdin.on("data", (chunk) => chunks.push(chunk));
process.stdin.on("end", async () => {
  try {
    let svg = Buffer.concat(chunks);
    if (fitAt >= 0) {
      // No size of its own: it is given what it draws. librsvg measures that (its size, not where it is), so draw it
      // small from the origin over 16 times that (4096 at least), as a browser shows a drawing without a viewBox from there, and trim
      // what is empty around it; then again over that box, for its edges to the pixel. A pixel of the probe more each
      // side, for what antialiasing draws past them.
      const sized = (attributes) => Buffer.concat([svg.subarray(0, fitAt), Buffer.from(" " + attributes + " "), svg.subarray(fitAt)]);
      const probePx = 2048;
      // The part of [x, y, w, h] (user units) where something shows, drawn at probePx on its longer side; null for none
      const drawnIn = async (x, y, w, h) => {
        const pw = Math.max(1, Math.round((probePx * w) / Math.max(w, h))), ph = Math.max(1, Math.round((probePx * h) / Math.max(w, h)));
        const probe = await sharp(sized('width="' + pw + '" height="' + ph + '" viewBox="' + [x, y, w, h].join(" ") + '"'), { density: 72, failOn: "error" }).ensureAlpha().png({ compressionLevel: 1 }).toBuffer();
        if ((await sharp(probe).stats()).channels[3].max === 0) return null;
        const { info } = await sharp(probe).trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 0 }).toBuffer({ resolveWithObject: true });
        const ux = w / pw, uy = h / ph;
        return [x + (-(info.trimOffsetLeft || 0) - 1) * ux, y + (-(info.trimOffsetTop || 0) - 1) * uy, (info.width + 2) * ux, (info.height + 2) * uy];
      };
      const { width, height } = await sharp(svg, { limitInputPixels: false }).metadata();
      if (!(width > 0 && height > 0)) process.exit(2);
      const side = Math.max(16 * Math.max(width, height), 4096);
      const rough = await drawnIn(0, 0, side, side);
      if (!rough) process.exit(2);
      const [x, y, w, h] = (await drawnIn(...rough)) ?? rough;
      svg = sized('width="' + w + '" height="' + h + '" viewBox="' + [x, y, w, h].join(" ") + '"');
    }
    // Its longer side in pixels at a density (librsvg's own measure, nothing drawn yet, so not limited)
    const longerAt = async (density) => {
      const { format, width, height } = await sharp(svg, { density, limitInputPixels: false }).metadata();
      if (format !== "svg" || !(width > 0 && height > 0)) process.exit(2);
      return Math.max(width, height);
    };
    const within = (density) => Math.min(100000, Math.max(1, density));
    // Drawn at the view's size on its longer side; density is what scales a vector (72 is 1:1). A size in px, em or
    // a viewBox grows with it; one in cm, mm, pt or in with its square (libvips converts those at that dpi, then scales
    // again), and a mix of the two in between: so measure, and correct the density by how much it grew (one step for
    // either kind, a few for a mix).
    const natural = await longerAt(72);
    let density = within((72 * viewPx) / natural);
    let longer = await longerAt(density);
    for (let step = 0; step < 4 && Math.abs(longer - viewPx) > 2 && density !== 72; step++) {
      const growth = Math.log(longer / natural) / Math.log(density / 72);
      if (!(growth > 0)) break;
      density = within(72 * Math.pow(viewPx / natural, 1 / growth));
      longer = await longerAt(density);
    }
    const drawn = await sharp(svg, { density, limitInputPixels: maxPixels, failOn: "error" })
      .resize({ width: viewPx, height: viewPx, fit: "inside", withoutEnlargement: true })
      .png({ compressionLevel: 1 })
      .toBuffer();
    // Lossless keeps a drawing's edges and flat colors crisp at about the size of a lossy copy; a drawing full of
    // photos or gradients is many times larger lossless, so it takes the lossy one. One over maxBytes is noise (a few
    // bytes of feTurbulence fill megabytes): it is made at lower qualities, its transparency's too, then smaller, until
    // it fits, as thumbnails.ts does a thumbnail (webpWithin). One that fits only under 64px has no drawing.
    const webp = async (input, maxBytes) => {
      const [lossless, lossy] = await Promise.all([sharp(input).webp({ lossless: true }).toBuffer(), sharp(input).webp({ quality: 80 }).toBuffer()]);
      let out = lossless.length <= lossy.length * 1.5 ? lossless : lossy;
      if (out.length > maxBytes && lossy.length < out.length) out = lossy;
      for (const quality of [60, 40]) if (out.length > maxBytes) out = await sharp(input).webp({ quality, alphaQuality: quality }).toBuffer();
      if (out.length <= maxBytes) return out;
      const { width, height } = await sharp(input).metadata();
      // Its bytes go with its pixels: each step aims a little under
      for (let scale = 1; out.length > maxBytes; ) {
        scale *= Math.min(0.9, 0.9 * Math.sqrt(maxBytes / out.length));
        if (Math.max(width, height) * scale < 64) process.exit(6);
        out = await sharp(input).resize({ width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), fit: "fill" }).webp({ quality: 40, alphaQuality: 40 }).toBuffer();
      }
      return out;
    };
    const view = await webp(drawn, viewMaxBytes);
    const thumb = await webp(await sharp(drawn).resize({ width: thumbPx, height: thumbPx, fit: "inside", withoutEnlargement: true }).png({ compressionLevel: 1 }).toBuffer(), thumbMaxBytes);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(view.length);
    process.stdout.write(Buffer.concat([length, view, thumb]), () => process.exit(0));
  } catch {
    process.exit(3);
  }
});
`;

const sharpPath = () => createRequire(import.meta.url).resolve("sharp");

/**
 * The drawing fonts' configuration (src/server/fonts/fonts.conf): beside this file's folder in the source, beside the
 * bundle when built (dist-server/fonts). Without it nothing is drawn, rather than drawings missing their text.
 */
const FONTS_CONF = ["../fonts", "fonts"].map((dir) => join(import.meta.dirname, dir, "fonts.conf")).find((path) => existsSync(path));
if (!FONTS_CONF) console.error(`SVGs can't be drawn: their fonts aren't in ${join(import.meta.dirname, "fonts")} (npm run build:server copies them there)`);

/**
 * A length in CSS pixels ("24", "24px", "10cm", "72pt", "2em" at 16px; 0 for a zero one), or null for a relative or
 * unreadable one. Only a short value is read: the file is untrusted, and this runs in the server's own process.
 */
function lengthPx(value: string | undefined): number | null {
  if (!value || value.length > 64) return null;
  const found = /^\s*\+?((?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*(px|in|cm|mm|q|pt|pc|em|ex)?\s*$/i.exec(value);
  if (!found) return null;
  const perUnit: Record<string, number> = { "": 1, px: 1, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6, pt: 4 / 3, pc: 16, em: 16, ex: 8 };
  const px = Number(found[1]) * perUnit[(found[2] ?? "").toLowerCase()]!;
  return Number.isFinite(px) ? px : null;
}

const SPACE = " \t\r\n";
/**
 * The attributes of a start tag (text[from, end)) with where each is, read in one pass: no regular expression over the
 * file's own text, which could take quadratic time over a crafted tag in the server's process. An unquoted value or a
 * lone name is skipped, as librsvg's parser refuses them.
 */
function attributesIn(text: string, from: number, end: number): Map<string, { value: string; start: number; end: number }> {
  const attributes = new Map<string, { value: string; start: number; end: number }>();
  let at = from;
  const skipSpace = () => {
    while (at < end && SPACE.includes(text[at]!)) at++;
  };
  while (at < end) {
    skipSpace();
    const start = at;
    while (at < end && !(SPACE + "=/>").includes(text[at]!)) at++;
    const name = text.slice(start, at);
    skipSpace();
    if (text[at] !== "=") {
      if (at === start) at++;
      continue;
    }
    at++;
    skipSpace();
    const quote = text[at];
    if (quote !== '"' && quote !== "'") continue;
    const close = text.indexOf(quote, at + 1);
    if (close < 0 || close >= end) break;
    attributes.set(name, { value: text.slice(at + 1, close), start, end: close + 1 });
    at = close + 1;
  }
  return attributes;
}

/**
 * The SVG as it is drawn: one with a viewBox as it is (librsvg scales it through that); one without, but with an
 * absolute width and height, given a viewBox of as many CSS pixels; one with neither, stripped of the width and height
 * it has (relative ones) and drawn to fit what it draws (`fitAt`, where the child gives its root the size it measures).
 * A zero or unreadable size is kept: librsvg draws nothing for it, as a browser does. Edits go into the root's start tag
 * as bytes, so the rest of the file, its encoding included, is untouched. Null when there is no `<svg>` root.
 */
export function prepareSvg(svg: Uint8Array): { svg: Uint8Array; fitAt: number } | null {
  // One character per byte: the markup before and in the root's start tag is ASCII, so indexes are byte offsets.
  const text = Buffer.from(svg.buffer, svg.byteOffset, svg.byteLength).toString("latin1");
  const root = svgRootAt(text);
  if (root < 0) return null;
  const nameEnd = root + 4;
  let end = nameEnd;
  for (let quote = ""; end < text.length; end++) {
    const c = text[end]!;
    if (quote) quote = c === quote ? "" : quote;
    else if (c === '"' || c === "'") quote = c;
    else if (c === ">") break;
  }
  const attributes = attributesIn(text, nameEnd, end);
  const splice = (cuts: Array<{ start: number; end: number }>, insert: string) => {
    const parts = [svg.subarray(0, nameEnd), new TextEncoder().encode(` ${insert} `)];
    let from = nameEnd;
    for (const cut of [...cuts].sort((a, b) => a.start - b.start)) {
      parts.push(svg.subarray(from, cut.start));
      from = cut.end;
    }
    parts.push(svg.subarray(from));
    return new Uint8Array(Buffer.concat(parts));
  };
  if (attributes.has("viewBox")) return { svg, fitAt: -1 };
  const width = attributes.get("width"), height = attributes.get("height");
  const [w, h] = [lengthPx(width?.value), lengthPx(height?.value)];
  if (w && h) return { svg: splice([], `viewBox="0 0 ${w} ${h}"`), fitAt: -1 };
  // A size of zero draws nothing, as in a browser
  if (w === 0 || h === 0) return { svg, fitAt: -1 };
  return { svg: splice([width, height].filter((a) => a !== undefined), ""), fitAt: nameEnd };
}

/** A failure that says nothing about the file (the process couldn't start): it may be drawn on another try. */
export class SvgDrawingUnavailable extends Error {}

/**
 * The SVG drawn as a view (at most `viewPx` on its longer side and `viewMaxBytes`) and a thumbnail (at most `thumbPx`
 * and `thumbMaxBytes`, the view's by default), both WebP; null when it can't be drawn: it isn't an SVG, has no size,
 * doesn't parse, doesn't fit its bytes even small, or takes longer than `timeLimitMs` or more memory than
 * `memoryLimitBytes`. Rejects with SvgDrawingUnavailable when the drawing process can't start or its fonts are missing.
 */
export function drawSvg(
  source: Uint8Array,
  { viewPx = SVG_VIEW_MAX_PX, thumbPx, viewMaxBytes = SVG_VIEW_MAX_BYTES, thumbMaxBytes = viewMaxBytes, maxPixels, timeLimitMs = SVG_TIME_LIMIT_MS, memoryLimitBytes = SVG_MEMORY_LIMIT_BYTES }: { viewPx?: number; thumbPx: number; viewMaxBytes?: number; thumbMaxBytes?: number; maxPixels: number; timeLimitMs?: number; memoryLimitBytes?: number },
): Promise<SvgDrawing | null> {
  const prepared = prepareSvg(source);
  if (!prepared) return Promise.resolve(null);
  const { svg, fitAt } = prepared;
  if (!FONTS_CONF) return Promise.reject(new SvgDrawingUnavailable("its fonts are missing"));
  return new Promise((resolve, reject) => {
    // Its fonts only, through fontconfig on macOS too (pango's default there is Core Text, with the system's fonts);
    // HOME holds fontconfig's cache of them (fonts.conf).
    const env: Record<string, string> = { FONTCONFIG_FILE: FONTS_CONF, PANGOCAIRO_BACKEND: "fc" };
    for (const name of ["PATH", "HOME"] as const) if (process.env[name]) env[name] = process.env[name];
    const child = spawn(process.execPath, ["-e", CHILD, JSON.stringify([sharpPath(), viewPx, thumbPx, maxPixels, timeLimitMs, memoryLimitBytes, fitAt, viewMaxBytes, thumbMaxBytes])], { env, stdio: ["pipe", "pipe", "ignore"] });
    // At a low priority (niceness 10), set before it is given the SVG: a run of slow drawings takes only the CPU the API
    // and the database leave over. Raising it needs no privileges; where it can't be, it draws at the usual priority.
    try {
      if (child.pid) setPriority(child.pid, 10);
    } catch {
      // Drawn all the same
    }
    const chunks: Buffer[] = [];
    let size = 0;
    const timer = setTimeout(() => child.kill("SIGKILL"), timeLimitMs);
    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_OUTPUT_BYTES) child.kill("SIGKILL");
      else chunks.push(chunk);
    });
    // It may exit before it has read everything (it gave up early): the write's error says nothing more.
    child.stdin.on("error", () => undefined);
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(new SvgDrawingUnavailable(error.message));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const out = Buffer.concat(chunks);
      const viewLength = out.length >= 4 ? out.readUInt32BE(0) : 0;
      // Within their bytes too (the child makes them so): what the quota has room for is all they may take
      if (code !== 0 || size > MAX_OUTPUT_BYTES || !viewLength || 4 + viewLength >= out.length || viewLength > viewMaxBytes || out.length - 4 - viewLength > thumbMaxBytes) return resolve(null);
      resolve({ view: new Uint8Array(out.subarray(4, 4 + viewLength)), thumb: new Uint8Array(out.subarray(4 + viewLength)) });
    });
    child.stdin.end(svg);
  });
}
