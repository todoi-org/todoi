/** Stable status ids, in workflow order. Mirrors the Postgres enum in the schema. */
export const ITEM_STATUSES = ["NEW", "BACKLOG", "TODO", "DOING", "REVIEW", "DONE", "CANCELED"] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];
/** Display names: the client's Status registry and the server's activity text ("— Status set to Doing") */
export const STATUS_NAMES: Record<ItemStatus, string> = { NEW: "New", BACKLOG: "Backlog", TODO: "To-do", DOING: "Doing", REVIEW: "Review", DONE: "Done", CANCELED: "Canceled" };

/**
 * The closed statuses: an item in one is done (its box is checked). Done finished it, Canceled dropped it. Checking a
 * box means Done; Canceled is picked as a Status or taken from a list.
 */
export const CLOSED_STATUSES = ["DONE", "CANCELED"] as const satisfies readonly ItemStatus[];
export type ClosedStatus = (typeof CLOSED_STATUSES)[number];
export const isClosedStatus = (status: ItemStatus | null | undefined): status is ClosedStatus => status === "DONE" || status === "CANCELED";
/** The Status a done (or open) item shows: a done one Done unless it was Canceled, an open one never a closed Status. */
export const statusForDone = (done: boolean, status: ItemStatus | null | undefined): ItemStatus | null => (done ? (isClosedStatus(status) ? status : "DONE") : isClosedStatus(status) ? null : (status ?? null));

// ── Reading a list's name as a Status (docs/adr/0010-a-list-takes-its-status-role-from-its-name.md) ──
// A list named like a workflow stage takes that Status as its role, when it is created and when it is renamed
// (listRoleForName below). Each Status stands for one stage of work, and the table gathers the words boards use for
// it (Linear, Jira, Azure DevOps, GitHub Projects, ITIL, YouTrack, GitLab, Asana, Shape Up…): "Completed", "Shipped" and
// "Resolved" are the Finished stage, so Done; "Won't fix" and "Duplicate" are the Dropped stage, so Canceled.
//
//   Stage      Status    Stage      Status
//   Intake     New       Review     Review
//   Someday    Backlog   Finished   Done
//   Committed  To-do     Dropped    Canceled
//   Active     Doing
//
// A few titles name a stage the statuses only come close to: "Blocked" and "Waiting" are Doing, "On hold" is Backlog.
// They keep a glyph of their own (TitleKind).

/**
 * What kind of stage a title names inside its Status: picks the list's glyph ("Blocked" is Doing with its own icon).
 * "ongoing" is work that never finishes; unlike the other two it is a plain way of saying its Status (statusOfWord).
 */
export type TitleKind = "blocked" | "hold" | "ongoing";
export interface TitleReading {
  role: ItemStatus;
  kind?: TitleKind;
}

interface PhraseGroup extends TitleReading {
  /** Workflow words that mean the stage wherever they stand in a short title ("Done this week") */
  strong?: string;
  /** Everyday words that mean the stage only when the title says nothing else ("Open", but not "Open questions") */
  weak?: string;
  /** Words close to the stage that pick the glyph and nothing else: they never link a list, whose Items would then change Status */
  near?: string;
}

