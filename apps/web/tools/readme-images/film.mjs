// The camera: every frame is a screenshot of the real app. A real mouse and keyboard do the work; the browser doesn't
// draw its pointer in a screenshot, nor the card under it during a drag, so both are drawn over the page here.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** One frame: 20 a second */
const FRAME = 50;
const POINTER = `<div data-film="held" style="position:absolute;left:0;top:0"></div>
<div data-film="ring" style="position:absolute;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;background:rgba(37,99,235,.28);box-shadow:0 0 0 2px rgba(37,99,235,.55);opacity:0"></div>
<svg data-film="arrow" width="26" height="30" viewBox="0 0 26 30" style="position:absolute;left:0;top:0;filter:drop-shadow(0 1px 2px rgba(0,0,0,.35))"><path d="M3 2 L3 23.5 L8.6 18.4 L12.2 26.6 L16 25 L12.4 17 L20 16.6 Z" fill="#111827" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/></svg>`;

export async function film(page, dir, start) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const browser = await page.context().newCDPSession(page);
  await browser.send("Animation.enable");
  const frames = [];
  const pos = { ...start };
  let last;
  /** How long a screenshot takes: the page's animations run that much slower, so they keep their pace on film */
  let took = 140;

  await page.evaluate((html) => {
    const stage = document.createElement("div");
    // A popover, so it lies over the app's own windows and menus
    stage.setAttribute("popover", "manual");
    stage.dataset.film = "stage";
    stage.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;margin:0;padding:0;border:0;background:none;pointer-events:none;overflow:hidden";
    stage.innerHTML = html;
    document.body.append(stage);
    stage.showPopover();
  }, POINTER);

  const draw = (ring = 0) =>
    page.evaluate(([x, y, r]) => {
      const part = (name) => document.querySelector(`[data-film="${name}"]`);
      part("arrow").style.transform = `translate(${x - 3}px,${y - 2}px)`;
      part("held").style.transform = `translate(${x}px,${y}px)`;
      Object.assign(part("ring").style, { left: `${x}px`, top: `${y}px`, opacity: r ? 1 - r * 0.75 : 0, transform: `scale(${0.5 + r * 0.7})` });
    }, [pos.x, pos.y, ring]);
  /** Back on top, after a window or menu opened */
  const raise = () =>
    page.evaluate(() => {
      const stage = document.querySelector('[data-film="stage"]');
      stage.hidePopover();
      stage.showPopover();
    });
  const slow = () => browser.send("Animation.setPlaybackRate", { playbackRate: Math.min(1, FRAME / (took + 25)) });

  async function snap(ms = FRAME) {
    const started = Date.now();
    const picture = await page.screenshot({ caret: "initial", animations: "allow" });
    took = took * 0.8 + (Date.now() - started) * 0.2;
    if (last?.equals(picture)) frames.at(-1).ms += ms;
    else {
      const file = join(dir, `${String(frames.length).padStart(4, "0")}.png`);
      writeFileSync(file, picture);
      frames.push({ file, ms });
      last = picture;
    }
  }
  /** Let the app move on for `ms` */
  async function run(ms) {
    await slow();
    for (let t = 0; t < ms; t += FRAME) await snap();
  }
  /** Time to look: one still picture for `ms`, once everything has settled */
  async function hold(ms) {
    await run(100);
    await browser.send("Animation.setPlaybackRate", { playbackRate: 1 });
    await page.waitForTimeout(350);
    await snap(ms);
  }
  /** Along a slight arc, slower at both ends, as a hand does */
  async function move(to, ms) {
    const from = { ...pos };
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const distance = Math.hypot(dx, dy);
    if (distance < 2) return;
    const steps = Math.max(4, Math.round((ms ?? Math.min(260 + distance * 0.9, 900)) / FRAME));
    const bow = Math.min(distance * 0.07, 24) * (dx >= 0 ? -1 : 1);
    await slow();
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const along = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
      const lift = Math.sin(Math.PI * along) * bow;
      pos.x = from.x + dx * along - (dy / distance) * lift;
      pos.y = from.y + dy * along + (dx / distance) * lift;
      await page.mouse.move(pos.x, pos.y);
      await draw();
      await snap();
    }
  }
  /** A point on an element: `x` and `y` from its corner, or somewhat below its middle */
  async function on(target, { x, y } = {}) {
    const box = await target.boundingBox();
    if (!box) throw new Error(`Not on screen: ${target}`);
    return { x: box.x + (x ?? box.width * 0.5), y: box.y + (y ?? box.height * 0.6) };
  }
  async function click(target, at) {
    await move(await on(target, at));
    await run(100);
    await draw(0.2);
    await page.mouse.down();
    await snap();
    await draw(0.55);
    await page.mouse.up();
    await snap();
    await raise();
    await draw(0.9);
    await snap();
    await draw();
  }
  async function type(text) {
    for (const key of text) {
      await page.keyboard.type(key);
      await snap(key === " " ? 90 : 60);
    }
  }
  /** Pick a card up, carry it to a point and let go */
  async function drag(card, to) {
    await move(await on(card, { x: 150, y: 20 }));
    await run(100);
    await draw(0.3);
    await page.mouse.down();
    await snap();
    await card.evaluate((el, at) => {
      const box = el.getBoundingClientRect();
      const copy = el.cloneNode(true);
      Object.assign(copy.style, { position: "absolute", left: `${box.left - at.x}px`, top: `${box.top - at.y}px`, width: `${box.width}px`, height: `${box.height}px`, margin: "0", boxShadow: "0 10px 24px rgba(15,23,42,.28)", background: "var(--surface-card)" });
      document.querySelector('[data-film="held"]').replaceChildren(copy);
    }, pos);
    await draw();
    await move(to, 1000);
    await run(250);
    await page.mouse.up();
    await page.evaluate(() => document.querySelector('[data-film="held"]').replaceChildren());
    await run(300);
  }
  /** Scroll an element to its end */
  async function scrollDown(target, ms) {
    const [from, to] = await target.evaluate((el) => [el.scrollTop, el.scrollHeight - el.clientHeight]);
    const steps = Math.round(ms / FRAME);
    for (let i = 1; i <= steps; i++) {
      await target.evaluate((el, top) => void (el.scrollTop = top), from + (to - from) * (1 - (1 - i / steps) ** 3));
      await snap();
    }
  }
  function save() {
    writeFileSync(join(dir, "frames.json"), JSON.stringify(frames));
    // ffmpeg reads the last picture's duration only when it is named once more
    writeFileSync(join(dir, "list.txt"), `ffconcat version 1.0\n${frames.map((f) => `file '${f.file}'\nduration ${f.ms / 1000}\n`).join("")}file '${frames.at(-1).file}'\n`);
    return frames.reduce((sum, f) => sum + f.ms, 0) / 1000;
  }

  await page.mouse.move(pos.x, pos.y);
  await draw();
  return { pos, run, hold, move, on, click, type, drag, raise, scrollDown, save };
}
