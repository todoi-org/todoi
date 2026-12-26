import { describe, expect, it } from "vitest";

import { listRoleForName, newListRole, readTitle, suggestedRoleForTitle, type ItemStatus } from "./item-status";
import { PROJECT_TEMPLATES } from "./projects";

const roles = (titles: string[]) => titles.map((t) => [t, suggestedRoleForTitle(t)]);
const all = (titles: string[], role: ItemStatus | null) => titles.map((t) => [t, role]);

describe("suggestedRoleForTitle", () => {
  it("reads Status words in list titles", () => {
    expect(suggestedRoleForTitle("New")).toBe("NEW");
    expect(suggestedRoleForTitle("New requests")).toBe("NEW");
    expect(suggestedRoleForTitle("Inbox")).toBe("NEW");
    expect(suggestedRoleForTitle("To-do")).toBe("TODO");
    expect(suggestedRoleForTitle("In progress")).toBe("DOING");
    expect(suggestedRoleForTitle("Done")).toBe("DONE");
    expect(suggestedRoleForTitle("Backlog")).toBe("BACKLOG");
    expect(suggestedRoleForTitle("Waiting on client")).toBeNull();
  });

  it("gives a just-added list's placeholder name no role, so Colorize gives it a pool tint", () => {
    // The app names a new list "List <n>"; Design's kit names it "New list", "New list 2"
    for (const name of ["List 3", "list", "New list", "New list 2", " new LIST 12 "]) expect(suggestedRoleForTitle(name)).toBeNull();
    // A title that only starts like one still reads its Status word
    expect(suggestedRoleForTitle("New list of requests")).toBe("NEW");
    expect(suggestedRoleForTitle("New lists")).toBe("NEW");
  });

  it("maps the usual board titles to the Status of their stage", () => {
    const cases: Array<[ItemStatus, string[]]> = [
      // Intake
      ["NEW", ["Triage", "Intake", "Ideas", "Incoming", "Requests", "Suggestions", "Proposed", "Unsorted", "To be discussed", "Funnel", "Pitches"]],
      // Someday
      ["BACKLOG", ["Backlog", "Icebox", "Someday", "Someday / Maybe", "Later", "Parking lot", "On hold", "Paused", "Not now", "Wishlist", "Deferred", "Nice to have", "Back burner", "On ice"]],
      // Committed
      ["TODO", ["To do", "TODO", "To-Do", "Todos", "Up next", "Next up", "Next", "Ready", "Queued", "Planned", "Not started", "Unstarted", "Today", "This week", "Sprint", "Sprint 12", "Sprint backlog", "Open", "Selected for development", "Reopened", "This cycle"]],
      // Active
      ["DOING", ["Doing", "In progress", "In-Progress", "WIP", "Work in progress", "Ongoing", "Active", "Now", "In development", "Implementing", "Blocked", "Stuck", "Waiting", "Pending", "Escalated"]],
      // Review
      ["REVIEW", ["Review", "In review", "In Review", "Code review", "Peer review", "Under review", "Ready for review", "Needs review", "QA", "In QA", "Testing", "UAT", "Awaiting approval", "Pending approval", "Ready to merge", "Ready for release", "Awaiting deploy", "Staging", "Sign-off", "Verification"]],
      // Finished
      ["DONE", ["Done", "Completed", "Complete", "Finished", "Shipped", "Launched", "Released", "Deployed", "Live", "Closed", "Resolved", "Solved", "Merged", "Fixed", "Verified", "Approved", "Signed off"]],
      // Dropped
      ["CANCELED", ["Canceled", "Cancelled", "Won't do", "Won't fix", "Wontfix", "Will not do", "Not doing", "Not planned", "Dropped", "Rejected", "Declined", "Abandoned", "Duplicate", "Obsolete", "Removed", "Can't reproduce", "Not a bug", "Works as intended", "Out of scope", "Descoped", "No longer needed"]],
    ];
    for (const [role, titles] of cases) expect(roles(titles)).toEqual(all(titles, role));
  });

  it("covers every default and common status name of the usual tools", () => {
    const tools: Record<string, Array<[string, ItemStatus]>> = {
      // Linear: the default workflow states and the categories they sit in
      linear: [["Triage", "NEW"], ["Backlog", "BACKLOG"], ["Todo", "TODO"], ["In Progress", "DOING"], ["In Review", "REVIEW"], ["Done", "DONE"], ["Canceled", "CANCELED"], ["Duplicate", "CANCELED"], ["Unstarted", "TODO"], ["Started", "DOING"], ["Completed", "DONE"]],
      jira: [["To Do", "TODO"], ["In Progress", "DOING"], ["Done", "DONE"], ["Selected for Development", "TODO"], ["Open", "TODO"], ["Reopened", "TODO"], ["Resolved", "DONE"], ["Closed", "DONE"], ["Won't Do", "CANCELED"], ["Under Review", "REVIEW"], ["Approved", "DONE"], ["Declined", "CANCELED"], ["Waiting for approval", "REVIEW"]],
      azureDevOps: [["New", "NEW"], ["Proposed", "NEW"], ["Committed", "TODO"], ["Active", "DOING"], ["Resolved", "DONE"], ["Closed", "DONE"], ["Removed", "CANCELED"]],
      githubProjects: [["Todo", "TODO"], ["Ready", "TODO"], ["In progress", "DOING"], ["In review", "REVIEW"], ["Done", "DONE"], ["Not planned", "CANCELED"]],
      itil: [["New", "NEW"], ["Assigned", "TODO"], ["In Progress", "DOING"], ["Pending", "DOING"], ["Resolved", "DONE"], ["Closed", "DONE"], ["Cancelled", "CANCELED"], ["Solved", "DONE"]],
      youTrack: [["Submitted", "NEW"], ["Open", "TODO"], ["In Progress", "DOING"], ["To be discussed", "NEW"], ["Reopened", "TODO"], ["Can't Reproduce", "CANCELED"], ["Duplicate", "CANCELED"], ["Fixed", "DONE"], ["Won't fix", "CANCELED"], ["Obsolete", "CANCELED"], ["Verified", "DONE"]],
      gitLab: [["workflow::in review", "REVIEW"], ["To do", "TODO"], ["Won't do", "CANCELED"]],
      everyday: [["Stuck", "DOING"], ["Working on it", "DOING"], ["Complete", "DONE"], ["Shipped", "DONE"]],
    };
    for (const [tool, pairs] of Object.entries(tools)) expect([tool, pairs.map(([t]) => [t, suggestedRoleForTitle(t)])]).toEqual([tool, pairs]);
  });

  it("reads no stage in a title about a stage, or one that holds both kinds of finished work", () => {
    const none = ["Definition of done", "Definition of ready", "Done criteria", "QA checklist", "Review guidelines", "Triage meeting", "Archive", "Archived", "Incomplete", "Demo", "PR", "Test", "Quarterly review notes", "Closed beta", "Release notes", "Code review guidelines"];
    expect(roles(none)).toEqual(all(none, null));
  });

  it("reads through decoration: case, emoji, punctuation, counts, bracketed asides and filler words", () => {
    const done = ["✅ Done", "DONE!", "Done 🎉 (2026)", "Done [archived weekly]", "3. Done", "Done items", "All done", "Completed tasks"];
    expect(roles(done)).toEqual(all(done, "DONE"));
    expect(suggestedRoleForTitle("🚧 In progress (max 3)")).toBe("DOING");
    expect(suggestedRoleForTitle("Open issues")).toBe("TODO");
    expect(suggestedRoleForTitle("This week's tasks")).toBe("TODO");
  });

  it("takes the first stage a title names", () => {
    expect(suggestedRoleForTitle("Done this week")).toBe("DONE");
    expect(suggestedRoleForTitle("To do today")).toBe("TODO");
    expect(suggestedRoleForTitle("Sprint backlog")).toBe("TODO");
    expect(suggestedRoleForTitle("Ready for review")).toBe("REVIEW");
    expect(suggestedRoleForTitle("Ready for release")).toBe("REVIEW");
    expect(suggestedRoleForTitle("Ready for dev")).toBe("TODO");
  });

  it("matches whole words only, and not a stage that is negated", () => {
    const none = ["Inactive", "Unfinished", "Undone", "Abandonware", "Newsletter", "Reviewers", "Not done", "Almost done", "Nearly finished", "Not ready", "Un-finished"];
    expect(roles(none)).toEqual(all(none, null));
    // …unless the whole phrase is a stage of its own
    expect(suggestedRoleForTitle("Not started")).toBe("TODO");
    expect(suggestedRoleForTitle("Not now")).toBe("BACKLOG");
    expect(suggestedRoleForTitle("Not doing")).toBe("CANCELED");
    expect(suggestedRoleForTitle("Not planned")).toBe("CANCELED");
    expect(suggestedRoleForTitle("No longer needed")).toBe("CANCELED");
  });

  it("lets an everyday word name a stage only when the title says nothing else", () => {
    const none = ["Open questions", "Live shows", "Released albums", "New York", "Test cases", "Active clients", "Next of kin", "Ideas for the garden", "Waiting on client", "Groceries", "Monday", "Week 1", "Q&A", ""];
    expect(roles(none)).toEqual(all(none, null));
    // A workflow word still counts beside other words
    expect(suggestedRoleForTitle("Design backlog")).toBe("BACKLOG");
    expect(suggestedRoleForTitle("Blocked by legal")).toBe("DOING");
  });

  it("leaves a sentence that happens to hold a Status word alone", () => {
    expect(suggestedRoleForTitle("Things we have done to the house since 2020")).toBeNull();
  });

  it("agrees with the roles the Project templates give their lists", () => {
    for (const t of PROJECT_TEMPLATES) for (const [name, role] of t.lists) expect([name, suggestedRoleForTitle(name)]).toEqual([name, role ?? null]);
  });
});

