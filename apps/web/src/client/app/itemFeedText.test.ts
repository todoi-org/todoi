import { describe, expect, it } from "vitest";

import { itemFeedText } from "./itemFeedText";

const title = "Plan the photo shoot";

describe("itemFeedText", () => {
  it("drops the Item's own title from an attachment line", () => {
    expect(itemFeedText("attached “sunset-photo.jpg” to “Plan the photo shoot”", title)).toBe("attached “sunset-photo.jpg”");
    expect(itemFeedText("attached 3 files to “Plan the photo shoot”", title)).toBe("attached 3 files");
  });

  it("says “this Item” where the line names it, and keeps the rest", () => {
    expect(itemFeedText("completed “Plan the photo shoot” — it repeats", title)).toBe("completed this Item — it repeats");
    expect(itemFeedText("moved “Plan the photo shoot” from To do to Doing", title)).toBe("moved this Item from To do to Doing");
    expect(itemFeedText("added “Plan the photo shoot” to To do", title)).toBe("added this Item to To do");
    expect(itemFeedText("archived “Plan the photo shoot”", title)).toBe("archived this Item");
  });

  it("drops it from a description edit", () => {
    expect(itemFeedText("edited the description of “Plan the photo shoot”", title)).toBe("edited the description");
    expect(itemFeedText("removed the description of “Plan the photo shoot”", title)).toBe("removed the description");
  });

  it("drops it from a field change, and says “this Item” for an assignment", () => {
    expect(itemFeedText("set the priority of “Plan the photo shoot” to High", title)).toBe("set the priority to High");
    expect(itemFeedText("cleared the due date of “Plan the photo shoot”", title)).toBe("cleared the due date");
    expect(itemFeedText("set the Status of “Plan the photo shoot” to Review", title)).toBe("set the Status to Review");
    expect(itemFeedText("assigned “Plan the photo shoot” to Sam and Robin", title)).toBe("assigned this Item to Sam and Robin");
    expect(itemFeedText("unassigned Robin from “Plan the photo shoot”", title)).toBe("unassigned Robin");
  });

  it("matches the server's shortened quote of a long title", () => {
    const long = "Plan the photo shoot for the spring catalogue and the website";
    expect(itemFeedText("completed “Plan the photo shoot for the spring cat…”", long)).toBe("completed this Item");
  });

  it("keeps a rename whole, and a line that names an earlier title", () => {
    expect(itemFeedText("renamed “Photo shoot” to “Plan the photo shoot”", title)).toBe("renamed “Photo shoot” to “Plan the photo shoot”");
    expect(itemFeedText("completed “Photo shoot”", title)).toBe("completed “Photo shoot”");
  });

  it("leaves a file named like the Item alone", () => {
    expect(itemFeedText("attached “Plan the photo shoot” to “Plan the photo shoot”", title)).toBe("attached “Plan the photo shoot”");
  });
});