/** Comma-separated phrases in their normal form: lower case, words separated by one space, no apostrophes. */
const PHRASE_GROUPS: ReadonlyArray<PhraseGroup> = [
  // Intake
  {
    role: "NEW",
    strong: "triage, untriaged, needs triage, to triage, intake, unsorted, to sort, to be sorted, uncategorized, uncategorised, proposed, proposals, brainstorm, to be discussed, to discuss, needs discussion, for discussion, unreviewed, funnel, betting table, raw ideas",
    weak: "new, inbox, incoming, request, requests, idea, ideas, suggestion, suggestions, reported, submitted, pitch, pitches, shaping",
  },
  // Someday
  {
    role: "BACKLOG",
    strong: "backlog, product backlog, icebox, ice box, someday, some day, someday maybe, parking lot, parked, wishlist, wish list, not now, deferred, postponed, shelved, nice to have, on ice, back burner, backburner",
    weak: "later, future, maybe, unscheduled, unplanned, long term, unprioritized, unprioritised",
  },
  { role: "BACKLOG", kind: "hold", strong: "on hold", weak: "hold, paused" },
  // Committed
  {
    role: "TODO",
    strong: "to do, todo, todos, to dos, up next, next up, queued, not started, unstarted, sprint backlog, ready to start, ready for dev, ready for development, ready for work, selected for development, to be done, must do, reopened, re opened",
    weak: "ready, next, queue, planned, scheduled, upcoming, open, assigned, committed, defined, today, tomorrow, this week, this sprint, current sprint, sprint, this cycle, current cycle, bet, bets",
  },
  // Active
  {
    role: "DOING",
    strong: "doing, in progress, in process, wip, work in progress, in development, in dev, in implementation, in flight, underway, under way, working on, working on it, being worked on, in the works",
    weak: "progress, active, started, now, current, dev, developing, development, implementing, building, deploying, escalated, uphill, downhill",
  },
  { role: "DOING", kind: "ongoing", strong: "ongoing, on going", near: "always on, evergreen, continuous, continuously, continual, perpetual, long running" },
  { role: "DOING", kind: "blocked", strong: "blocked, stuck, impeded", weak: "blockers, impediments" },
  { role: "DOING", kind: "hold", weak: "waiting, waiting on, waiting for, awaiting, pending" },
  // Review: the work is finished and waits on a check (a reviewer, QA, an approval, a merge or a release)
  {
    role: "REVIEW",
    strong:
      "in review, in code review, under review, ready for review, needs review, awaiting review, waiting for review, pending review, review requested, to review, to be reviewed, in qa, ready for qa, in testing, in test, ready for testing, ready for test, to test, to be tested, to verify, to be verified, ready for verification, in uat, ready for uat, awaiting approval, waiting for approval, pending approval, needs approval, ready for approval, ready to merge, ready for merge, awaiting merge, ready for release, ready to release, awaiting release, ready for deploy, ready to deploy, ready for deployment, awaiting deploy, awaiting deployment, in staging, on staging, ready for demo, to demo, awaiting sign off, needs sign off, ready for sign off",
    weak: "review, reviews, reviewing, code review, peer review, design review, qa, uat, testing, verify, verification, validating, validation, approval, approvals, acceptance, sign off, signoff, staging, pull requests, merge requests",
  },
  // Finished
  {
    role: "DONE",
    strong: "done, all done, done done, completed, finished, shipped, launched, deployed, delivered, resolved, solved, signed off",
    weak: "complete, completion, finish, closed, merged, released, published, live, in production, fixed, verified, approved, accepted",
  },
  // Dropped
  {
    role: "CANCELED",
    strong:
      "canceled, cancelled, wont do, will not do, not doing, wont fix, wontfix, will not fix, not planned, dropped, rejected, declined, abandoned, discarded, scrapped, descoped, de scoped, out of scope, superseded, no longer needed, no longer relevant, cant reproduce, cannot reproduce, can not reproduce, not reproducible, non reproducible, unreproducible, not a bug, works as designed, works as intended, working as intended, closed as duplicate",
    weak: "duplicate, duplicates, removed, obsolete, invalid, killed, by design, as designed, graveyard, trash",
  },
];

interface Phrase extends TitleReading {
  words: string[];
  weight: "strong" | "weak" | "near";
}
/** Every phrase by its first word, longest first: the reader takes the longest one that fits at each word. */
const PHRASES_BY_FIRST_WORD: ReadonlyMap<string, Phrase[]> = (() => {
  const out = new Map<string, Phrase[]>();
  for (const { role, kind, strong, weak, near } of PHRASE_GROUPS) {
    for (const [text, weight] of [[strong, "strong"], [weak, "weak"], [near, "near"]] as const) {
      for (const phrase of (text ?? "").split(",")) {
        const words = phrase.trim().split(" ");
        if (!words[0]) continue;
        out.set(words[0], [...(out.get(words[0]) ?? []), { role, ...(kind ? { kind } : {}), words, weight }]);
      }
    }
  }
  for (const list of out.values()) list.sort((a, b) => b.words.length - a.words.length);
  return out;
})();

/** Words a title may carry around its Status words without changing what it says ("Done items", "Sprint 12", "This week's tasks") */
const FILLERS = new Set("a an the of for and or in on at to by my our your this that these all list lists item items task tasks ticket tickets issue issues card cards story stories bug bugs column columns stuff things work week month workflow status statuses state states stage stages".split(" "));
/** A word that turns the next one around ("Not done", "Almost finished"): such a title names no stage, unless the whole phrase is known ("Not started") */
const NEGATORS = new Set("not no non never almost nearly half partly partially un".split(" "));
/** A word that makes the title about a stage rather than the stage itself ("Definition of done", "QA checklist"): it names none */
const ABOUT_A_STAGE = new Set("definition definitions criteria checklist checklists guideline guidelines process policy policies rules template templates meeting meetings".split(" "));
/** Board titles are short; a sentence that happens to hold a Status word is not a stage */
const MAX_TITLE_WORDS = 6;

