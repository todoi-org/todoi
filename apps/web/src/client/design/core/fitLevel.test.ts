import { describe, expect, it } from "vitest";

import { nextFitLevel } from "./fitLevel";

/** Runs the ladder the way the hook does: show a level, record its width, decide, until the level holds. */
function settle(widths: number[], avail: number, start = 0, need: (number | undefined)[] = []) {
  const max = widths.length - 1;
  const seen: number[] = [];
  let level = start;
  for (let i = 0; i < 20; i++) {
    seen.push(level);
    need[level] = widths[level];
    const next = nextFitLevel(level, need, avail, max);
    if (next === level) return { level, seen, need };
    level = next;
  }
  throw new Error(`no settled level: ${seen.join(" → ")}`);
}

// The toolbar's four levels, Rounded: labels, action icons, view icons, folded.
const TOOLBAR = [843, 552, 397, 325];

describe("nextFitLevel", () => {
  it("stays at a level whose width fits", () => {
    expect(nextFitLevel(0, [800], 820, 3)).toBe(0);
    expect(nextFitLevel(0, [820], 820, 3)).toBe(0);
  });

  it("steps one denser level while the shown one overflows", () => {
    expect(nextFitLevel(0, [843], 820, 3)).toBe(1);
    expect(nextFitLevel(1, [843, 552], 500, 3)).toBe(2);
  });

  it("stops at the densest level even when it still overflows", () => {
    expect(nextFitLevel(3, [843, 552, 397, 325], 300, 3)).toBe(3);
  });

  it("keeps its level until it has been measured", () => {
    expect(nextFitLevel(2, [843, 552], 400, 3)).toBe(2);
  });

  it("steps back to a roomier level only once that level's recorded width fits", () => {
    expect(nextFitLevel(2, [843, 552, 397], 551, 3)).toBe(2);
    expect(nextFitLevel(2, [843, 552, 397], 552, 3)).toBe(1);
    // Never measured: no way to know it fits, so no step
    expect(nextFitLevel(2, [undefined, undefined, 397], 2000, 3)).toBe(2);
  });

  it("settles from level 0 at the first level that fits, one level per render", () => {
    expect(settle(TOOLBAR, 1023)).toEqual(expect.objectContaining({ level: 0, seen: [0] }));
    expect(settle(TOOLBAR, 820).seen).toEqual([0, 1]);
    expect(settle(TOOLBAR, 430).seen).toEqual([0, 1, 2]);
    expect(settle(TOOLBAR, 390).seen).toEqual([0, 1, 2, 3]);
    expect(settle(TOOLBAR, 320).level).toBe(3);
  });

  it("widening steps back through the recorded levels without overshooting", () => {
    const { need } = settle(TOOLBAR, 360);
    expect(settle(TOOLBAR, 600, 3, need).seen).toEqual([3, 2, 1]);
    expect(settle(TOOLBAR, 2000, 3, [...need]).level).toBe(0);
  });

  it("does not oscillate when a roomier level turns out wider than recorded", () => {
    // Level 1 was recorded at 552 but now takes 560 (a Sync button arrived): 556 px is too narrow for it
    const need = [843, 552, 397, 325];
    const widths = [843, 560, 397, 325];
    const { level, seen } = settle(widths, 556, 2, need);
    expect(level).toBe(2);
    expect(seen).toEqual([2, 1, 2]);
    // …and it stays there: the corrected width no longer fits
    expect(nextFitLevel(2, need, 556, 3)).toBe(2);
  });
});
