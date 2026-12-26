import { describe, expect, it } from "vitest";

import { EMBRIDGE_VERSION, parseEmbridge } from "./index";
import { fromEmbridge } from "../projectDoc/embridge";
import { compareVersions, declaredVersion, parseDeclared, versionOf } from "./versions";

const meta = (format: string, extra = "") => `<!--\ntitle: Website\n${extra}format: ${format}\n-->\n`;
const V022 = "Embridge v0.2.2, github.com/embridge-foundation/embridge";

/** A hand-written v0.2.2 file with every reading that changed in v0.3.0. */
const OLD = `# Doing

- Rewrite the pricing page
  "Ask Sam about the ""Pro"" tier wording", due: 2026-12-12
- Fix the footer typo
  - [#412](https://github.com/acme/site/issues/412) fix: typo
  - ![Sketch](todo/files/sketch.png)
- Order the 5" shelf brackets
  priority: high

# Say "Done"

- [x] Book the photographer
  > @sam [2026-12-01]: Booked for Tuesday

${meta(V022, 'lists: "Doing" l1, "Say ""Done""" l2\n')}`;

describe("the Embridge version a file declares", () => {
  it("reads the format line, the inline tag and the embridge key", () => {
    expect(declaredVersion(V022)).toBe("0.2.2");
    expect(declaredVersion("embridge v0.2.0")).toBe("0.2.0");
    expect(declaredVersion("embridge:0.2.2")).toBe("0.2.2");
    expect(declaredVersion("Embridge 0.10.1")).toBe("0.10.1");
    expect(declaredVersion("Embridge v0.2")).toBeNull();
    expect(declaredVersion("Embridge v0.2.2.1")).toBeNull();
    expect(declaredVersion("Other v1.0.0")).toBeNull();
    expect(declaredVersion(null)).toBeNull();
  });
  it("orders versions by number, not as text", () => {
    expect(compareVersions("0.2.2", "0.3.0")).toBeLessThan(0);
    expect(compareVersions("0.10.0", "0.9.9")).toBeGreaterThan(0);
    expect(compareVersions("0.3.0", "0.3.0")).toBe(0);
  });
  it("names only a declared version that isn't the current one", () => {
    expect(versionOf(parseEmbridge(`# A\n- a\n\n${meta(V022)}`))).toEqual({ declared: "0.2.2", older: true });
    expect(versionOf(parseEmbridge(`# A\n- a\n\n${meta(`Embridge v${EMBRIDGE_VERSION}`)}`))).toBeNull();
    // No declaration reads as the current version (spec › Versioning).
    expect(versionOf(parseEmbridge("# A\n- a\n"))).toBeNull();
    expect(versionOf(parseEmbridge(`# A\n- a\n\n${meta("Embridge v9.0.0")}`))).toEqual({ declared: "9.0.0", older: false });
  });
});

describe("reading an older file by its own version's rules", () => {
  it("takes a doubled quote for one quote, and a link with text after it for a title", () => {
    const { doc } = fromEmbridge(OLD);
    expect(doc.lists.map((l) => [l.name, l.id])).toEqual([["Doing", "l1"], ['Say "Done"', "l2"]]);
    const [pricing, typo] = doc.lists[0]!.items;
    expect(pricing!.description).toBe('Ask Sam about the "Pro" tier wording');
    expect(typo!.subitems.map((s) => s.title)).toEqual(["[#412](https://github.com/acme/site/issues/412) fix: typo"]);
    // A Subitem that is only a link is an attachment, as todoi read v0.2.2 files.
    expect(typo!.attachments.map((a) => [a.label, a.url, a.image])).toEqual([["Sketch", "todo/files/sketch.png", true]]);
  });
  it("reads the same file without its declaration by the current rules", () => {
    const current = OLD.replace(`format: ${V022}\n`, "");
    expect(parseDeclared(current).version).toBeNull();
    const { doc } = fromEmbridge(current);
    expect(doc.lists[0]!.items[1]!.subitems.map((s) => s.title)).not.toContain("[#412](https://github.com/acme/site/issues/412) fix: typo");
  });
});
