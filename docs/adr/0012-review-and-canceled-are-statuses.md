# Review and Canceled are statuses, and every Status stands for a stage

Decided 2026-12-14. todoi had five statuses (New, Backlog, To-do, Doing, Done). A list named "In review" was linked to Doing and one named "Cancelled" to Done (ADR 0010), the closest of the five, with a glyph of its own. Boards in Linear, Jira, GitHub Projects and most software teams keep Review and a dropped end state apart, so a board taken over from one of them lost both distinctions the moment its lists were linked: an item waiting on a reviewer read as Doing, and a dropped one as completed. There are now seven statuses, each standing for one stage of work.

## The stages

| Stage | Status (id) | The words lists use for it, for example |
| --- | --- | --- |
| Intake | New (`NEW`) | Triage, Inbox, Ideas, Proposed, To be discussed |
| Someday | Backlog (`BACKLOG`) | Backlog, Icebox, Later, On hold |
| Committed | To-do (`TODO`) | To do, Todo, Ready, Selected for development, Unstarted, Reopened |
| Active | Doing (`DOING`) | In progress, Started, Active, Blocked, Waiting, Pending |
| Review | Review (`REVIEW`) | In review, Code review, QA, Testing, Awaiting approval, Ready to merge, Ready for release |
| Finished | Done (`DONE`) | Done, Completed, Shipped, Resolved, Closed, Merged, Fixed |
| Dropped | Canceled (`CANCELED`) | Canceled, Cancelled, Won't do, Won't fix, Not planned, Duplicate, Obsolete |

The stage is how the phrase table in `apps/web/src/shared/item-status.ts` is organized and how this document and the glossary explain a Status. The app shows only the Status names: "Completed" is the Finished stage, so a list called Completed is linked to Done. A pass over the defaults of Linear (every workflow state and category), Jira, Azure DevOps, GitHub Projects, ITIL service desks, YouTrack, GitLab, Asana, ClickUp, Monday and Shape Up set the table; `item-status.test.ts` holds each tool's names to their Status.

## The rules

- **Review is open work.** An item in Review is not done; Status follows List moves it there and out like any other.
- **Canceled is closed.** Done and Canceled are the closed statuses (`CLOSED_STATUSES`, `isClosedStatus`): an item in either is done, so it is hidden with "Show completed Items" off, never overdue, and unchecking it reopens it to the Status it had (`statusChange`, `reopen` in `shared/completion`). Checking a box still means Done; Canceled is picked as a Status, taken from a list, or read from a file. A canceled item shows a gray outlined ring with a cross (a gray `circle-x` on cards and Calendar chips) where a done one shows the filled green check, and the activity log says "canceled “…”". In a linked list, whose Status picker is locked, Done and Canceled stay pickable: a Status pick never moves an item. The Item window's and the card's ⋯ menus offer **Cancel Item** (**Reopen** on a canceled one) above Archive, so an item can be canceled wherever its Status field is hidden. Cancel Item is the Canceled twin of the checkbox (revisited 2026-12-15): where "Checked items move to Done" is on and the project has a visible Canceled list, it also moves the item there and Reopen sends it back; without one the item stays, and the toast says so ("Canceled “…” — stays in Doing"). The "Show closed Items" setting (formerly "Show completed Items") hides done and canceled items alike.
- **Files** (Embridge, JSON, YAML) keep `done` as the checkbox and write `status: canceled` beside a ticked box, and `status: review` on an open item. A ticked box with an open Status, or an unticked one with `canceled`, follows the box, with a warning, as Done did.
- **Titles about a stage name none**: "Definition of done", "QA checklist", "Triage meeting". "Archive" names no stage any more, since an archive holds finished and dropped work alike; a list already linked by that name keeps its role.
- **Colorize** gives Review a violet wash in both themes; Canceled stays neutral, like Backlog.
- **"Checked items move to Done"** moves a checked item to the Done list, and an item closed with Cancel Item to the Canceled list; a Canceled list also collects what is moved or linked there.

## Options considered

- **Keep five statuses and show the stage as a glyph (as before).** Less to build, but a filter, a group and a file can't tell Review from Doing or a dropped item from a completed one, which is what boards from Linear and Jira rely on.
- **Canceled as an open Status.** Simpler invariant (done ⇔ Done), but a canceled item would count as open work, keep its due date alive and show in every open filter. Linear, Jira and GitHub all treat it as closed.
- **Canceled closed with the same look as Done.** Less to build, but the green check says "completed", which a dropped item is not.
- **Show stage names in the app.** Rejected for minimalism: the Status name is enough, and the stage only explains why a word maps where it does.
