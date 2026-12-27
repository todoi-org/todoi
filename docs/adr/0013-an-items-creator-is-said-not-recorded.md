# An Item's creator is said, beside what todoi recorded

Decided 2026-12-22; extended 2026-12-27 with a separate agent beside a person and the AI's details ([The credit in a file](#the-credit-in-a-file)). Most Items are made by a person, an AI agent, or a person with an agent, and many arrive through the API or an imported file. todoi records the account that added them, which can be the wrong answer: an agent or a script works with somebody's token, and a file holds other people's Items. So people can now correct who created an Item, from the "added this Item" row in its Activity, and the file can say it in an `author` field.

## The rules

- **What is said and what was recorded are kept apart.** `items.creator` holds what a person or the file says: a person (an account, else a name), an agent, or both. `items.created_by` and the "added …" Log entry hold what todoi recorded, and nothing here changes them: Undo of adding an Item relies on the account, and the Log is a history.
- **The Item's row shows what is said, else what was recorded.** A correction reads "· edited", and its tooltip names who made it, when, and what todoi recorded. Picking the recorded person and agent again removes the correction.
- **`author` in the file is the same statement.** It is one of the Item's custom fields (`sync_extra.fields.author`), so every format carries it. A second field, `author-agent`, names an agent who helped that person, and JSON and YAML can add the details in `creator` (below). A correction in todoi writes these too, so an export carries it, and an import reads it back.
- **`author` is plain text**: `sam` (a member's name or nickname), `agent Hermes` (an agent), `sam with Claude` (both). A name nobody in the Project has stays a name. A name is an agent when it starts with the word `agent`, in any case, or follows `with`. todoi writes the word before an agent on its own, `agent Claude` too, so no reader needs a list of AI products. It still reads a well-known agent's bare name (`Claude Opus 5.6`) as an agent, and leaves such a line as it is; a member's name wins over an agent's.
- **Whoever can edit the Item can correct its creator**, over the app and the API (`creator` in `PATCH /items/:id`). It is a statement among teammates, not proof of authorship.
- Inbox Items have no creator to change: they are their owner's. Comments keep their recorded author.

## The credit in a file

"Robin with Claude Opus 5.6" can mean that Robin used an AI, or that a named agent such as Scout did the work on that AI. A credit therefore has up to four parts, and todoi stores them once:

| Part | Embridge, and `fields` in JSON | `creator` in JSON | `items.creator` |
| --- | --- | --- | --- |
| The person | `author: Robin` | `person: "Robin"` | `userId`, else `name` |
| The AI's label | `author: Robin with Claude Opus 5.6` | (made from `ai`) | `model`, or `agent` when no agent is named |
| The AI's parts | (no place) | `ai: { provider, model, version }` | `ai` |
| The agent | `author-agent: Scout` | `agent.name` | `agent` |
| Who answers for it | `author-agent: Scout for @martin` | `agent.for: "@martin"` | `for` |

An agent that worked alone stays in `author`: `agent Scout using Claude Opus 5.6 for @robin`. Whoever answers for an agent isn't the Item's co-author, and the agent isn't its assignee.

- **Import takes three forms, also mixed in one Project**: the phrase alone (A), the phrase with `author-provider`, `author-model` and `author-version` beside it in `fields` (B), and `creator` (C). They become the same stored credit. Form B's fields count only beside an `author` or a `creator`, and only when they name a provider or a model; otherwise they are someone's own fields. A version alone never counts: a correction of the author line would give it another meaning.
- **todoi writes one form per format.** Embridge gets the phrase, with `author-agent` for an agent that is known to be one, apart from the AI. "Robin with Scout" on its own stays as written: Scout could be either. JSON gets the same two fields, and `creator` as soon as todoi knows the AI's parts or an agent beside a person. A phrase alone stays a phrase.
- **Nothing is guessed.** A label is never taken apart, so an import of Markdown has the label and no parts.
- **A name that would read as something else is written so that it can't.** A person called Claude is `@Claude`, and one called Agent Smith is `@Agent Smith`. An agent on its own with a "for" in its name stands beside the word alone, `author: agent, author-agent: Claude for Chrome`, since `agent Claude for Chrome` is Claude who answers to Chrome. In `author-agent` a "for" counts only before an `@name` or `agent …`.
- **After "with" stands an AI**, or an agent the details or its product's own name (Cursor, Claude Code) say is one. "Robin with Sonnet" beside details that say Opus is a contradiction, not an agent called Sonnet. A release date, a size or a context window in a model's name is no part of its version.
- **Two statements that contradict each other are shown, never settled by todoi**: "Opus 5.6" in the line and `version: "5.5"` in the details. Import's Review asks for each Item before Create, and the server refuses a document that still says both. Whichever is kept, both places are written again from it. Fields that already contradicted each other in todoi stay as written.
- **An agent who answers to another agent stays in `author-agent`, whole and in order** (`Scout for agent Hermes for @martin`), and such an Item has no `creator` in the file: `agent.for` names one person. todoi and **Export everything** keep the AI's parts of such a credit.
- **Names are matched exactly.** `Robin`, `robin` and `@robin` are the member with that name or nickname. A first name isn't matched to a longer one, as it is for assignees: a wrong author is worse than an unlinked one. Somebody joining or leaving the Project changes no credit that was already read.
- **Correcting the person keeps the rest.** While a correction names the same agent, its AI and whoever answers for it stay. Another agent brings its own facts.
- **The project file says 1.1 when an Item has `creator`, and 1.0 when none has**, so every other file stays readable by tools that know only 1.0. Such a reader says that it leaves `creator` out and still has the words; it refuses `creator` in a file that says 1.0, and todoi writes no such file. **Export Project as JSON 1.0, for older tools** in the command palette writes form B instead, which holds the whole credit.
- **No account ids or corrections in a file.** They stay in todoi, and **Export everything** has them.

The format is specified in the [project file guide](../guide/project-file.md#who-made-an-item), and the examples are in `apps/web/tests/fixtures/credits/`. `apps/web/src/shared/projectDoc/credit.ts` is the one place that reads and writes the mapping.

## Options considered

- **Overwrite `created_by`.** One field, but Undo would delete or keep the wrong Items, and the record of what happened would be gone.
- **Edit the "added" Log entry.** The Log would no longer be a history, and Items without an entry (imported ones) would have nothing to edit.
- **A typed `creator` key in the project file, alone.** Cleaner for machines, but Embridge has no place for it, and a reader of 1.0 would lose the credit. So it stands beside the readable fields, never instead of them. The price is that a file can contradict itself.
- **The AI's parts taken out of the label** ("Claude Opus 5.6" as Claude, Opus and 5.6). It would fill in every Item, but it is a guess: "GPT-6 Luna" splits in more than one way.
- **The agent in the same line**, `… (agent Scout)`. It can't get out of step, but every reader has to learn the brackets.
- **An agent as an account.** A possible later direction (an agent's model, role and owner). The person and the agent are already separate values here, so an agent's name can become a reference to one.
