// Focus — where an image's subject is, so a crop of it (a board card's cover strip) can be placed over the subject
// instead of over the image's middle or its top. Found once per image by the server from the small raster it already
// decodes for the ThumbHash (services/thumbnails.ts), kept on the attachment row as two percentages and applied by the
// browser as an `object-position` (focusPosition below): no second image, no model, nothing per request.
//
// A focal point with the image is what Mastodon, WordPress, Shopify and imgix keep (set by hand there); finding one
// without a neural network is what libvips' and smartcrop.js' "attention" crop and Thumbor's feature detection do. This
// is that cheap end, on two cues from the salient-object literature that need no training:
//
//   1. Enclosed: what joins the image's edge without a step in colour is background (sky, a wall, a page, however it
//      shades); what a path from the edge must climb into is not. The minimum barrier distance (Zhang et al. 2015).
//   2. Unlike the sides: a pixel far in colour from what is common along the image's sides, one side left out, so a
//      subject that runs off one side still counts ("boundary contrast", the same paper's second cue).
//
// The map is smoothed, its floor is removed (a texture everywhere is no subject) and it is weighed towards the middle.
// A crop that fills its frame loses one axis only, so each axis is answered by itself: the densest band of the map's
// row (column) sums, about as tall (wide) as a card's strip shows, settled on that band's own centre of mass; a
// subject taller than the band is shown from its top. The answer leaves the middle only as far as the map is sure:
// a page of text, a pattern or a busy scene stays near 50, 50, which is where photographs put their subject anyway.
// No faces or skin tones are looked for: that takes a model to do fairly.
//
// Work: a dozen passes over at most THUMBHASH_MAX_PX² = 10,000 pixels, about 4 ms per image beside the thumbnail's own
// decode and encode (tens to hundreds).

/** Where an image's subject is: percentages (0–100) of its width and height as it shows. 50, 50 is its middle. */
export interface Focus {
  x: number;
  y: number;
}

/** A focus as it is stored and sent: "x,y" in whole percentages ("62,55"). */
export const formatFocus = (focus: Focus): string => `${Math.round(focus.x)},${Math.round(focus.y)}`;

/** The focus a stored value holds; null for none (not looked for yet, "" for an image that has none) or anything else. */
export function parseFocus(stored: string | null | undefined): Focus | null {
  const found = stored ? /^(\d{1,3}),(\d{1,3})$/.exec(stored) : null;
  if (!found) return null;
  const [x, y] = [Number(found[1]), Number(found[2])];
  return x <= 100 && y <= 100 ? { x, y } : null;
}

/** What a strip as wide as a card shows of an image, as width / height: the band a focus is looked for in. */
const STRIP_ASPECT = 2.2;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smoothstep = (lo: number, hi: number, v: number) => {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};

/** sRGB bytes to OKLab (Björn Ottosson), the space colour distances are measured in. */
function toOklab(w: number, h: number, rgba: ArrayLike<number>): { L: Float32Array; A: Float32Array; B: Float32Array; alpha: Float32Array } {
  const n = w * h;
  const L = new Float32Array(n);
  const A = new Float32Array(n);
  const B = new Float32Array(n);
  const alpha = new Float32Array(n);
  const linear = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const c = i / 255;
    linear[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }
  for (let i = 0; i < n; i++) {
    const r = linear[rgba[i * 4]!]!;
    const g = linear[rgba[i * 4 + 1]!]!;
    const b = linear[rgba[i * 4 + 2]!]!;
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    L[i] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
    A[i] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    B[i] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    alpha[i] = rgba[i * 4 + 3]! / 255;
  }
  return { L, A, B, alpha };
}

/** A box blur of `radius` pixels, edges repeated: two passes of running sums. */
function blur(src: Float32Array, w: number, h: number, radius: number): Float32Array {
  if (radius < 1) return src;
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  const span = radius * 2 + 1;
  for (let y = 0; y < h; y++) {
    let sum = 0;
    for (let k = -radius; k <= radius; k++) sum += src[y * w + clamp(k, 0, w - 1)]!;
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = sum / span;
      sum += src[y * w + Math.min(w - 1, x + radius + 1)]! - src[y * w + Math.max(0, x - radius)]!;
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let k = -radius; k <= radius; k++) sum += tmp[clamp(k, 0, h - 1) * w + x]!;
    for (let y = 0; y < h; y++) {
      out[y * w + x] = sum / span;
      sum += tmp[Math.min(h - 1, y + radius + 1) * w + x]! - tmp[Math.max(0, y - radius) * w + x]!;
    }
  }
  return out;
}

