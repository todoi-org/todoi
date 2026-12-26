# Project file format

The Todoi project file is a UTF-8 JSON document for exchanging task data or keeping a Project in Git. For app instructions, see [Import and export](import-and-export.md).

- [Current version 1 schema](../../apps/web/public/schema/project-v1.json) · [Pinned 1.0 schema](../../apps/web/public/schema/project-v1.0.json)
- [Download the 1.0 examples and test fixtures](../../apps/web/public/schema/project-v1.0-fixtures.zip)

Every Todoi server serves the schemas too, at `/schema/project-v1.json` and `/schema/project-v1.0.json`.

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

## Writing a stable file

Todoi writes two spaces per level and LF with one final newline. It writes literal Unicode characters, with JSON escapes for quotation marks, backslashes and control characters. Empty optional values are omitted; `false` is a value. There is no export timestamp, app version or count.

| Object | Property order in Todoi output |
| --- | --- |
| Project | `$schema`, `format`, `version`, `minor`, `scope`, `title`, `uuid`, `lists` |
| List | `id`, `name`, `items` |
| Item or Subitem | `id`, `key`, `title`, `done`, `status`, `priority`, `start`, `due`, `dueTime`, `labels`, `assignees`, `description`, `comments`, `attachments`, `fields`, `subitems` (Items only) |
| Comment | `author`, `at`, `text`, `depth` |
| Attachment | `id`, `name`, `url`, `image`, `cover`, `caption`, `type`, `description`, `tooltip`, `fields` |

Keep the order of Lists, Items, Subitems and Comment threads. Deduplicate Labels by case-insensitive NFC comparison and assignees by exact spelling after trimming and removing a leading `@`. Keep the chosen spelling, and sort these two arrays by unsigned UTF-16 code units, not locale. For `fields`, put array-index keys (`0` to `4294967294`, no leading zeros except `0`) in numeric order first, then other names in unsigned UTF-16 order. Other writers can use a different property order or valid JSON whitespace.

## Compatibility and changelog

`version` is the major version; `minor` is a non-negative integer, defaulting to `0`. A version 1 minor release may add an optional property, optional object or Status/priority word without changing the meaning of older data. Removing, renaming, making a property required, changing its type or changing its meaning requires a new major version.

Todoi refuses an unknown major. Import can preview known values in a newer minor and reports what it leaves out before creating a copy. Todoi writes the newest format it supports and keeps reading files released writers produced. Other tools should skip what they do not know; if they write the file back, they should preserve what they skipped.

**1.0** — Initial JSON project file: whole-project and selection scope; Lists, Items and Subitems; dates and due times; threaded Comments; attachments with a cover, caption, type, description, tooltip and their own fields; assignees, Labels and custom fields.
