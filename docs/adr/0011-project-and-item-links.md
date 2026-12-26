# Project and Item links: a slug at the root, keys that survive moves

Decided 2026-11-27 (the link format) and 2026-12-08 (four gaps found while checking it). A link is what people bookmark, paste into chats and receive in emails and calendars, so its form has to stay readable and keep working after the things it names move. The full syntax is in docs/links.md; the rules live in `apps/web/src/shared/projectLinks.ts`.

## The format (2026-11-27)

- **A Project lives at its slug, at the root:** `https://tasks.example.com/xwk9err5ms`. Ten characters from 32 lowercase letters and digits without `o`, `0`, `1` and `l`, always with a digit; made by the database (`project_slug()`), separate from the database id, never changed.
- **An open Item is named by its key:** `?item=MP-102`, or by its id while it has none (Inbox Items). The view rides in `v=`.
- **Id links open too:** `/p/<id>` and `?item=<id>` are rewritten to this form.
- **No route at the root may read as a slug:** no top-level path of exactly 10 characters with a digit from 2 to 9.

## What changed on 2026-12-08

1. **An old key still finds its Item after a move to another group.** A key is its group's prefix and a number the group issues, so moving a Project to another Project Group (`moveProjectToGroup`), or an Item into another group's Project (`moveItem`), gives the Items new keys. Links already sent kept the old key, and the old number could belong to another Item of the same Project by then: a Project moved into a group whose counter was at 3 turned Items 1–5 into 3–7, and the old `?item=LK-3` opened the former LK-1. Now each key an Item leaves is kept (`item_old_keys`, `apps/web/src/server/services/itemKeys.ts`), and a link is resolved like this:
   - A key with the Project's own prefix is today's key: an Item of the Project, or one moved to another Project of the group (which keeps its number); failing that, an Item that had the key before it left.
   - A key with another prefix is an old key first, and today's number only when no Item had that key in this Project, which is what a renamed prefix looks like.
   - An old key whose Item was deleted forever names nothing ("This Item doesn't exist"): its row stays with an empty Item, so the key never falls back to whoever has the number now.
   - The client matches a key by number only when it has the Project's prefix (`findItemByRef`). Any key none of the Project's Items has now goes to the server, whatever its prefix: an Item that went to the Inbox and came back has a new number under the same prefix. The client opens the Item the server names and rewrites the address to the current key; an Item that is elsewhere now gets MissingItem's "is in <Project>" with Open it there.
2. **The Archive and Search name a Project by its slug in their links** (`/archive?project=<slug>`, `/search?project=<slug>`), and still read an id from older links (`useProjectFromQuery` in `apps/web/src/client/app/projectNav.ts`). Two query values stay ids on purpose, because they are a page's own state rather than a link anyone shares: Settings' `row=` and Search's `item=` for the open result.
3. **A new Project never shows `/p/<id>`.** Checked in the browser: Create waits for the server's answer, which carries the slug, so an offline Create waits in the dialog and the Project then opens at its slug. The `/p/<id>` fallback in `useProjectNavigate` remains for a Project this browser hasn't seen yet, and is rewritten as soon as it loads.
4. **The route rule is tested** (`apps/web/src/shared/rootPaths.test.ts`): it reads the app's routes, `apps/web/public/` and the server's own root paths from their sources, and fails on any name `isProjectSlug` accepts.

## Options considered (old keys)

- **Put the Item id back in links** (`?item=MP-102~<id>`). Always exact, but long again, which is what the format set out to avoid.
- **Keep numbers when a Project changes group.** Numbers are unique per group, so they would clash with the destination's Items; it would mean reworking keys.
- **Compare the prefix and refuse a mismatch.** Stops wrong Items opening, but breaks every link after a prefix rename, which docs/links.md promises keeps working.
- **Keep the old keys (chosen).** One small server-only table, written in the two move paths; links already sent keep working, and nothing changes for links that are current.

## Consequences

- `item_old_keys` grows by one row per keyed Item per move into another Project (another group's, or the Inbox). Its rows go with their Project; an Item deleted forever leaves its rows with an empty Item. No client keeps a copy.
- A key can be recorded twice in one Project only if its group gets back an earlier prefix; then the Item that had it last wins (the upsert), which is the one a recent link means.
- A made-up prefix with a real number opens today's Item with that number, the price of keeping renamed prefixes working.
- The lookup returns only an Item id; reading the Item is checked by its own route, so a link to a Project someone can't read still shows "You can't open this Item".
- A slug in `/archive?project=` that can't be placed (unknown, no access, offline) shows the Archive's load error, as an unknown id did.