/** The value below which `q` (0–1) of the values lie. */
function quantile(values: Float32Array, q: number): number {
  const sorted = Float32Array.from(values).sort();
  return sorted[clamp(Math.round(q * (sorted.length - 1)), 0, sorted.length - 1)] ?? 0;
}

/** The four sides of an image's outer ring, each with the colours common in it. */
type Side = Array<[number, number, number]>;

/**
 * The colours common along each side of the image, as its background is likely to be there: the side's pixels gathered
 * in coarse OKLab cells, those holding a fair share of the side kept. A side that is all transparent has none.
 */
function sideColours(w: number, h: number, L: Float32Array, A: Float32Array, B: Float32Array, alpha: Float32Array): Side[] {
  const t = Math.max(1, Math.round(Math.min(w, h) * 0.05));
  const sides: Array<Map<number, [number, number, number, number]>> = [new Map(), new Map(), new Map(), new Map()];
  const totals = [0, 0, 0, 0];
  const add = (side: number, i: number) => {
    if (alpha[i]! < 0.5) return;
    totals[side]!++;
    const key = Math.round(L[i]! / 0.1) * 10_000 + Math.round(A[i]! / 0.05 + 50) * 100 + Math.round(B[i]! / 0.05 + 50);
    const cell = sides[side]!.get(key) ?? [0, 0, 0, 0];
    cell[0] += L[i]!;
    cell[1] += A[i]!;
    cell[2] += B[i]!;
    cell[3]++;
    sides[side]!.set(key, cell);
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (y < t) add(0, i);
      if (y >= h - t) add(1, i);
      if (x < t) add(2, i);
      if (x >= w - t) add(3, i);
    }
  }
  return sides.map((cells, side) =>
    [...cells.values()]
      .filter((c) => c[3] >= totals[side]! * 0.08)
      .sort((a, b) => b[3] - a[3])
      .slice(0, 6)
      .map((c): [number, number, number] => [c[0] / c[3], c[1] / c[3], c[2] / c[3]]),
  );
}

/**
 * The minimum barrier distance of every pixel to the image's edge in one channel (Zhang et al., "Minimum Barrier
 * Salient Object Detection at 80 FPS", 2015): over the paths from the pixel to the edge, the least range of values a
 * path crosses. What joins the edge without a step (sky, a wall, a floor, however it shades) is near 0; what a path
 * must climb into is high. Approximated as the paper does, by three raster scans. Transparent pixels count as edge.
 */
function barrierDistance(channel: Float32Array, w: number, h: number, alpha: Float32Array): Float32Array {
  const n = w * h;
  const D = new Float32Array(n).fill(Infinity);
  const hi = Float32Array.from(channel);
  const lo = Float32Array.from(channel);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x === 0 || y === 0 || x === w - 1 || y === h - 1 || alpha[y * w + x]! < 0.5) D[y * w + x] = 0;
  const relax = (i: number, j: number) => {
    const v = channel[i]!;
    const top = Math.max(hi[j]!, v);
    const bottom = Math.min(lo[j]!, v);
    if (top - bottom < D[i]!) {
      D[i] = top - bottom;
      hi[i] = top;
      lo[i] = bottom;
    }
  };
  for (let pass = 0; pass < 3; pass++) {
    if (pass % 2 === 0) {
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          if (x > 0) relax(i, i - 1);
          if (y > 0) relax(i, i - w);
        }
    } else {
      for (let y = h - 1; y >= 0; y--)
        for (let x = w - 1; x >= 0; x--) {
          const i = y * w + x;
          if (x < w - 1) relax(i, i + 1);
          if (y < h - 1) relax(i, i + w);
        }
    }
  }
  return D;
}

