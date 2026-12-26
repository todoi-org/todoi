import { describe, expect, it } from "vitest";

import { putBack, withShownOrder } from "./listOrder";

const ids = (s: string) => s.split("");

describe("withShownOrder", () => {
  it("keeps hidden Lists in their places between the ones on screen", () => {
    expect(withShownOrder(ids("AhBiC"), ids("CAB"))).toEqual(ids("ChAiB"));
    expect(withShownOrder(ids("ABC"), ids("BCA"))).toEqual(ids("BCA"));
  });
});

describe("putBack", () => {
  it("undoes any move exactly while nothing else changed", () => {
    const was = ids("ABCD");
    for (const moved of was) for (let to = 0; to < was.length; to++) {
      const now = was.filter((id) => id !== moved);
      now.splice(to, 0, moved);
      expect(putBack(now, was, moved)).toEqual(was);
    }
  });

  it("puts a hidden List's neighbours back too, through withShownOrder", () => {
    const all = ids("AhB");
    const moved = withShownOrder(all, ids("BA"));
    expect(moved).toEqual(ids("BhA"));
    expect(withShownOrder(moved, putBack(ids("BA"), ids("AB"), "A"))).toEqual(all);
  });

  it("moves only that List, and keeps what others changed since", () => {
    // D moved to the front by someone else, N added at the end
    expect(putBack(ids("DBCAN"), ids("ABCD"), "A")).toEqual(ids("DABCN"));
    expect(putBack(ids("DACBN"), ids("ABCD"), "B")).toEqual(ids("DABCN"));
    // The List it stood after is gone: after the one before that
    expect(putBack(ids("ADB"), ids("ACBD"), "B")).toEqual(ids("ABD"));
    expect(putBack(ids("DCA"), ids("ABCD"), "C")).toEqual(ids("DAC"));
  });

  it("stays where it is when none of its old neighbours are left", () => {
    expect(putBack(ids("XAY"), ids("BAC"), "A")).toEqual(ids("XAY"));
  });
});
