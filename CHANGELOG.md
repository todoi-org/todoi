# Changelog

Notable changes to Todoi are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Each version is also published as a [GitHub release](https://github.com/todoi-org/todoi/releases).

## [Unreleased]

## [0.3.1] - 2026-12-28

### Fixed

- **Z** takes back the last change that can be undone, also while it is still being saved, and the **Undo** button takes back what its message says. Both could take back the change before it. If that change is refused, nothing else is undone.
- Changes made quickly one after another each keep their own Undo. Before, only the last one could be undone. The same goes for a change made in an Item that you close right away.
- Z does something every time a message offers Undo. While an earlier Undo was still being saved, it did nothing.

## [0.3.0] - 2026-12-28

### Added

- An Item can say who made it in full: a person, the AI they used, a separate agent, and who answers for that agent, such as "Robin with Scout (Claude Opus 5.6), for Martin". In Markdown it is `author: Robin with Claude Opus 5.6, author-agent: Scout for @martin`, and JSON can also give the AI's provider, model and version ([project file format](docs/guide/project-file.md#who-made-an-item)). Import, Markdown and JSON exports and **Export everything** keep it, and correcting the person keeps the rest.
- If a Todoi file says two different things about who made an Item, Import shows both and asks which to keep.
- **Export Project as JSON 1.0, for older tools**, in the command palette.

### Changed

- The JSON project file is version 1.1, with an optional `creator` on an Item. A file without one still says 1.0. Files made by 0.2.1 import as before, with two exceptions. In a name, "for", "using" and "with" can now say more: `Agent Claude for Chrome` is Claude, who answers to Chrome, `Agent Scout using Claude` is Scout, who used Claude, and `Agent Smith with Claude` is one agent. And `author-agent`, `author-provider` and `author-model` beside an `author`, which 0.2.1 kept as custom fields, are now part of who made the Item. Items already in Todoi keep the creator they show; an export of one with such a name can read differently when you import it again. 0.2.1 reads a 1.1 file too: it says that it leaves out `creator`, and keeps the words in `author` and `author-agent`.
- **Change**, beside who created an Item, saves once, when its panel closes.

### Fixed

- Deleting an account keeps its name on Items that only credit it: as who made them, or who answers for the agent.
- A Board with more Lists than fit fades out at the side where it goes on. The fade was missing from production builds.

## [0.2.1] - 2026-12-27

### Added

- Todoi can run under a path of a site, such as `https://example.com/todoi`: put the whole address in `APP_URL` and build with it ([README](README.md#under-a-path)).

## [0.2.0] - 2026-12-26

Todoi is now a React app with its own server and a PostgreSQL database. It replaces the three static files of 0.1.0: data lives on your server instead of in the browser's `localStorage`, and there is no upgrade path from one to the other.

To take your Items along, export each Project from 0.1.0 as CSV (**Share**) and import the files one by one. The CSV brings titles, descriptions, Lists, Subitems, Statuses, priorities, labels, and start and due dates. Everything else stays behind, such as Comments, relations and attachments.

### Added

- Accounts, guest workspaces, Project roles, invite links, public Projects and an Inbox with email notifications.
- Emails through your own mail server (SMTP), Resend or SMTP2GO, with one setting to switch between them.
- Sync across devices and tabs, with offline use.
- Project groups, assignees, watchers, relations, recurrence, covers and attachments.
- A repeating Item also shows on its later dates in the Calendar, as lighter previews that open the Item.
- A JSON API with personal tokens.
- Import from Markdown, Todoi JSON, Trello and CSV; a full `.zip` export that restores.
- An operator console at `/admin`, rate limits, storage limits and a disk guard.
- A `Dockerfile` and a `compose.yaml` to host it yourself, and a `compose.demo.yaml` to try it with sample data.
- `scripts/backup.sh`: backs up the database and the uploads of a Compose server to one file, and restores it.
- A Rounded theme beside the Minimal one.
- [SECURITY.md](SECURITY.md): how to report a security problem privately.

## [0.1.0] - 2026-12-19

### Added

- Board view: a Project's Lists as columns. Drag cards between columns, drag a column header to reorder the Lists, and use the quick actions and ⋯ menu on each card.
- Calendar view by Day, Week, Month or Year. Items sit on their due date, and Items with a start and due date show as bars. Drag an Item to another day to reschedule it. A **No date** tray lists the open Items that have no due date.
- Switching views from the Project header, the command palette, or <kbd>G</kbd> then <kbd>L</kbd>, <kbd>B</kbd> or <kbd>C</kbd>. Each Project remembers the view you last picked.
- A **Default view** in Project settings. A Project made from the Kanban template opens on its Board.
- A **Sidebar icons** setting.
- A read/unread toggle on each Inbox row.
- A search box in the keyboard shortcuts dialog, and in **Make Subitem of…**.

### Changed

- Search results are simpler: the match line no longer shows a field icon.
- Settings › This device is now called **Storage**.
- "Project Group" is now written "Project group" throughout.
- The Docs cover the Board and Calendar views.

### Fixed

- The README and the 0.0.1 notes said the workspace exports as JSON from Settings. It doesn't. A JSON copy can be downloaded only from the notice shown when saving fails, and Import can't read that copy back. The README now describes export (PDF or CSV from Share) and import correctly.

## [0.0.1] - 2026-12-11

First public release.

### Added

- The task manager as three files (`index.html`, `app.js`, `styles.css`) that run in the browser with nothing to install or build.
- List view with Projects, Lists, Items, Subitems, Comments, labels, dates, filters, sorting and saved views.
- A minimal theme with Light and Dark mode.
- Data kept in the browser's `localStorage`, with JSON export, import and a sample-data reset in Settings.
- Apache-2.0 licence.

[Unreleased]: https://github.com/todoi-org/todoi/compare/v0.3.1...HEAD
[0.3.1]: https://github.com/todoi-org/todoi/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/todoi-org/todoi/compare/v0.2.1...v0.3.0
[0.2.1]: https://github.com/todoi-org/todoi/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/todoi-org/todoi/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/todoi-org/todoi/compare/v0.0.1...v0.1.0
[0.0.1]: https://github.com/todoi-org/todoi/releases/tag/v0.0.1