/**
 * How much each pixel of a small image (RGBA bytes, w × h) is likely to be of its subject: 0 for background, up to
 * about 1. Exported for tests and for looking at it; focusOf is what callers want.
 */
export function saliencyOf(w: number, h: number, rgba: ArrayLike<number>): Float32Array {
  const n = w * h;
  const lab = toOklab(w, h, rgba);
  const { alpha } = lab;
  // A light blur first: JPEG noise and single-pixel detail are no colour of their own
  const L = blur(lab.L, w, h, 1);
  const A = blur(lab.A, w, h, 1);
  const B = blur(lab.B, w, h, 1);

  const dL = barrierDistance(L, w, h, alpha);
  const dA = barrierDistance(A, w, h, alpha);
  const dB = barrierDistance(B, w, h, alpha);
  const sides = sideColours(w, h, L, A, B, alpha).filter((side) => side.length);

  let clear = 0;
  for (let i = 0; i < n; i++) if (alpha[i]! < 0.5) clear++;
  const cutOut = clear > n * 0.05;

  const raw = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    // Enclosed: a step in lightness counts for less than one in colour (a shadow, a highlight)
    const enclosed = smoothstep(0.04, 0.3, 0.6 * dL[i]! + dA[i]! + dB[i]!);
    // Unlike the sides: the distance to each side's nearest colour, the farthest side left out, so a subject that
    // runs off one side (and so is that side's colour) still stands out from the other three.
    let sum = 0;
    let farthest = 0;
    for (const side of sides) {
      let nearest = Infinity;
      for (const [l, a, b] of side) nearest = Math.min(nearest, Math.hypot((L[i]! - l) * 0.6, A[i]! - a, B[i]! - b));
      const d = smoothstep(0.05, 0.25, nearest);
      sum += d;
      if (d > farthest) farthest = d;
    }
    const unlike = sides.length > 1 ? (sum - farthest) / (sides.length - 1) : 0;
    const vivid = smoothstep(0.05, 0.22, Math.hypot(A[i]!, B[i]!));
    const found = (0.5 * enclosed + 0.5 * unlike) * (0.8 + 0.2 * vivid);
    // A cut-out says itself what its subject is: whatever it draws
    raw[i] = (cutOut ? 0.6 + 0.4 * found : found) * alpha[i]!;
  }
  const smooth = blur(raw, w, h, Math.max(1, Math.round(Math.max(w, h) * 0.03)));
  // What half the image has is its floor, not its subject
  const floor = cutOut ? 0 : quantile(smooth, 0.5);
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const dx = cx ? (x - cx) / cx : 0;
      const dy = cy ? (y - cy) / cy : 0;
      const middle = 0.5 + 0.5 * Math.exp(-(dx * dx + dy * dy) / 0.72);
      smooth[i] = Math.max(0, smooth[i]! - floor) * middle;
    }
  }
  return smooth;
}

/**
 * How sure a map is that it holds a subject (0–1): by how much of the image its saliency would cover at full strength,
 * or, for a small subject, by how strong its strongest part is while that part is more than a speck (a watermark, a
 * highlight on a page).
 */
function sureOf(map: Float32Array): number {
  let total = 0;
  let peak = 0;
  for (const v of map) {
    total += v;
    if (v > peak) peak = v;
  }
  let strong = 0;
  for (const v of map) if (v > peak * 0.5) strong++;
  const n = map.length || 1;
  return Math.max(smoothstep(0.004, 0.03, total / n), smoothstep(0.3, 0.55, peak) * smoothstep(0.008, 0.015, strong / n));
}

/**
 * Along one axis: the centre (0–1) of the densest band of `sums` that is `share` of the axis long, settled on its own
 * centre of mass, and drawn back to the middle as far as the band holds no more than any other would. With `peaks`
 * (each row's strongest pixel; the vertical axis only): a subject taller than the band is shown from its top rather
 * than around its middle, since what tells a subject apart (a face, a title, a roofline) is more often up there.
 */
