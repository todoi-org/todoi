# Links

A project opens at its short public id (the slug) at the root, and an open item is named by its key:

```text
https://tasks.example.com/epd5vjxy38?v=board&item=MP-102
                  └ project   └ view  └ open item
```

| Part | Form | Notes |
| --- | --- | --- |
| Project | `/<slug>` | 10 characters, see below. Separate from the database id. |
| View | `v=` | `view=` is taken: it names a saved view. |
| Open item | `item=<key>` | The item's id while it has no key (Inbox items). Upper or lower case, an old key prefix, and an old key from before the Item or its Project moved to another group, still open the item ([ADR 0011](adr/0011-project-and-item-links.md)). |

Every link the app writes has this form: address bar, Copy link, the share menu, emails and the calendar feed. The Archive and Search name a Project filter by its slug too (`/archive?project=<slug>`); only page state such as Settings' `row=` keeps ids. Id links (`/p/<id>`, `?item=<id>`) open too, and the address is rewritten to this form. The rules live in `apps/web/src/shared/projectLinks.ts`.

## The slug

- **Form:** 10 characters from 32: lowercase letters and digits without `o`, `0`, `1` and `l` (easy to read aloud and retype), always with at least one digit from 2 to 9.
- **Made by:** the database, when a project is created (`project_slug()`). The client never makes one.
- **Random source:** PostgreSQL's `gen_random_uuid()`, which draws from the operating system's cryptographic generator. Each byte picks one of 32 characters, and 256 divides evenly by 32, so no character is favoured.
- **Entropy:** 10 × 5 bits = 50 bits. Requiring a digit removes 5.6%, which leaves about 1.06 × 10¹⁵ slugs (2^49.9).
- **Unique:** a unique index, and the function retries on a slug already in use.
- **Not encrypted, not derived:** the slug is random, so it reveals neither the database id nor the project's name, and there is nothing to decode.

## Access

The slug is an address, not a secret. What protects a project is its read rule, checked on the server for every request (`apps/web/src/server/access.ts`):

- **A private project stays closed** to someone who has its link.
- **Guessing:** an unknown slug answers 404 and a private project 403, so a correct guess shows only that a project exists. With a million projects, one guess in a billion hits, and one address gets 1,200 requests a minute.
- **Links that are secrets** carry their own token: the private calendar feed uses 256 random bits.

## Rule for new routes

No top-level route of exactly 10 characters that contains a digit from 2 to 9, so a route can never be mistaken for a project. `apps/web/src/shared/rootPaths.test.ts` checks the app's routes and the server's root files.