/** "✅ Done (this week)" → ["done"]: lower case, bracketed asides, possessives and apostrophes dropped, everything but letters and digits a space */
const titleWords = (title: string) =>
  title
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .replace(/['’]s\b/g, "")
    .replace(/['’]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/**
 * The workflow stage a title names, or null. Whole words only ("Inactive" is not "active", "Unfinished" is not
 * "finished"), the first stage named wins ("Done this week" is Done), and an everyday word counts only when the rest
 * of the title is filler ("Open issues" is To-do; "Open questions" and "Waiting on client" name no stage).
 * `loose` lets an everyday word count beside other words too, and a word near a stage where the title names none
 * ("Evergreen"): for a glyph ("Waiting on client" gets the pause icon), never for a link.
 */
export function readTitle(title: string | null | undefined, loose = false): TitleReading | null {
  const t = title ?? "";
  // A just-added list's placeholder name ("List 3" in the app, "New list" / "New list 2" elsewhere) is not the New
  // status: no role, so Colorize gives it a pool tint and the Status role picker suggests nothing.
  if (/^\s*(?:new\s+)?list(?:\s+\d+)?\s*$/i.test(t)) return null;
  const words = titleWords(t);
  if (!words.length || words.length > MAX_TITLE_WORDS) return null;
  const found: Phrase[] = [];
  let onlyFiller = true;
  for (let i = 0; i < words.length; ) {
    const phrase = PHRASES_BY_FIRST_WORD.get(words[i]!)?.find((p) => (loose || p.weight !== "near") && p.words.every((w, j) => words[i + j] === w));
    if (phrase) {
      found.push(phrase);
      i += phrase.words.length;
      continue;
    }
    if (NEGATORS.has(words[i]!) || ABOUT_A_STAGE.has(words[i]!)) return null;
    if (!FILLERS.has(words[i]!) && !/^\d+$/.test(words[i]!)) onlyFiller = false;
    i++;
  }
  const hit = found.find((p) => p.weight === "strong" || (p.weight === "weak" && (loose || onlyFiller))) ?? found.find((p) => p.weight === "near");
  return hit ? { role: hit.role, ...(hit.kind ? { kind: hit.kind } : {}) } : null;
}

/** The Status a title names: a list's role by its name, the role picker's "Suggested" hint, and Status words in imported files. */
export const suggestedRoleForTitle = (title: string | null | undefined): ItemStatus | null => readTitle(title)?.role ?? null;

/** A list's Status link: the role, and whether a person chose it (then the name no longer decides it). */
export interface ListRole {
  statusRole: ItemStatus | null;
  statusRolePinned: boolean;
}

/**
 * The link a list starts with. No role given: the one its name reads as. A role given (None included) that differs
 * from the name's is somebody's choice and stays pinned; one that agrees with the name keeps following it.
 */
export function newListRole(name: string, given?: ItemStatus | null): ListRole {
  const named = suggestedRoleForTitle(name);
  return given === undefined ? { statusRole: named, statusRolePinned: false } : { statusRole: given, statusRolePinned: given !== named };
}

/**
 * The role a list has once it is called `name`: the Status the new name reads as, unless a person picked the role
 * (pinned). A name that reads as no Status keeps the role: renaming "Done" to "Finito" never breaks the link.
 */
export const listRoleForName = (list: ListRole, name: string): ItemStatus | null => (list.statusRolePinned ? list.statusRole : (suggestedRoleForTitle(name) ?? list.statusRole));

/**
 * What a patch to a list does to its link: a role in the patch is a person's pick and pins it; a new name alone gives
 * the role that name reads as. The API applies it and the device predicts it for an edit not yet sent.
 */
export function listRolePatch(list: ListRole, patch: { name?: string; statusRole?: ItemStatus | null }): Partial<ListRole> {
  if (patch.statusRole !== undefined) return { statusRolePinned: true };
  if (patch.name === undefined) return {};
  const statusRole = listRoleForName(list, patch.name);
  return statusRole === list.statusRole ? {} : { statusRole };
}