function densestBand(sums: Float64Array, share: number, sure: number, peaks?: Float32Array): number {
  const n = sums.length;
  let total = 0;
  for (const v of sums) total += v;
  if (n < 2 || total <= 0) return 0.5;
  const size = clamp(Math.round(n * share), 1, n);
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i]! + sums[i]!;
  const mass = (from: number) => prefix[from + size]! - prefix[from]!;
  let start = 0;
  for (let from = 1; from + size <= n; from++) if (mass(from) > mass(start) + 1e-12) start = from;
  // Mean shift: move the band onto the centre of what it holds, a few times
  let centre = start + size / 2;
  for (let step = 0; step < 4; step++) {
    const from = clamp(Math.round(centre - size / 2), 0, n - size);
    let m = 0;
    let at = 0;
    for (let i = from; i < from + size; i++) {
      m += sums[i]!;
      at += sums[i]! * (i + 0.5);
    }
    if (m <= 0) break;
    centre = at / m;
  }
  if (peaks) {
    // The subject's run along the axis: outwards from the centre while a row still holds something of the subject (by
    // its strongest pixel, not its sum: a head is narrower than the shoulders under it, and no less the subject)
    let strongest = 0;
    for (const v of peaks) strongest = Math.max(strongest, v);
    const part = strongest * 0.2;
    const at = clamp(Math.floor(centre), 0, n - 1);
    let top = at;
    while (top > 0 && peaks[top - 1]! > part) top--;
    let end = at;
    while (end < n - 1 && peaks[end + 1]! > part) end++;
    if (peaks[at]! > part && end + 1 - top > size) centre = Math.min(centre, centre + (top - n * 0.03 + size / 2 - centre) * 0.75);
  }
  const from = clamp(Math.round(centre - size / 2), 0, n - size);
  const held = mass(from) / total;
  const expected = size / n;
  const gathered = expected >= 1 ? 0 : clamp((held - expected) / (0.5 * (1 - expected)), 0, 1);
  return 0.5 + (centre / n - 0.5) * gathered * sure;
}

/**
 * Where the subject of a small image is (RGBA bytes, w × h, as rgbaToThumbHash takes them). Always answers: the middle
 * for an image without one.
 */
export function focusOf(w: number, h: number, rgba: ArrayLike<number>): Focus {
  if (w < 1 || h < 1 || rgba.length < w * h * 4) return { x: 50, y: 50 };
  const map = saliencyOf(w, h, rgba);
  const rows = new Float64Array(h);
  const cols = new Float64Array(w);
  const rowPeaks = new Float32Array(h);
  let total = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = map[y * w + x]!;
      rows[y]! += v;
      cols[x]! += v;
      if (v > rowPeaks[y]!) rowPeaks[y] = v;
      total += v;
    }
  }
  const sure = sureOf(map);
  const aspect = w / h;
  // A strip wider than the image crops its height; one narrower crops its width. Each axis is asked as a card would.
  const x = densestBand(cols, clamp(STRIP_ASPECT / aspect, 0.3, 0.8), sure);
  const y = densestBand(rows, clamp(aspect / STRIP_ASPECT, 0.3, 0.8), sure, rowPeaks);
  return { x: Math.round(x * 100), y: Math.round(y * 100) };
}

/**
 * The `object-position` (and `background-position`) that puts a strip's image over its focus: for an image that fills
 * a frame as wide as itself and `height` tall (`object-fit: cover`; a CSS length, a var() too), as a board card's cover
 * is. A percentage there is a share of the room the image has to move (frame minus image: negative, or zero along the
 * axis that isn't cropped), which is all CSS knows of the image's size, and all that is needed:
 *
 *   - Down the strip, the focus sits in its middle when the image's top is `focus × room + (½ − focus) × height` from
 *     the strip's; the clamp keeps the image's own edges outside the strip (room ≤ offset ≤ 0), so a focus near an edge
 *     shows that edge and never a gap. An image that isn't cropped that way has no room: 0 either way.
 *   - Across, a strip's own width has no CSS length, so an image wider than the strip (a panorama) keeps its focus at
 *     the same share of the strip as of the image: in view, if not in the middle.
 */
export function focusPosition(focus: Focus, height: string): string {
  const x = clamp(Math.round(focus.x), 0, 100);
  const y = clamp(Math.round(focus.y), 0, 100);
  return `${x}% clamp(100%, ${y}% + ${height} * ${(50 - y) / 100}, 0%)`;
}
