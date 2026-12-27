# Project file format

The Todoi project file is a UTF-8 JSON document for exchanging task data or keeping a Project in Git. For app instructions, see [Import and export](import-and-export.md).

- [Current version 1 schema](../../apps/web/public/schema/project-v1.json) · [Pinned 1.1 schema](../../apps/web/public/schema/project-v1.1.json) · [Pinned 1.0 schema](../../apps/web/public/schema/project-v1.0.json)
- Examples and test fixtures: [1.0](../../apps/web/public/schema/project-v1.0-fixtures.zip) · [what 1.1 adds](../../apps/web/public/schema/project-v1.1-fixtures.zip)

Every Todoi server serves the schemas too, at `/schema/project-v1.json`, `/schema/project-v1.1.json` and `/schema/project-v1.0.json`.

## A minimal file

```json
{
  "$schema": "https://todoi.org/schema/project-v1.json",
  "format": "todoi.project",
  "version": 1,
  "minor": 0,
  "scope": "project",
  "title": "Website relaunch",
  "lists": [
    {
      "name": "To-do",
      "items": [
        {
          "title": "Ship the hero section",
          "done": false,
          "due": "2027-03-01",
          "dueTime": "14:30"
        }
      ]
    }
  ]
}
```

`format`, `version` and `lists` are required. A List requires `name`; an Item or Subitem requires `title`; a Comment requires `text`; an attachment requires `url`. Other properties may be absent or `null`. A Subitem has the same properties as an Item except `subitems`: the format has only two task levels. Descriptions and Comment text are Markdown strings.

`scope: "project"` means a whole snapshot, including hidden Lists and done Items. Missing or `null` scope also means a whole Project. `scope: "selection"` means a view or one Item: absent Lists and Items say nothing about the rest of the Project. JSON and YAML conversions keep scope; Embridge Markdown does not encode it.

`uuid` identifies a Project across copies, when supplied. List IDs identify Lists; Item and Subitem IDs share one separate namespace. Keep IDs stable when editing or moving tasks. IDs are at most 64 characters, without whitespace or commas. Missing IDs are allowed; Todoi assigns them when it needs them. On Import, a repeated ID is reported and the later entry is treated as new. `key` is the displayed Item key, not an identifier for matching; changing it doesn't change Todoi's key.

## Reading the file

- Readers do not depend on whitespace, property order, or fetching `$schema`. Todoi accepts a leading UTF-8 BOM. It refuses invalid UTF-8, invalid JSON, duplicate property names (including escaped equivalents), unresolved Git conflict markers, excessive nesting (more than 32 levels), and text containing NUL, an unpaired surrogate or a Unicode noncharacter.
- A property not defined for its object is an error in a supported version, except names inside `fields`. `fields` maps names to strings; `__proto__`, `constructor` and `prototype` are not allowed. Values of the wrong type or outside the documented limits are refused. Titles and List names are trimmed and must not be blank.
- `start` and `due` are real dates (`YYYY-MM-DD`). If start is after due, Todoi keeps only due and warns. `dueTime` is a local wall-clock time (`HH:MM`, `00:00`–`23:59`); without `due` it is ignored with a warning.
- `done` controls the checkbox. If it disagrees with a recognized `status`, Todoi follows `done` and warns. An unfamiliar Status or priority is kept as `fields.status` or `fields.prio`, with a warning. A different value already present at that key must be resolved before Todoi can read the file. See the schema for standard Status and priority words.
- `comments` is a flat thread: `depth: 1` (or absent) starts a Comment, and higher depths reply to the nearest shallower Comment above. Todoi warns and lowers a depth that skips a level; the resulting depth cannot exceed 20. `at` normally uses UTC to the minute (`2027-03-01T14:30:00Z`) or a date alone; Todoi also reads `2027-03-01 14:30` and preserves other text within the allowed limits.
- Attachments are links, not embedded bytes. Use HTTP(S) or a path relative to the project file. Other destinations are kept as text, never opened. Import keeps links for re-export rather than copying the files. A separate account archive can include the files themselves.

The schema checks the shapes and many limits; successful schema validation is not a guarantee that Import accepts the file. The application also checks text, dates, reply structure and identity. The project-file size limit is 5 MiB (5,242,880 UTF-8 bytes). Import takes at most 50 lists, 5,000 items per List, 500 subitems per Item, 5,000 distinct Labels per Project and, per Item or Subitem, 200 comments, 50 assignees, 100 attachments and 100 custom fields. The fixture corpus includes examples where schema and app validation differ.

## Who made an Item

An Item or Subitem can say who made it: a person, an AI, an agent, or a person with either. It is a credit, separate from `assignees`, and can be left out.

Two names in `fields` say it in words:

- `author`: `Robin`, `Robin with Claude Opus 5.6`, or `agent Scout using Claude Opus 5.6 for @robin` for an agent that worked alone.
- `author-agent`: the agent who helped the person in `author`, such as `Scout`, or `Scout for @martin` when Martin answers for Scout.

Embridge Markdown uses the same two:

```markdown
- [ ] Investigate the billing issue
author: Robin with Claude Opus 5.6, author-agent: Scout for @martin
```

JSON adds the details in `creator`. Write it beside the fields, not instead of them:

