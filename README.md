# Todoi

[![Licence: Apache 2.0](https://img.shields.io/badge/licence-Apache_2.0-blue.svg)](LICENSE)

A task manager web app. Flexible, lightweight, minimalist.

<p>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.webp">
  <img src="docs/images/board-light.webp" alt="A Project in the Board view: its Lists side by side, with Items as cards that carry labels, dates, covers and people">
</picture>
</p>

A React app with its own API, on PostgreSQL. Run it on your machine or host it yourself.

- [Features](#features)
- [Try it](#try-it)
- [Quick start](#quick-start)
- [Production](#production)
- [Development](#development)
- [Contributing](#contributing)
- [About the project](#about-the-project)
- [Licence](#licence)

## Features

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/quick-add-dark.webp">
  <img src="docs/images/quick-add-light.webp" width="876" alt="Animation: “Order the banner #design @sam !high due mon” is typed and becomes an Item with that label, person, priority and date. Another Item is ticked and moves to Done. In the Board view, the new Item is dragged to Doing.">
</picture>

*Type an Item with its label, person, priority and date in one line. Tick one and it moves to Done; drag one and its Status follows.*

- **Workspace:** Project groups, Projects, Lists, Items, Subitems, labels, assignees, watchers, relations, recurrence, covers and attachments. List, Board and Calendar views with filters, sorting and saved views; an Item window with a rich-text description, Comments and activity.
- **Status follows List:** an Item's List sets its Status, per Project ([guide](docs/guide/statuses-and-lists.md)).
- **Scripts:** a versioned JSON API with read-only or read and write tokens ([guide](docs/guide/api.md)).
- **Works offline:** the open workspace is kept on each device, edits are saved there before they are sent, and other devices' changes arrive live.
- **Together:** accounts, guest workspaces, Project roles, invite links, public Projects, an Inbox and email notifications.
- **Your data:** import Markdown task lists, a Todoi JSON file, a Trello board or a CSV; export PDF, Markdown, JSON or CSV, or everything as a `.zip` that restores.
- **Operator console** at `/admin`: errors, the job queue and accounts.

Every account has the same limits (guest workspaces smaller ones), so that one server can be shared safely. They are in `apps/web/src/shared/accountLimits.ts`, `uploads.ts` and `inviteLimits.ts`; the database enforces the counts too (`todoi_account_limit` in `apps/web/drizzle/`), so change both together.

## Try it

With [Docker](https://docs.docker.com/get-started/get-docker/), and nothing to set up:

```sh
git clone https://github.com/todoi-org/todoi.git && cd todoi
docker compose -f compose.demo.yaml up --build
```

Open [localhost:3000](http://localhost:3000) and log in as `info@todoi.org` with the password `todoi-dev-password`, or look around as a guest. A sample workspace is waiting:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/item-dark.webp">
  <img src="docs/images/item-light.webp" width="876" alt="Animation: the Item “Collect photos from the two dealers” is opened from the Board. It gets another photo as its cover, a Subitem and a Comment that mentions Sam, and its card on the Board shows the new cover and Subitem count.">
</picture>

*Open “Collect photos from the two dealers” in the Board view: change its cover, add a Subitem, mention Sam in a Comment.*

- **Port 3000 taken?** Put `TODOI_PORT=3400` in front of the `docker compose` command and open that port instead.
- **Emails** aren't sent. Each one is saved as a file: `docker compose -f compose.demo.yaml cp app:/data/emails ./emails` copies them out.
- **Stop** with Ctrl+C; your changes are kept. `docker compose -f compose.demo.yaml down -v` deletes the demo and everything in it.

The demo is for your own machine only, because the sample password is public. To host Todoi, see [Production](#production).

## Quick start

To work on the code. You need Node 22.22.2+ (22.x), 24.15+ (24.x) or 26+, npm, and a running PostgreSQL 17 or 18 (developed on 18). `.nvmrc` and the `Dockerfile` pin the same Node 22 release.

```sh
cp apps/web/.env.example apps/web/.env   # adjust DATABASE_URL for your machine
createdb todoi                           # once; match DATABASE_URL
npm ci
npm run dev
```

No PostgreSQL yet? With Docker, instead of `createdb`:

```sh
docker run -d --name todoi-db -p 5432:5432 -e POSTGRES_PASSWORD=todoi -e POSTGRES_DB=todoi postgres:18
# and in apps/web/.env: DATABASE_URL=postgres://postgres:todoi@localhost:5432/todoi
```

Open [localhost:5173](http://localhost:5173). In development the migrations run by themselves and a sample workspace is created: log in as `info@todoi.org` with the password `todoi-dev-password`, or look around as a guest.

## Production

One Node process serves the API and the built app, behind a proxy that terminates TLS. A production server refuses to start with the development secrets, a non-HTTPS public address or the sample accounts.

With Docker Compose, [compose.yaml](compose.yaml) runs Todoi and a PostgreSQL of its own. It reads its settings from a `.env` file beside it (not the one in `apps/web`, which is for development):

```sh
cat > .env <<EOF
APP_URL=https://tasks.example.com
BETTER_AUTH_SECRET=$(openssl rand -base64 32)
POSTGRES_PASSWORD=$(openssl rand -hex 24)
ADMIN_EMAILS=you@example.com
SIGN_UP=invite
TRUST_PROXY_HOPS=1
EOF
docker compose up -d --build
```

Todoi answers on port 3000 of that machine only (`TODOI_PORT` changes the port); point your proxy at it. `TRUST_PROXY_HOPS=1` is for that proxy (see below). To try it on your own machine first, use `APP_URL=http://localhost:3000` and leave `TRUST_PROXY_HOPS` out. Any other setting you add to that file reaches the app too.

`SIGN_UP=invite` keeps strangers out: only the addresses in `ADMIN_EMAILS` and people you invite can create an account, and visitors get no guest workspace. Create your own account first, with the address in `ADMIN_EMAILS`. Leave the setting out for a server that anyone may join.

With a PostgreSQL you already run, the image alone:

```sh
docker build -f apps/web/Dockerfile -t todoi .
docker run -d --name todoi -p 3000:3000 -v todoi-data:/data \
  -e DATABASE_URL=postgres://user:password@db-host:5432/todoi \
  -e APP_URL=https://tasks.example.com \
  -e BETTER_AUTH_SECRET="$(openssl rand -base64 32)" \
  -e MIGRATE_ON_START=true \
  -e ADMIN_EMAILS=you@example.com \
  -e SIGN_UP=invite \
  -e TRUST_PROXY_HOPS=1 \
  todoi
```

Keep the secret somewhere safe and pass the same one on every start: a new one logs everybody out. `TRUST_PROXY_HOPS=1` is for one proxy in front that appends to `X-Forwarded-For`: without it all visitors count as the proxy and share one rate limit (30 new guest workspaces an hour for the whole server). Leave it out when nothing sits in front.

Without Docker:

```sh
npm ci
npm run build
npm start                  # NODE_ENV=production; reads apps/web/.env if present
```

Set in the environment or in `.env`: beside `compose.yaml` with Docker Compose, in `apps/web` without (all settings, with their defaults, are in [.env.example](apps/web/.env.example) and `apps/web/src/server/config.ts`):

| Setting | What it does |
| --- | --- |
| `DATABASE_URL` | Required. The PostgreSQL database. |
| `APP_URL` | Required. The public HTTPS address, used for cookies and links. It may have a path: see [Under a path](#under-a-path). |
| `BETTER_AUTH_SECRET` | Required. 32+ random characters. |
| `MIGRATE_ON_START` | `true` applies database migrations when the server starts. |
| `ADMIN_EMAILS` | Who may open `/admin`, once their address is confirmed. |
| `SIGN_UP` | `open` (default: anyone may register, and visitors get a guest workspace), `invite` (invited addresses, `SIGN_UP_EMAILS` and `ADMIN_EMAILS` only, no guests) or `closed` (no new accounts, but visitors still get a guest workspace). |
| `SMTP_HOST`, `RESEND_API_KEY` or `SMTP2GO_API_KEY`, with `EMAIL_FROM` | Send email through your own mail server, [Resend](https://resend.com) or [SMTP2GO](https://www.smtp2go.com): see [Sending email](#sending-email). Without any of them, each email is written to `EMAIL_DIR` (`/data/emails` in the image) instead, links included. |
| `UPLOAD_DIR` | Attachments on disk (`/data/uploads` in the image), or use Cloudflare R2: see [Storing attachments and uploads](#storing-attachments-and-uploads). |

Without email, open the confirmation message of your own account in `EMAIL_DIR` and follow its link: that unlocks `/admin`. With Compose, `docker compose cp app:/data/emails ./emails` copies the messages out.

**Backups:** with Compose, one command writes the database and the uploads to one dated file, while Todoi keeps running:

```sh
./scripts/backup.sh                   # writes backups/todoi-backup-<date>-<time>.tar
./scripts/backup.sh restore <file>    # on an empty server; --replace overwrites what is there
```

- **Keep** the file on another machine, with a copy of your `.env`, which isn't in it. Treat both as secrets.
- **Not in it:** attachments on Cloudflare R2, and emails in `EMAIL_DIR`.
- **Restore** with the same version of Todoi or a newer one. The file is checked first, and the old data goes only once the new data is in place. Todoi is down meanwhile. Both commands need free disk space for a second copy.

Without Compose, back up the database and the uploads together, the hidden `.todoi-store` file in the uploads folder included: it says which database the files belong to, and production refuses to start without it.

**Upgrading:** back up, pull, build and restart (`docker compose up -d --build`). Migrations in `apps/web/drizzle/` run on start with `MIGRATE_ON_START=true`, which Compose sets.

`/api/health` answers for health checks and gives the version and the build.

### Under a path

Todoi can share a site with something else, such as `https://example.com/todoi`. Put the whole address in `APP_URL`:

```sh
APP_URL=https://example.com/todoi
```

- **Build with the same `APP_URL`.** The pages carry the path, so the server refuses to start with a build for another one. Compose passes it along. On its own, the image takes it as a build argument: `docker build --build-arg APP_URL=https://example.com/todoi -f apps/web/Dockerfile -t todoi .` Without Docker, `npm run build` reads it from the environment or `apps/web/.env`.
- **Let the proxy pass the path on as it is**, for `/todoi` and everything below it. Todoi takes it off itself.
- **Run one Todoi per host name.** Two under different paths would share the copy that browsers keep for offline use.
- **Mind what else is on the site.** Pages on one host name can read each other's browser storage. For work that needs keeping apart, a subdomain is safer.

### Sending email

Todoi emails links to confirm an address, reset a password and accept an invite, and notifications. It sends them through any mail server (SMTP):

```sh
SMTP_HOST=smtp.example.com
SMTP_USER=todoi@example.com
SMTP_PASSWORD='your password'
EMAIL_FROM=Todoi <todoi@example.com>
```

| Setting | What it does |
| --- | --- |
| `SMTP_HOST` | The mail server's name, without a port. |
| `SMTP_PORT` | Default `587`. |
| `SMTP_TLS` | `starttls` (default) sends nothing if the server doesn't offer encryption. `tls` encrypts from the start, and is the default on port 465. `none` doesn't encrypt: only for a mail server on the same machine or network. |
| `SMTP_USER`, `SMTP_PASSWORD` | Leave both out for a server that needs no log-in. |
| `EMAIL_FROM` | Required. The sender, an address the mail server lets you send for. |
| `EMAIL_REPLY_TO` | Where replies go, if not to the sender. |

[Resend](https://resend.com) and [SMTP2GO](https://www.smtp2go.com) work with an API key instead. Set `EMAIL_FROM` too, to an address on a domain you verified there:

| Service | Settings |
| --- | --- |
| Resend | `RESEND_API_KEY` |
| SMTP2GO | `SMTP2GO_API_KEY`, with a key that may send emails. `SMTP2GO_REGION` can be `us`, `eu`, `eu2` (servers in the EEA only) or `au`; without it, SMTP2GO uses the nearest. |

**To switch services**, set up more than one and name the one to use: `EMAIL_SEND=resend`, `smtp2go` or `smtp`. Then restart the server (`docker compose up -d`). Without `EMAIL_SEND`, Todoi uses the first one that is set up, in that order.

The server's first log lines say where emails go. To test it, ask for a login link; if an email can't be sent, the reason is in the log. In a checkout, `npm run email:test -- you@example.com` sends one test email with the settings in `apps/web/.env`; put `EMAIL_SEND=smtp2go` in front to try a service before you switch to it. For a mail server with a certificate of your own, set `NODE_EXTRA_CA_CERTS` to the certificate's file.

### Storing attachments and uploads

By default, files are kept on disk in `UPLOAD_DIR` (`/data/uploads` in the image), with nothing to set up. A new install can use Cloudflare R2 instead: set `STORAGE_DRIVER=r2` and the R2 settings in [.env.example](apps/web/.env.example), including the two for the spending guard.

#### Moving uploads to R2

Changing `STORAGE_DRIVER` moves no files, and the server refuses to start on a store that isn't the one on record. To move an existing install, back up and add the R2 settings, but leave `STORAGE_DRIVER` alone. Then use the storage command: `npm run storage -- <command>` in a checkout, `node dist-server/storage.js <command>` in the container.

1. `migrate --from local --to r2` reports what would be copied; with `--apply` it copies and verifies. Run it again to pick up new files.
2. `freeze` pauses uploads and deletions.
3. `migrate --from local --to r2 --apply` once more, then `cutover --from local --to r2 --apply --recovery-point <your backup>`.
4. Set `STORAGE_DRIVER=r2`, restart, open an old file, then `unfreeze`. Keep the old files, read-only, until you are sure.

`status` shows the store on record and R2 usage; `check` reads Cloudflare's own count. If the server won't start because the `.todoi-store` file or its record is missing, check the store, then accept it as it is with `register --accept`.

## Development

The web app and its server are in [apps/web](apps/web): `src/client`, `src/server` and the code they share in `src/shared`. The commands below run from the root of the repository.

```sh
npm run dev                # the app on :5173, its API on :3000
npm run check              # typecheck, lint, unit tests
npm run test:integration   # against PostgreSQL, each file in a throwaway database (the role needs CREATEDB)
npm run test:e2e           # Playwright, in the browser (first: npx playwright install chromium)
npm run storybook          # the components
npm run test:storybook     # their stories as tests, in the same browser
```

How it works:

- [DESIGN.md](apps/web/DESIGN.md): the rules for copy, looks and behavior, and [how CSS classes are named](docs/design/css-class-names.md).
- [docs/sync.md](docs/sync.md): how edits, offline use and other devices' changes work, with the decisions in [docs/adr](docs/adr) and the words in [GLOSSARY.md](GLOSSARY.md).
- [docs/links.md](docs/links.md): the address of a Project and an Item, and what protects it.
- [docs/welcome-tour.md](docs/welcome-tour.md): the tour in which Todoi shows itself.

## Contributing

Issues and pull requests are welcome: [CONTRIBUTING.md](CONTRIBUTING.md) says how to set up, what to test and what to expect. Found a security problem? Please report it privately: see [SECURITY.md](SECURITY.md).

## About the project

Todoi ([todoi.org](https://todoi.org)) is an open-source project. Todoi is not affiliated with Todoist. The source code is at [github.com/todoi-org/todoi](https://github.com/todoi-org/todoi). The user guide is in [docs/guide](docs/guide/README.md).

## Licence

Apache-2.0; the full text is in [LICENSE](LICENSE) and the copyright notice in [NOTICE](NOTICE). Changes are listed in [CHANGELOG.md](CHANGELOG.md).

Third-party material keeps its own licence: the Inter, Geist Mono and Liberation fonts (SIL Open Font License 1.1), Lucide icons (ISC License; the icons Lucide took from Feather are under the MIT License), the ThumbHash port in `apps/web/src/shared/thumbhash.ts` and the Embridge test files in `apps/web/tests/fixtures/embridge` (MIT License), and the sample photos ([Unsplash License](apps/web/src/server/seed-assets/SOURCES.md)). The full texts are in [LICENSES](LICENSES), ThumbHash's in its file. npm dependencies come under their own licences.

The Todoi name and logo, including the "T" mark used as the favicon and app icon, are not covered by the Apache licence. Please don't use them for your own product, fork or domain without permission.
