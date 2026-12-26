# Todoi design spec

How Todoi looks, reads and behaves, for anyone who changes it. This page is the summary; the rules are in [docs/design](../../docs/design), one file per subject.

Reconcile the spec with the current implementation when they disagree. Production React architecture, Base UI behavior, state ownership and server contracts take priority. Keep it in sync when a rule changes.

## In short

- **Feel:** familiar, stable, predictable. Conventional kanban idioms, flat colors, small fast animations (100–150 ms) and no bounces.
- **Words:** `Account → Project group → Project → List → Item → Subitem`. In copy always "Item", "List" and "Project", never "card", "column" or "board". Content types are capitalised where they name the thing, and a count stays lowercase ("3 items"). US English, second person, labels that start with a verb. No emoji in the app's own text.
- **Looks:** two themes, Rounded and Minimal, each light and dark. Every color, size and shadow is a token, so nothing is set by hand in a component. Text and controls keep readable contrast in all four.
- **Behavior:** everything works from the keyboard, focus returns to where it was, and an action answers with a toast that offers Undo where it can. Reduced motion is respected everywhere.
- **Sizes:** desktop from 1024px, then tablet and phone. A dialog becomes a full-screen sheet on a phone, a menu a bottom sheet.
- **Code:** Base UI (`@base-ui/react`) provides behavior for Popover, Menu, Select and Dialog, with the spec's classes and tokens on top. Component CSS is plain, token-only `.css` with `td-*` class names ([how they are named](../../docs/design/css-class-names.md)), never Tailwind. Tiptap is used only for content-heavy fields and must serialise to the spec's Markdown subset. Icons come from `lucide-react` through an explicit map.

## Where to look

Comments in the code point here as `DESIGN.md › Drag & drop`. Find the subject in the last column.

| File | About | Subjects |
| --- | --- | --- |
| [foundations.md](../../docs/design/foundations.md) | Words, colors, type and icons | Content fundamentals (copy, casing, spelling, timestamps, activity entries) · Visual foundations (themes × modes, appearance preferences, label palette, stacking, hover states, animation, tooltips) · Iconography |
| [interaction.md](../../docs/design/interaction.md) | Mouse, keyboard and moving things | Item keys · Quick-add · Selection and bulk actions · Saved views · Shortcut map and suggestions · Board quick edit · Drag & drop · Files onto items · Command palette · Search · Toasts and feedback · Undo · Filtering · Group by · Subnavbar rows · Inline editing primitives · Moving between Projects |
| [item-window.md](../../docs/design/item-window.md) | What an Item holds | Item overlay and its aside · Assignees · Labels · Description · Dates · Repeat · Attachments · Cover · Comments and mentions · Watch · Relations · Subitems |
| [views-and-lists.md](../../docs/design/views-and-lists.md) | List, Board, Calendar | Views · Statuses · Lists & Status linking · Project automation setting · List and Project icon colors · Reordering, hiding and deleting Lists |
| [projects.md](../../docs/design/projects.md) | A Project's life | Create · Settle · Log · Welcome · Welcome tour · Archive & Trash |
| [states-and-messages.md](../../docs/design/states-and-messages.md) | What the app says | Empty, loading and error states · PreviewImage · Connection and sync recovery · Missing and failed data · Data freshness · Notifications · Export & print · Restore |
| [responsive.md](../../docs/design/responsive.md) | Desktop, tablet and phone | Breakpoints · Page header · Compact toolbar · Touch drag · Sheets · Sidebar and its reordering |
| [accounts-and-settings.md](../../docs/design/accounts-and-settings.md) | Accounts and settings | Sign-in and sign-up · Invites · Guests · Emails · Settings and Account pages · Storage & sync · Cookies · API tokens · My activity · Operator console |
| [components.md](../../docs/design/components.md) | Where each component lives | The app's stack · Core controls, Dialog, Select, Icon picker · every other component by folder |

## Where things live

In the spec, `design/…`, `app/…` and `data/…` paths are under `src/client/`, `tokens/…` under `src/client/design/`, and `shared/…`, `server/…` and `services/…` under `src/` (the last under `src/server/`). The design system is in `src/client/design/`: components as `.tsx` files with co-located `.css`, tokens in `tokens/` (imported once through `design/index.css`), fonts in `design/fonts/`, sample covers in `design/covers/`. `npm run storybook` shows the components.