```json
{
  "title": "Investigate the billing issue",
  "done": false,
  "fields": {
    "author": "Robin with Claude Opus 5.6",
    "author-agent": "Scout for @martin"
  },
  "creator": {
    "person": "Robin",
    "agent": {
      "name": "Scout",
      "for": "@martin"
    },
    "ai": {
      "provider": "Claude",
      "model": "Opus",
      "version": "5.6"
    }
  }
}
```

| Property | It holds |
| --- | --- |
| `person` | The person, by name or handle. Leave it out when an agent worked alone |
| `agent` | The agent's `name`, without the word `agent`, and in `for` the person who answers for it, as `@name`. The name alone, as a string, is read too |
| `ai` | The AI's `provider`, `model` and `version`, as far as they are known. `version` is text, so `"5.10"` stays different from `"5.1"` |

Each of the three is optional. A name takes at most 80 characters, and so do `provider`, `model` and `version` together.

Todoi reads three forms, also mixed in one file:

| Form | The Item has | Todoi writes |
| --- | --- | --- |
| A | `author` in `fields`, alone or with `author-agent` | The same words, and `creator` when they name an agent beside a person. It has no `ai`: Todoi doesn't take a name apart to guess a model or version |
| B | Form A, with `author-provider`, `author-model` and `author-version` in `fields` | Form C |
| C | `creator`, with the fields as above or without them | Form C, with the fields |

- **When the words and the details disagree**, such as Opus 5.6 in `author` and `"version": "5.5"` in `creator`, Import shows both and asks which to keep before it creates the Project.
- **When an agent answers to another agent**, the words carry the whole chain in order: `"author-agent": "Scout for agent Hermes for @martin"`. Todoi writes no `creator` for that Item, because `for` names one person.
- **Names that could be misread:** a person called Claude is `@Claude`. An agent on its own with "for" in its name goes in `author-agent`, beside the word alone: `"author": "agent"`, `"author-agent": "Claude for Chrome"`.
- **Form B's three fields** count only beside an `author` or a `creator`, and only when they name a provider or a model. `author-version` on its own is an ordinary field.
- **On Import**, a name that is exactly your name or nickname is linked to your account. Any other name is kept as written.
- The file doesn't hold account IDs or who corrected a creator.

## Writing a stable file

Todoi writes two spaces per level and LF with one final newline. It writes literal Unicode characters, with JSON escapes for quotation marks, backslashes and control characters. Empty optional values are omitted; `false` is a value. There is no export timestamp, app version or count.

| Object | Property order in Todoi output |
| --- | --- |
| Project | `$schema`, `format`, `version`, `minor`, `scope`, `title`, `uuid`, `lists` |
| List | `id`, `name`, `items` |
| Item or Subitem | `id`, `key`, `title`, `done`, `status`, `priority`, `start`, `due`, `dueTime`, `labels`, `assignees`, `description`, `comments`, `attachments`, `fields`, `creator`, `subitems` (Items only) |
| Creator | `person`, `agent` (`name`, `for`), `ai` (`provider`, `model`, `version`) |
| Comment | `author`, `at`, `text`, `depth` |
| Attachment | `id`, `name`, `url`, `image`, `cover`, `caption`, `type`, `description`, `tooltip`, `fields` |

Keep the order of Lists, Items, Subitems and Comment threads. Deduplicate Labels by case-insensitive NFC comparison and assignees by exact spelling after trimming and removing a leading `@`. Keep the chosen spelling, and sort these two arrays by unsigned UTF-16 code units, not locale. For `fields`, put array-index keys (`0` to `4294967294`, no leading zeros except `0`) in numeric order first, then other names in unsigned UTF-16 order. Other writers can use a different property order or valid JSON whitespace.

## Compatibility and changelog

`version` is the major version; `minor` is a non-negative integer, defaulting to `0`. A version 1 minor release may add an optional property, optional object or Status/priority word without changing the meaning of older data. Removing, renaming, making a property required, changing its type or changing its meaning requires a new major version.

Todoi refuses an unknown major. Import can preview known values in a newer minor and reports what it leaves out before creating a copy. Todoi writes the lowest minor that has everything in the file: `1` when an Item has `creator`, otherwise `0`. It keeps reading files released writers produced. Other tools should skip what they do not know; if they write the file back, they should preserve what they skipped. A tool that writes `creator` should write `"minor": 1` too: a reader that knows only 1.0 then skips `creator`, but refuses it in a file that says 1.0.

For a tool that reads only 1.0, open the [command palette](search-and-command-palette.md#the-command-palette) and choose **Export Project as JSON 1.0, for older tools**. It writes the AI's details as `author-provider`, `author-model` and `author-version` in `fields` (form B), and Todoi reads them back as the same credit. A version without a provider or a model comes back as an ordinary field.

**1.1** — An Item's or Subitem's `creator`: the person, the agent with who answers for it, and the AI's provider, model and version. `author` and `author-agent` in `fields` say the same in words, so a reader that skips `creator` still has the credit.

**1.0** — Initial JSON project file: whole-project and selection scope; Lists, Items and Subitems; dates and due times; threaded Comments; attachments with a cover, caption, type, description, tooltip and their own fields; assignees, Labels and custom fields.
