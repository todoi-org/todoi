# Import and export

## What you can export

| Export | Where | You get |
| --- | --- | --- |
| A view of a Project | **Share** › **Export view…** | PDF, Markdown, JSON or CSV |
| A whole Project | **Share** › **Export Project…** | Markdown, JSON or CSV |
| One Item | Open the Item, then **⋯** › **Export…** | PDF, Markdown, JSON or CSV |
| Everything | Settings › Storage & sync | One `.zip` file |
| Your calendar | Settings › Storage & sync › **Export calendar** | One `.ics` file |

## Export a view

1. Open the Project and set the view, filters and sort you want. The export follows what you see.
2. Click **Share**, then choose **Export view…** from the menu.
3. Pick a format.

| Format | Good for | It holds |
| --- | --- | --- |
| PDF | Printing and sharing | The view as shown. Choose **Save as PDF** in the print dialog that opens |
| Markdown | Importing back into Todoi | Lists, Items and their Subitems, with Comments and links to attached files |
| JSON | Other tools, importing back | Item details by ID, including Comments and attachment links |
| CSV | Spreadsheets | One row per Item, without Subitems |

Hidden Lists are left out. From the Calendar view, only Items with a due date are exported.

The export of one Item also holds its Subitems, and in Markdown and JSON its Comments.

## Export a whole Project

1. Open the Project.
2. Click **Share**, then choose **Export Project…** from the menu.
3. Pick Markdown, JSON or CSV.

The file holds every List, hidden ones too, and every Item, done ones too, whatever the view shows. Attached files are links back to Todoi, so opening one needs access to the Project. For a copy with the files themselves, export everything.

## Export everything

1. Open Settings › Storage & sync.
2. Beside **Export everything**, click **Export .zip**.

The file holds every Project you're a member of, your Inbox, Comments and attached files, with archived and deleted content included. API tokens and sign-in methods are not part of it.

The calendar file holds the dated Items of your Projects and Inbox as they are today. For a calendar that stays up to date, [subscribe to it](views-and-filters.md#subscribe-in-a-calendar-app) instead.

To bring an export back, click **Restore…** beside **Restore from an export** in the same place. Its Projects arrive as new copies, and the Projects you have stay as they are. You need to be logged in, and the export's files must fit in your [attachment space](attachments-and-covers.md#limits).

## Import a file

An import always creates a new Project, and nothing is saved until you confirm.

1. Click **Share** › **Import…** in a Project, or **Import…** in Settings › Storage & sync.
2. Choose the format: Markdown, Todoi file, Trello or CSV.
3. Choose the file, or paste its contents and click **Review import**.
4. Check the counts and warnings, and set the Project's name and Project group. The picker offers your own Project groups.
5. Click **Create Project**.

| Format | What comes in |
| --- | --- |
| Markdown (`.md` or `.txt`) | Headings as Lists, task lines as Items, indented lines as Subitems, with descriptions, status, priority, labels, dates, times and Comments |
| Todoi file (`.json`) | Everything the [project file format](project-file.md) carries: IDs, dates and times, Status, priority, Labels, assignees, who made each Item, Comments, attachment links and custom fields |
| Trello (a board's `.json` export) | Lists, cards as Items with their descriptions, labels and due dates, checklist items as Subitems |
| CSV (`.csv`) | One Item per row, from the [columns below](#csv-columns) |

### Good to know

- You are the new Project's only member, so an Item is assigned only to you, where the file names you. Invite the others, then assign their Items.
- Attached files aren't imported. Links to files in a Markdown or Todoi file are listed with their Items' attachments. Other fields and the names of other assignees are kept with their Items and written back when you export, but Todoi doesn't show them yet.
- From Trello, archived lists and cards are left out, and so are card comments.
- In a Markdown file, Items above the first heading go into a List named List.
- In a Markdown file, an Item line starts with `-` or `1.`. Lines that start with `*` or `+` are left out with a warning; click **Import these lines as Items** under the warnings to keep them as Items.
- A List named like a stage, such as Backlog, In progress, In review, Completed or Won't do, takes that status (Backlog, Doing, Review, Done, Canceled). In a Markdown or Todoi file, the checkbox decides whether an Item is done, in a Done List too; a canceled Item has its box ticked and `status: canceled`.
- Changed your mind? Delete the new Project. It waits in the [Trash](undo-archive-trash.md) for 90 days.

### Who made an Item

A Markdown or Todoi file can name a person, the AI they used, an agent that helped, and who answers for that agent:

```markdown
- [ ] Investigate the billing issue
author: Robin with Claude Opus 5.6, author-agent: Scout for @martin
```

The import links a name to your account when it is exactly your name or nickname, and keeps any other as written. If a Todoi file says two different things about who made an Item, the review shows both, and you choose one before you create the Project. [Who made an Item](project-file.md#who-made-an-item) has every form.

A view or a Project exported as Markdown or JSON says it too, and so does one Item as JSON.

## What Markdown can't carry

Markdown, in the Embridge format, carries nearly everything a Project holds. The Todoi file (JSON) carries more. Four things change on the way through Markdown:

- Replies in a row with no author and no date, at the same depth, come back as one Comment with their lines joined.
- A custom field whose name isn't lower-case letters, digits and hyphens starting with a letter, such as `2`, `Sprint` or `story points`, isn't written to the file.
- The provider, model and version of the AI that helped make an Item, as separate details, aren't written. The words, such as "Robin with Claude Opus 5.6", are.
- A straight double quote (`"`) in a description of several lines can come back as a curly one (`“`).

To keep these exactly, export as JSON. One exception: when an agent answers to another agent, JSON leaves out the AI's separate details too. [JSON 1.0](project-file.md#compatibility-and-changelog) and **Export everything** keep them.

## CSV columns

The first row names the columns. Only a title column is required, and columns Todoi doesn't know are ignored.

| Column | It holds |
| --- | --- |
| Title (or Name, Item, Card, Summary) | The Item's title |
| List (or Column, Status, Stage) | The List it goes to. Without one, Items go to a List named Imported |
| Status, beside a List column | The Item's Status, as Todoi's own CSV has it. Done marks it done |
| Start (or Start date) | A date, written as the due date. One after the due date is left out |
| Due (or Due date, Deadline) | A date as year-month-day, such as `2027-03-01` |
| Labels (or Label, Tags) | Labels, split by commas or semicolons |
| Assignee (or Assigned, Owner, Member) | Kept when it names you. Of several, split by semicolons, the first |
| Priority | Urgent, High, Medium or Low |
| Description (or Notes, Body) | The Item's description |
| Done (or Completed, Complete) | `yes`, `true`, `done`, `1` or `x` for a done Item |
| Id and Parent, together | A row whose Parent is another row's Id becomes that Item's Subitem, as in the CSV of Todoi 0.1.0 |

Other date formats can be misread or left out.
