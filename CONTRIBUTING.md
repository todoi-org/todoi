# Contributing

[Issues](https://github.com/todoi-org/todoi/issues) and [pull requests](https://github.com/todoi-org/todoi/pulls) are welcome. Found a security problem? Report it privately: see [SECURITY.md](SECURITY.md).

There is no fixed response time, and not every idea or pull request is taken on. For anything bigger than a fix, open an issue first, so that you don't spend time on something that won't be merged.

## Set up

Follow [Quick start](README.md#quick-start) in the README.

## Make a change

- **Where things are:** the web app and its server are in [apps/web](apps/web), with their tests and settings. The root holds what concerns the whole project. Run the commands from the root.
- Look for existing code to reuse first, and keep a pull request to one subject.
- **Words and looks:** [DESIGN.md](apps/web/DESIGN.md) has the rules for copy, colors, components and behavior. [GLOSSARY.md](GLOSSARY.md) has the names Todoi uses.
- **CSS classes:** [docs/design/css-class-names.md](docs/design/css-class-names.md).
- **Sync:** [docs/sync.md](docs/sync.md), and the decisions behind it in [docs/adr](docs/adr).
- **Database:** edit `apps/web/src/server/db/schema.ts`, then run `npm run db:generate` and commit the new migration. Never edit a migration that is already on `main`: servers have applied it.
- **What people notice** goes under *Unreleased* in [CHANGELOG.md](CHANGELOG.md).

## Test it

| Command | What it runs | It needs |
| --- | --- | --- |
| `npm run check` | Types, lint and unit tests | Nothing else |
| `npm run test:integration` | The server against PostgreSQL, each file in a throwaway database | PostgreSQL, with a role that may create databases |
| `npm run test:storybook` | The components' stories, in both themes, light and dark | `npx playwright install chromium`, once |
| `npm run test:e2e` | The app in a browser | PostgreSQL and the same browser |
| `./scripts/backup.test.sh` | A backup and its restore, on a Compose project of its own | Docker |

`npm install` turns on a pre-push hook that runs `npm run check` on what you push. To turn it off, run `git config --unset core.hooksPath`; the next `npm install` turns it on again.

GitHub runs all but the end-to-end tests on every pull request. Those run only on your machine, so run the ones that cover the screens you change, such as `npm run test:e2e -- tests/e2e/exports.spec.ts`.

## Licence

Contributions are accepted under the Apache-2.0 licence (see section 5 of [LICENSE](LICENSE)). There is no contributor licence agreement or sign-off to add.
