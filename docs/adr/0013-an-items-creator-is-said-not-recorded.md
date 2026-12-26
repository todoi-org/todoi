# An Item's creator is said, beside what todoi recorded

Decided 2026-12-22. Most Items are made by a person, an AI agent, or a person with an agent, and many arrive through the API or an imported file. todoi records the account that added them, which can be the wrong answer: an agent or a script works with somebody's token, and a file holds other people's Items. So people can now correct who created an Item, from the "added this Item" row in its Activity, and the file can say it in an `author` field.

## The rules

- **What is said and what was recorded are kept apart.** `items.creator` holds what a person or the file says: a person (an account, else a name), an agent, or both. `items.created_by` and the "added …" Log entry hold what todoi recorded, and nothing here changes them: Undo of adding an Item relies on the account, and the Log is a history.
- **The Item's row shows what is said, else what was recorded.** A correction reads "· edited", and its tooltip names who made it, when, and what todoi recorded. Picking the recorded person and agent again removes the correction.
- **`author` in the file is the same statement.** It is one of the Item's custom fields (`sync_extra.fields.author`), so Embridge, JSON and YAML carry it without a new version of any format. A correction in todoi writes it, so an export carries it, and an import reads it back.
- **`author` is plain text**: `sam` (a member's name or nickname), `Claude Opus 5.6` or `Agent Hermes` (an agent), `sam with Claude` (both). A name nobody in the Project has stays a name. Well-known agents need no "Agent" before them; a member's name wins over an agent's.
- **Whoever can edit the Item can correct its creator**, over the app and the API (`creator` in `PATCH /items/:id`). It is a statement among teammates, not proof of authorship.
- Inbox Items have no creator to change: they are their owner's. Comments keep their recorded author.

## Options considered

- **Overwrite `created_by`.** One field, but Undo would delete or keep the wrong Items, and the record of what happened would be gone.
- **Edit the "added" Log entry.** The Log would no longer be a history, and Items without an entry (imported ones) would have nothing to edit.
- **A typed `creator` key in the project file.** Cleaner for machines, but it needs a new minor of the schema, which is on hold; `author` can later be read into one.
- **An agent as an account.** A possible later direction (an agent's model, role and owner). The person and the agent are already separate values here, so an agent's name can become a reference to one.
