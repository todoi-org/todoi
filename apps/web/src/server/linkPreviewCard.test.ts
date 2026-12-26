import { describe, expect, it } from "vitest";

import { CARD_HEIGHT, CARD_WIDTH, cardSvg, drawableText, lucideNodes, textWidth, wrapLines } from "./linkPreviewCard";

describe("link preview card", () => {
  it("keeps text its fonts can draw and drops emoji", () => {
    expect(drawableText("Garden 🌱 renovation")).toBe("Garden renovation");
    expect(drawableText("Café · Δέλτα · Привет")).toBe("Café · Δέλτα · Привет");
    expect(drawableText("👩‍💻")).toBeNull();
    // Another script would come out as boxes: the caller words the card without it
    expect(drawableText("東京 launch")).toBeNull();
    expect(drawableText("a\u0007b")).toBe("ab");
  });

  it("breaks a long title into lines that fit, the last one cut with an ellipsis", () => {
    const lines = wrapLines("Launch plan for the spring campaign website and the press kit we still owe", 810, 64, 2, true);
    expect(lines).toHaveLength(2);
    expect(lines[1]!.endsWith("…")).toBe(true);
    for (const line of lines) expect(textWidth(line, 64, true)).toBeLessThanOrEqual(810);
    expect(wrapLines("Short", 810, 64, 2, true)).toEqual(["Short"]);
  });

  it("cuts the last line after a whole word, and inside one that is most of the line", () => {
    expect(wrapLines("Launch plan for the spring campaign website and the press kit", 808, 64, 2, true)).toEqual(["Launch plan for the spring", "campaign website and…"]);
    const [name] = wrapLines("Maximiliane Hohenlohe-Langenburg-Wertheim", 520, 40, 1, true);
    expect(name).toMatch(/^Maximiliane Hohenlohe\S*…$/);
  });

  it("draws a short title large and a long one smaller, whole", () => {
    expect(cardSvg({ title: "To do", icon: { name: null, color: "blue" } })).toContain(`font-size="104"`);
    const long = cardSvg({ title: "Quarterly planning and roadmap review for the platform", icon: { name: null, color: "blue" } });
    expect(long).toContain(`font-size="64"`);
    expect(long).not.toContain("…");
    // Nothing on the card is under 38 px: a chat app shows it at a third of its size
    for (const [, size] of long.matchAll(/font-size="(\d+)"/g)) expect(Number(size)).toBeGreaterThanOrEqual(38);
  });

  it("cuts an inviter's name and a description short, never the words after them", () => {
    const svg = cardSvg({ kicker: ["Maximiliane Hohenlohe-Langenburg-Wertheim", " invited you to"], title: "Launch plan", meta: ["Everything for the March relaunch of the marketing site and its press kit", " · 87 items · 6 members"], icon: { name: "rocket", color: "orange" } });
    expect(svg).toMatch(/<tspan [^>]*>Maximiliane [^<]*…<\/tspan> invited you to<\/text>/);
    expect(svg).toMatch(/Everything for [^<]*… · 87 items · 6 members<\/text>/);
  });

  it("draws an invite's Project group before the counts, and cuts only the group", () => {
    const short = cardSvg({ kicker: ["Robin", " invited you to"], title: "Da Nang 2026", meta: ["Trips with friends", " · 24 items · 3 members"], icon: { name: "plane", color: "sky" } });
    expect(short).toContain("Trips with friends · 24 items · 3 members</text>");
    const long = cardSvg({ kicker: ["Robin", " invited you to"], title: "Da Nang 2026", meta: ["The very long name of a Project group that somebody typed without thinking of cards", " · 1,024 items · 12 members"], icon: { name: "plane", color: "sky" } });
    expect(long).toMatch(/The very long name [^<]*… · 1,024 items · 12 members<\/text>/);
  });

  it("breaks a word wider than a line", () => {
    const lines = wrapLines("x".repeat(80), 400, 64, 3, true);
    expect(lines.length).toBe(3);
    for (const line of lines) expect(textWidth(line, 64, true)).toBeLessThanOrEqual(400);
  });

  it("draws a Project's Lucide glyph and refuses names that aren't one", () => {
    expect(lucideNodes("rocket")?.length).toBeGreaterThan(0);
    expect(lucideNodes("chart-line")?.length).toBeGreaterThan(0);
    expect(lucideNodes("no-such-icon")).toBeNull();
    expect(lucideNodes("../etc")).toBeNull();
    // A glyph's lines keep their ends (x1, y2): user-plus has its plus
    expect(cardSvg({ title: "An invite", icon: { name: "user-plus", color: null } })).toMatch(/<line [^>]*x1="19"[^>]*y2="14"/);
  });

  it("escapes what it writes and falls back to the kanban glyph", () => {
    const svg = cardSvg({ kicker: `Ann <b>"&"</b> invited you to`, title: "</text><script>", meta: "1 item · 1 member", icon: { name: "not-an-icon", color: "violet" } });
    expect(svg).not.toContain("<script>");
    expect(svg).not.toContain("<b>");
    expect(svg).toContain("&lt;/text&gt;&lt;script&gt;");
    expect(svg).toContain(`stroke="#7c3aed"`);
    expect(svg).toContain(`viewBox="0 0 ${CARD_WIDTH} ${CARD_HEIGHT}"`);
  });
});