describe("readTitle", () => {
  it("names the kind of stage inside a Status, for the List's glyph", () => {
    expect(readTitle("Blocked")).toEqual({ role: "DOING", kind: "blocked" });
    expect(readTitle("On hold")).toEqual({ role: "BACKLOG", kind: "hold" });
    expect(readTitle("Waiting for customer", true)).toEqual({ role: "DOING", kind: "hold" });
    for (const title of ["Ongoing", "On-going", "🔁 Ongoing work", "Ongoing projects"]) expect([title, readTitle(title)]).toEqual([title, { role: "DOING", kind: "ongoing" }]);
    // Review and Dropped are stages of their own now, with their own Status
    expect(readTitle("In review")).toEqual({ role: "REVIEW" });
    expect(readTitle("Cancelled")).toEqual({ role: "CANCELED" });
    expect(readTitle("Doing")).toEqual({ role: "DOING" });
  });

  it("gives a word near a stage a glyph and no Status, so it never changes an Item", () => {
    for (const title of ["Evergreen", "Always on", "Always-on campaigns", "Continuous improvement", "Long-running"]) {
      expect([title, readTitle(title), readTitle(title, true)]).toEqual([title, null, { role: "DOING", kind: "ongoing" }]);
      expect(newListRole(title).statusRole).toBeNull();
    }
    // A stage the title does name comes first
    expect(readTitle("Evergreen backlog", true)).toEqual({ role: "BACKLOG" });
    expect(readTitle("Evergreen ideas", true)).toEqual({ role: "NEW" });
  });

  it("reads loosely for a glyph only", () => {
    expect(readTitle("Waiting on client")).toBeNull();
    expect(readTitle("Waiting on client", true)).toEqual({ role: "DOING", kind: "hold" });
    // Whole words still: never "Inactive"
    expect(readTitle("Inactive", true)).toBeNull();
  });
});

