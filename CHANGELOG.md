# Changelog

Notable changes to Todoi are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Each version is also published as a [GitHub release](https://github.com/todoi-org/todoi/releases).

## [Unreleased]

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

[Unreleased]: https://github.com/todoi-org/todoi/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/todoi-org/todoi/compare/v0.0.1...v0.1.0
[0.0.1]: https://github.com/todoi-org/todoi/releases/tag/v0.0.1
