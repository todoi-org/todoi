# Golden project files

The promise of the todoi project file (https://github.com/todoi-org/todoi/blob/main/docs/guide/project-file.md): todoi reads every file a released todoi
ever wrote. `src/shared/projectDoc/golden.test.ts` keeps it, with one folder per released version (`1.0/`, `1.1/`).

- `valid/`: files todoi must read. `todoi-*.json` are what todoi wrote; the others are what another tool or a person
  may write. The original `todoi-project.json` retains the pre-release ordering of two assignee names; the writer
  now sorts those names by UTF-16 as specified. The inputs have not changed.
- `invalid/`: files todoi must refuse.
- Beside each file, `<name>.expect.json`: whether the published JSON Schema accepts it (`schema`; `null` when it isn't
  JSON at all), and either what reading it gives (`read`, `warnings`, `newer`) or the problems it is refused with
  (`refused`). `Not valid JSON: *` stands for any message starting so: the rest is the JSON parser's own words.
- `SHA256SUMS`: the inputs' checksums.

Never edit a file of a released version, or its checksum: a change that breaks one is a change in the format. Add a
new file instead, and a new folder for each released version. An `.expect.json` may change only in its wording, or
when a later version starts reading what an invalid file holds.

Run `node tools/schema/pack-fixtures.mjs` in the repository to build the newest version's public ZIP
(`public/schema/project-v1.1-fixtures.zip`), or pass `--check` to verify every version's archive against its folder.

1.0 includes what a file says about an attachment: `id`, `cover`, `caption`, `type`, `description`, `tooltip` and
`fields` (Embridge v0.3.0's attachment fields), and titles of up to 5,000 characters (500 before). Both were folded
into 1.0 on 2026-12-07 instead of being released as 1.1, before the format's first public release.

1.1 adds an Item's `creator`: who made it, in detail (`person`, `agent`, `ai`), beside the same credit in `fields`. Its
folder holds only what is new. A file says 1.1 only when an Item has a `creator`, so Todoi still writes 1.0's files as
1.0. `two-credits.json` is a file whose author lines and details disagree: Todoi reads it, says so and asks a person.
