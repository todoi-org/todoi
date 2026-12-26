# A list takes its Status role from its name, until a person picks one

> Update 2026-12-14 (ADR 0012): Review and Canceled are statuses now, so "In review" and "QA" are linked to Review and "Cancelled" and "Won't do" to Canceled, no longer to Doing and Done. "Archive" names no stage. The rest of this record is as decided.

> Update 2026-12-23: "Ongoing" is still Doing, with a glyph of its own (`TitleKind` "ongoing", the infinity sign). It stays a plain way of saying Doing in a `status:` field, unlike "blocked". A phrase group can also list `near` words ("Evergreen", "Always on"): they pick the glyph and never link the list, so no Item changes Status by them.

Decided 2026-12-02. A list's Status role used to be linked "only by explicit configuration, never by matching title text": the name gave the role picker a "Suggested" hint and nothing else. In use, that left a board whose "Done" list had no role. It had been added in the app as "List 3" and renamed, so "Status follows List" had nothing to follow, the items added to it got no Status, and the item window kept showing an editable Status field. Meanwhile the list's icon and its Colorize tint came from the name, so it looked linked. We now read the name: a list named like a workflow stage is linked to the closest of the five statuses when it is created and each time it is renamed, until somebody picks a role in the list's menu.

## The rule

- **Reading a name** (`readTitle` in `apps/web/src/shared/item-status.ts`): one table of about 180 phrases, each belonging to a Status. Whole words only, so "Inactive" is not Doing and "Unfinished" is not Done. Case, emoji, punctuation, counts, bracketed asides and filler words ("items", "tasks", "the") are ignored. The first stage a title names wins ("Done this week" is Done). A negated stage ("Not done", "Almost finished") names none, unless the whole phrase is a stage of its own ("Not started"). A title longer than six words names none.
- **Strong and weak phrases.** A workflow word ("backlog", "in progress", "done") counts wherever it stands in the title. An everyday word ("open", "next", "live", "review", "waiting") counts only when the rest of the title is filler: "Open issues" is To-do, while "Open questions", "Live shows" and "Waiting on client" name no stage.
- **Closest Status.** There are five statuses, so the usual board titles map to the nearest one: "In review", "QA", "Blocked" and "Waiting" are Doing; "On hold", "Later" and "Icebox" are Backlog; "Today", "This week", "Sprint" and "Next" are To-do; "Cancelled", "Won't do" and "Archive" are Done. A title keeps its own glyph inside its Status (`TitleKind`: review, blocked, hold, cancelled).
- **When it applies** (`newListRole`, `listRoleForName`): on create (the app, a template, an import) and on rename. A new name that reads as a Status sets that role. A new name that reads as none keeps the role the list has, so renaming "Done" to "Finito" never breaks the link. The placeholder name of a just-added list ("List 3") reads as none.
- **A person's pick wins** (`lists.status_role_pinned`): choosing a role in the list's menu, None included, pins it, and renames leave a pinned role alone. A list created with a role that disagrees with its name starts pinned.
- **Items are never rewritten silently.** A rename that gives a list with items a role opens the same review as a role change: "Apply to existing items" or "Future moves only".
- **What the list shows follows the stored role**, not the name: its Colorize tint, and its automatic icon (`listIconFor`). An unlinked "Done" list shows a plain circle and takes a pool tint.

## Options considered

- **Keep explicit links only, and prompt.** A toast or a dialog after a rename ("Link Done to the Done status?"). It keeps the old guarantee, but it asks a question whose answer is nearly always yes, at the moment a person is setting up a board.
- **Match on rename only when the list has no role.** No new column, but a person who picked None for a list called "Done" would have it linked again by the next rename, and a renamed "To-do" list would never become "Doing".
- **Follow the name always, with no pin.** Simplest, but it takes away the choice to keep a "Done" list unlinked or to give "Stuff" a role.
- **Read the name and remember a person's pick (chosen).** One boolean per list. The common case needs no action, and the exception is one pick in a menu that already exists.
- **Loose matching of any Status word anywhere in the name** (what the suggestion did before). Fine for a hint, too eager for a link that sets Status and checks items off: "Inactive" read as Doing and "Unfinished" as Done.

## Consequences

- A list called "Cancelled" or "Archive" is linked to Done, so items moved into it are checked and count as completed. That is the closest of the five statuses; a person who wants otherwise picks None or another role in the list's menu.
- A `status:` field on an item in an imported file is read by the same table, but only where it names one of the five ("in progress", "completed"). A value they only come close to ("blocked", "in review") is kept as written, with a warning, so a file round-trips unchanged.
- An export made before this change has no `statusRolePinned`; restoring it pins the roles that disagree with their list's name, so every list keeps the role the export recorded.
- The Status field in the item window is hidden whenever the item's list has a role and the item's Status is that role: the List field says both. Before, it was hidden only when every visible list had a role, and otherwise showed a locked "Doing · set by list" field that repeated the list. A list without a role, or a Status that differs from the role, still shows an editable Status.
- To teach todoi a new title, add the phrase to `PHRASE_GROUPS` (strong or weak) and a case to `apps/web/src/shared/item-status.test.ts`. Existing lists pick it up at their next rename, not retroactively.
