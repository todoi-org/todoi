// Frames to GIF: one palette for the whole film, with the colors that fill the screen kept exact, so white stays
// white on GitHub's page. A hairline border sets the picture off from the page. Needs ffmpeg.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ffmpeg = (args, input) => execFileSync("ffmpeg", ["-v", "error", ...args], { input, maxBuffer: 1 << 30 });
const rgb = (...args) => ffmpeg([...args, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
/** GitHub's own border colors */
export const BORDER = { light: "d1d9e0", dark: "3d444d" };
export const border = (mode, px = 2) => `drawbox=x=0:y=0:w=iw:h=ih:color=0x${BORDER[mode]}:t=${px}`;

export function gif(dir, out, mode) {
  const film = ["-f", "concat", "-safe", "0", "-i", join(dir, "list.txt")];
  const palette = rgb(...film, "-vf", `${border(mode)},palettegen=max_colors=255:reserve_transparent=0`, "-frames:v", "1");

  // The colors that cover the most, counted on every sixth frame
  const frames = JSON.parse(readFileSync(join(dir, "frames.json"), "utf8"));
  const seen = new Map();
  let total = 0;
  for (let i = 0; i < frames.length; i += 6) {
    const pixels = rgb("-i", frames[i].file, "-vf", border(mode));
    for (let p = 0; p < pixels.length; p += 9, total++) {
      const color = pixels.readUIntBE(p, 3);
      seen.set(color, (seen.get(color) ?? 0) + 1);
    }
  }
  const exact = [...seen].filter(([, n]) => n / total > 0.0006).toSorted((a, b) => b[1] - a[1]).slice(0, 90).map(([color]) => color);
  exact.push(Number.parseInt(BORDER[mode], 16));

  // Each takes the place of the palette's nearest color
  const taken = new Set();
  for (const color of exact) {
    const want = [color >> 16, (color >> 8) & 255, color & 255];
    let nearest = 0;
    let least = Infinity;
    for (let i = 0; i < 255; i++) {
      if (taken.has(i)) continue;
      const off = want.reduce((sum, v, c) => sum + (palette[i * 3 + c] - v) ** 2, 0);
      if (off < least) [nearest, least] = [i, off];
    }
    taken.add(nearest);
    palette.set(want, nearest * 3);
  }
  const paletteFile = join(dir, "palette.png");
  ffmpeg(["-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", "16x16", "-i", "-", "-frames:v", "1", "-update", "1", paletteFile], palette);
  ffmpeg(["-y", ...film, "-i", paletteFile, "-filter_complex", `[0]${border(mode)}[a];[a][1]paletteuse=dither=sierra2_4a:diff_mode=rectangle`, "-fps_mode", "passthrough", "-loop", "0", out]);
}
