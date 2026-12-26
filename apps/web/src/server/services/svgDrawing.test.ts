import { execFileSync, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { previewType } from "../../shared/uploads";
import { drawSvg, prepareSvg, SVG_VIEW_MAX_BYTES, SVG_VIEW_MAX_PX } from "./svgDrawing";

// As thumbnails.ts asks (THUMB_MAX_PX, THUMB_MAX_BYTES)
const THUMB = 1024, THUMB_BYTES = 384 * 1024;
const svg = (attributes: string, body = '<rect width="100%" height="100%" fill="#2563eb"/>') => `<svg xmlns="http://www.w3.org/2000/svg" ${attributes}>${body}</svg>`;
const draw = (source: string, options: { timeLimitMs?: number; viewMaxBytes?: number; thumbMaxBytes?: number } = {}) => drawSvg(new TextEncoder().encode(source), { thumbPx: THUMB, thumbMaxBytes: THUMB_BYTES, maxPixels: 50_000_000, ...options });
/** The colour at (x, y) of a WebP, and its alpha */
const pixel = async (webp: Uint8Array, x: number, y: number) => {
  const { data, info } = await sharp(webp).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const at = (Math.round(y) * info.width + Math.round(x)) * 4;
  return { r: data[at]!, g: data[at + 1]!, b: data[at + 2]!, a: data[at + 3]! };
};
/** A line of text in a font-family (the attribute's value; none for null), drawn 400px wide, as raw RGBA */
const textPixels = async (family: string | null, { attributes = "", style = "" } = {}) => {
  const text = `<text x="4" y="44" font-size="40"${family === null ? "" : ` font-family="${family}"`} ${attributes}>Hamburgefonts 0123</text>`;
  const drawing = await drawSvg(new TextEncoder().encode(svg('viewBox="0 0 400 60"', style + text)), { viewPx: 400, thumbPx: 200, maxPixels: 50_000_000 });
  return sharp(drawing!.view).ensureAlpha().raw().toBuffer();
};
const sizes = async (source: string) => {
  const drawing = await draw(source);
  if (!drawing) return null;
  const [view, thumb] = await Promise.all([sharp(drawing.view).metadata(), sharp(drawing.thumb).metadata()]);
  return { view: [view.width, view.height], thumb: [thumb.width, thumb.height], alpha: view.hasAlpha, formats: [previewType(drawing.view), previewType(drawing.thumb)] };
};

// Each test starts drawing processes: allow for a busy machine
describe("drawing an SVG", { timeout: 60_000 }, () => {
  it("draws it as WebPs at the view's size and the thumbnail's, whatever size it gives itself", async () => {
    // A 24px icon comes out as sharp as a large drawing, and a 100000px plan as small
    expect(await sizes(svg('width="24" height="24" viewBox="0 0 24 24"'))).toMatchObject({ view: [SVG_VIEW_MAX_PX, SVG_VIEW_MAX_PX], thumb: [THUMB, THUMB], formats: ["image/webp", "image/webp"] });
    expect(await sizes(svg('width="100000" height="50000" viewBox="0 0 10 5"'))).toMatchObject({ view: [2048, 1024], thumb: [1024, 512] });
    expect(await sizes(svg('width="1" height="3"'))).toMatchObject({ view: [683, 2048], thumb: [342, 1024] });
  });

  it("takes its shape from its width and height, in any unit", async () => {
    // Inkscape's default page: A4 in millimetres
    expect((await sizes(svg('width="210mm" height="297mm" viewBox="0 0 210 297"')))?.view).toEqual([1448, 2048]);
    expect((await sizes(svg('width="10cm" height="5cm"')))?.view).toEqual([2048, 1024]);
    expect((await sizes(svg('width="72pt" height="18pt" viewBox="0 0 1 1" preserveAspectRatio="none"')))?.view).toEqual([2048, 512]);
    expect((await sizes(svg('width="0.5in" height="2in"')))?.view).toEqual([512, 2048]);
    expect((await sizes(svg('width="2em" height="1em"')))?.view).toEqual([2048, 1024]);
    // A mix of units still comes out at the view's size
    expect(Math.max(...((await sizes(svg('width="300px" height="5cm"')))?.view ?? []))).toBe(2048);
  });

  it("takes it from its viewBox when its width or height is missing or relative", async () => {
    expect((await sizes(svg('viewBox="0 0 800 400"')))?.view).toEqual([2048, 1024]);
    expect((await sizes(svg('viewBox="-50 -50 100 50"')))?.view).toEqual([2048, 1024]);
    expect((await sizes(svg('width="100%" height="100%" viewBox="0 0 640 480"')))?.view).toEqual([2048, 1536]);
    // One side given: the other follows the viewBox's shape
    expect((await sizes(svg('width="300" viewBox="0 0 600 200"')))?.view).toEqual([2048, 683]);
  });

  it("scales what it draws with it, not only its canvas, however its size is given", async () => {
    // A blue square over the left half of its space, nothing on the right
    for (const [attributes, half] of [['width="400" height="200"', 200], ['width="10cm" height="5cm"', 96 * (5 / 2.54)], ['viewBox="0 0 400 200"', 200], ['width="10cm" height="5cm" viewBox="0 0 400 200"', 200], ['width="400" height="200" viewBox="0 0 400 200"', 200]] as const) {
      const drawing = (await draw(svg(attributes, `<rect width="${half}" height="${half}" fill="#2563eb"/>`)))!;
      expect((await sharp(drawing.view).metadata()).width, attributes).toBe(2048);
      expect(await pixel(drawing.view, 512, 512), attributes).toMatchObject({ r: 37, g: 99, b: 235, a: 255 });
      expect((await pixel(drawing.view, 1536, 512)).a, attributes).toBe(0);
    }
  });

  it("takes it from what it draws when it gives no size at all, or only a relative one", async () => {
    const shape = '<rect x="40" y="40" width="300" height="160" fill="#059669"/><circle cx="190" cy="120" r="50" fill="#a7f3d0"/>';
    for (const attributes of ["", 'width="100%" height="100%"', 'width="300"', 'height="auto"']) {
      const drawing = (await draw(svg(attributes, shape)))!;
      const { width, height } = await sharp(drawing.view).metadata();
      // The drawing fills the view, edge to edge: 300 × 160, not the corner of a blank canvas
      expect(width, attributes).toBe(2048);
      expect(Math.abs(height! - 2048 * (160 / 300)), attributes).toBeLessThanOrEqual(4);
      expect(await pixel(drawing.view, 8, 8), attributes).toMatchObject({ r: 5, g: 150, b: 105, a: 255 });
      expect(await pixel(drawing.view, width! - 8, height! - 8), attributes).toMatchObject({ r: 5, g: 150, b: 105, a: 255 });
      expect(await pixel(drawing.view, width! / 2, height! / 2), attributes).toMatchObject({ r: 167, g: 243, b: 208 });
    }
    // Drawn away from the origin, as a browser places it
    expect((await sizes(svg("", '<circle cx="1000" cy="1000" r="25" fill="#111"/>')))?.view).toEqual([2048, 2048]);
    // Nothing visible: nothing to draw
    expect(await draw(svg("", '<rect width="10" height="10" fill="none"/>'))).toBeNull();
  });

  it("keeps the rest of the file as it is: its encoding, other attributes, a doctype before it", async () => {
    const latin1 = new Uint8Array(Buffer.from(`<?xml version="1.0" encoding="ISO-8859-1"?>\n<!DOCTYPE svg [<!ENTITY c "#2563eb">]>\n<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20" data-note="café"><title>Café</title><rect width="20" height="20" fill="&c;"/></svg>`, "latin1"));
    const drawing = (await drawSvg(latin1, { thumbPx: THUMB, thumbMaxBytes: THUMB_BYTES, maxPixels: 50_000_000 }))!;
    expect(await pixel(drawing.view, 512, 512)).toMatchObject({ r: 37, g: 99, b: 235, a: 255 });
    expect((await pixel(drawing.view, 1536, 512)).a).toBe(0);
  });

  // Noise takes a few encodings more: on a busy machine, longer than a drawing may
  const slow = { timeLimitMs: 90_000 };

  it("keeps a drawing within its bytes: noise is made at a lower quality, then smaller", { timeout: 240_000 }, async () => {
    // 200 bytes of colored noise, its transparency too: 6 MB as a 2048px view, 1.2 MB as a thumbnail
    const noise = svg('viewBox="0 0 100 100"', '<filter id="f"><feTurbulence baseFrequency="9" numOctaves="4"/></filter><rect width="100" height="100" filter="url(#f)"/>');
    const drawing = (await draw(noise, slow))!;
    expect(drawing.view.byteLength).toBeLessThanOrEqual(SVG_VIEW_MAX_BYTES);
    expect(drawing.thumb.byteLength).toBeLessThanOrEqual(THUMB_BYTES);
    const [view, thumb] = await Promise.all([sharp(drawing.view).metadata(), sharp(drawing.thumb).metadata()]);
    // Smaller, its shape kept
    expect(view.width).toBeLessThan(SVG_VIEW_MAX_PX);
    expect(view.width).toBeGreaterThan(SVG_VIEW_MAX_PX / 4);
    expect([view.height, thumb.height]).toEqual([view.width, thumb.width]);
    expect(thumb.width).toBeLessThan(THUMB);
    // One that fits only as a sliver has no drawing
    expect(await draw(noise, { ...slow, viewMaxBytes: 200 })).toBeNull();
  });

  it("leaves drawings that fit as they were, and makes one just over at a lower quality, at its full size", { timeout: 240_000 }, async () => {
    const unbounded = { viewMaxBytes: Number.MAX_SAFE_INTEGER, thumbMaxBytes: Number.MAX_SAFE_INTEGER };
    const logo = svg('width="40" height="20"', '<circle cx="10" cy="10" r="8" fill="#111"/>');
    const [capped, free] = [(await draw(logo, slow))!, (await draw(logo, { ...slow, ...unbounded }))!];
    expect([capped.view.byteLength, capped.thumb.byteLength]).toEqual([free.view.byteLength, free.thumb.byteLength]);
    // A grainy photo drawn in: lossy, well within
    const png = (await sharp({ create: { width: 800, height: 500, channels: 3, background: "#808080", noise: { type: "gaussian", mean: 128, sigma: 20 } } }).blur(1).png().toBuffer()).toString("base64");
    const photo = svg('viewBox="0 0 160 100"', `<image href="data:image/png;base64,${png}" width="160" height="100"/>`);
    const [within, plain] = [(await draw(photo, slow))!, (await draw(photo, { ...slow, ...unbounded }))!];
    expect([within.view.byteLength, within.thumb.byteLength]).toEqual([plain.view.byteLength, plain.thumb.byteLength]);
    const tight = (await draw(photo, { ...slow, viewMaxBytes: plain.view.byteLength - 1, thumbMaxBytes: plain.thumb.byteLength - 1 }))!;
    expect(tight.view.byteLength).toBeLessThan(plain.view.byteLength);
    expect(tight.thumb.byteLength).toBeLessThan(plain.thumb.byteLength);
    expect((await sharp(tight.view).metadata()).width).toBe(SVG_VIEW_MAX_PX);
    expect((await sharp(tight.thumb).metadata()).width).toBe(THUMB);
  });

  it("keeps what is transparent transparent: a logo shows on its tile's backdrop", async () => {
    expect((await sizes(svg('width="40" height="20"', '<circle cx="10" cy="10" r="8" fill="#111"/>')))?.alpha).toBe(true);
  });

  it("has none for an SVG with nothing to measure, or bytes that aren't one", async () => {
    for (const source of [
      svg('width="0" height="0"'),
      svg('viewBox="0 0 0 0"'),
      // Under a pixel
      svg('width="0.5" height="0.25" viewBox="0 0 2 1"'),
      svg("", ""),
      "<svg xmlns='http://www.w3.org/2000/svg'><rect",
      "not an svg",
      "",
    ])
      expect(await draw(source), source).toBeNull();
  });

  it("reads a crafted root tag in one pass: it runs in the server's process", () => {
    const megabyte = 1024 * 1024;
    for (const tag of [`<svg ${"a".repeat(megabyte)}>`, `<svg ${"a=".repeat(megabyte / 2)}>`, `<svg width="${"1".repeat(megabyte)}x" height="5">`, `<svg width="${"0".repeat(megabyte)}x">`, `<svg ${"=".repeat(megabyte)}>`]) {
      const started = performance.now();
      prepareSvg(new TextEncoder().encode(tag));
      expect(performance.now() - started, tag.slice(0, 12)).toBeLessThan(500);
    }
  });

  it("draws text in its own fonts only, the same on any machine", async () => {
    const sans = await textPixels("Liberation Sans");
    let ink = 0;
    for (let at = 3; at < sans.length; at += 4) if (sans[at]! > 0) ink++;
    expect(ink).toBeGreaterThan(2000);
    // The families SVGs name most, one it doesn't have, one the machine may have (Comic Sans on macOS), and fonts named
    // by their path or through @font-face: all Liberation Sans, so no font of the machine's is used
    for (const family of ["Arial", "Helvetica", "system-ui", "No Such Font", "Comic Sans MS", "'/System/Library/Fonts/Supplemental/Comic Sans MS.ttf'"]) expect((await textPixels(family)).equals(sans), family).toBe(true);
    const fontFace = `<style>@font-face { font-family: Loaded; src: url("file:///System/Library/Fonts/Supplemental/Comic Sans MS.ttf") }</style>`;
    expect((await textPixels("Loaded", { style: fontFace })).equals(sans)).toBe(true);
    const serif = await textPixels("Liberation Serif");
    const mono = await textPixels("Liberation Mono");
    expect(serif.equals(sans) || mono.equals(sans) || mono.equals(serif)).toBe(false);
    // Without a family, a serif one, as in a browser
    for (const family of ["Times New Roman", "Georgia", "serif", null]) expect((await textPixels(family)).equals(serif), String(family)).toBe(true);
    for (const family of ["Courier New", "Menlo", "monospace", "JetBrains Mono"]) expect((await textPixels(family)).equals(mono), family).toBe(true);
    // Inter is todoi's own; bold and italic aren't the regular face
    expect((await textPixels("Inter")).equals(sans)).toBe(false);
    for (const attributes of ['font-weight="bold"', 'font-style="italic"']) expect((await textPixels("Arial", { attributes })).equals(sans), attributes).toBe(false);
  });

  it("has none for an entity bomb, which the parser refuses", async () => {
    const levels = Array.from({ length: 9 }, (_, i) => `<!ENTITY e${i + 1} "${`&e${i};`.repeat(10)}">`).join("");
    expect(await draw(`<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY e0 "aaaaaaaaaa">${levels}]>${svg('width="10" height="10"', "<text>&e9;</text>")}`)).toBeNull();
  });

  it("has none for one that would take more memory than a drawing may: it is killed as it grows", async () => {
    // Each named filter result is a whole canvas, 16 MB at 2048px: 200 of them, from 8 KB of SVG, would be 3 GB
    const results = Array.from({ length: 200 }, (_, i) => `<feFlood flood-color="#2563eb" result="r${i}"/>`).join("");
    const filters = svg('width="2048" height="2048"', `<filter id="f">${results}</filter><rect width="100%" height="100%" filter="url(#f)"/>`);
    // An embedded PNG is decoded whole: 8000 x 8000 is a few kilobytes of PNG and 256 MB of pixels
    const png = (await sharp({ create: { width: 8000, height: 8000, channels: 3, background: "#2563eb" } }).png().toBuffer()).toString("base64");
    const embedded = svg('width="100" height="100"', `<image href="data:image/png;base64,${png}" width="100" height="100"/>`);
    for (const [file, memoryLimitBytes] of [
      [filters, undefined],
      [embedded, 192 * 1024 * 1024],
    ] as const) {
      const started = Date.now();
      expect(await drawSvg(new TextEncoder().encode(file), { thumbPx: THUMB, thumbMaxBytes: THUMB_BYTES, maxPixels: 50_000_000, memoryLimitBytes })).toBeNull();
      // Killed as it grows, not left to run. A small, loaded server took about 10s to notice and stop it,
      // so the bound sits above that and under the test's own.
      expect(Date.now() - started).toBeLessThan(20_000);
    }
  });

  // A few kilobytes of blurs that keep librsvg busy for many seconds
  const blurs = svg('width="2000" height="2000"', `<filter id="f"><feGaussianBlur stdDeviation="500"/></filter>${'<rect width="1000" height="1000" filter="url(#f)"/>'.repeat(60)}`);

  it("gives up on a drawing that takes too long, and kills it", async () => {
    const started = Date.now();
    expect(await draw(blurs, { timeLimitMs: 800 })).toBeNull();
    expect(Date.now() - started).toBeLessThan(3000);
  });

  // ps isn't in every image: node's slim one has none
  const hasPs = !spawnSync("ps", ["-o", "pid="]).error;
  it.skipIf(!hasPs)("draws at a low priority, so the API and the database come first", async () => {
    const drawing = draw(blurs, { timeLimitMs: 2_000 });
    // This process's children but ps itself: the drawing's, while it draws
    const niceness = execFileSync("ps", ["-A", "-o", "ppid=,nice=,comm="], { encoding: "utf8" })
      .split("\n")
      .map((line) => line.trim().split(/\s+/))
      .filter(([ppid, , command]) => ppid === String(process.pid) && !/(^|\/)ps$/.test(command ?? ""))
      .map(([, nice]) => Number(nice));
    expect(niceness).toEqual([10]);
    expect(await drawing).toBeNull();
  });

  it("loads nothing the SVG names outside itself", async () => {
    const asked: string[] = [];
    const server = createServer((req, res) => {
      asked.push(req.url ?? "");
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const drawing = await draw(
        svg(
          'xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:xi="http://www.w3.org/2001/XInclude" width="40" height="40"',
          `<style>@import url("${at}/import.css"); rect { fill: url("${at}/fill.svg#p") }</style>` +
            `<image href="${at}/image.png" width="40" height="40"/><image xlink:href="${at}/legacy.png" width="40" height="40"/>` +
            `<use href="${at}/sprite.svg#icon"/><xi:include href="${at}/include.xml" parse="text"/>` +
            `<image href="file:///etc/hosts" width="40" height="40"/><rect width="40" height="40" fill="#0a0"/>`,
        ),
      );
      expect(drawing).not.toBeNull();
      expect(asked).toEqual([]);
    } finally {
      server.close();
    }
  });
});