describe("a list's role by its name", () => {
  it("starts a list with the role its name reads as", () => {
    expect(newListRole("Done")).toEqual({ statusRole: "DONE", statusRolePinned: false });
    expect(newListRole("List 3")).toEqual({ statusRole: null, statusRolePinned: false });
    expect(newListRole("Groceries")).toEqual({ statusRole: null, statusRolePinned: false });
  });

  it("pins a given role that differs from the name's, None included", () => {
    expect(newListRole("Done", "DONE")).toEqual({ statusRole: "DONE", statusRolePinned: false });
    expect(newListRole("Groceries", null)).toEqual({ statusRole: null, statusRolePinned: false });
    expect(newListRole("Done", null)).toEqual({ statusRole: null, statusRolePinned: true });
    expect(newListRole("Groceries", "DOING")).toEqual({ statusRole: "DOING", statusRolePinned: true });
  });

  it("follows a rename until a person picks the role", () => {
    const fresh = { statusRole: null, statusRolePinned: false };
    expect(listRoleForName(fresh, "Done")).toBe("DONE");
    expect(listRoleForName({ statusRole: "TODO", statusRolePinned: false }, "Doing")).toBe("DOING");
    // A name that reads as no Status never breaks the link
    expect(listRoleForName({ statusRole: "DONE", statusRolePinned: false }, "Finito")).toBe("DONE");
    // Pinned: the name no longer decides
    expect(listRoleForName({ statusRole: null, statusRolePinned: true }, "Done")).toBeNull();
    expect(listRoleForName({ statusRole: "DOING", statusRolePinned: true }, "Done")).toBe("DOING");
  });
});
