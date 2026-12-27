# The Item window

Click an Item, or press <kbd>Enter</kbd> on the focused one, to open its window. The left side holds what the Item says: title, description, Subitems and Comments. The side panel on the right holds its properties.

<kbd>Esc</kbd> closes the window, and <kbd>J</kbd> and <kbd>K</kbd> go to the next and previous Item without closing it. The page's address names the open Item, so a copied link opens it again.

## Title and description

- Click the title, or press <kbd>E</kbd>, to rename the Item.
- Click the description, or press <kbd>Shift</kbd> + <kbd>E</kbd>, to write it. The toolbar has bold, italic, strikethrough, code, links, bulleted, numbered and task lists, quotes and headings.
- Click **Save**, or press <kbd>Ctrl</kbd> + <kbd>Enter</kbd>. <kbd>Esc</kbd> leaves the editor and keeps what you typed as an **Unsaved draft**, with **Save** and **Discard**.

The description is stored as Markdown, so it reads the same in an export.

## Subitems

Click **Add a Subitem**, or press <kbd>S</kbd>, to break the Item into steps. Tick them off in the window. The Item's card on the Board counts them, such as **1 of 3**. A Subitem is an Item with its own key and window: see [Subitems](how-todoi-works.md#subitems) for turning one into an Item and back.

## The side panel

| Field | What it sets |
| --- | --- |
| **List** | Where the Item is. Moving it can set its Status too: see [Statuses and Lists](statuses-and-lists.md) |
| **Priority** | Urgent, High, Medium, Low or none |
| **Dates** | A start date, a due date and a time. **Today**, **Tomorrow** and **Next week** are one click, and **Clear** takes the date off |
| **Repeat** | Brings the Item back on a schedule: see [Repeating Items](repeating-items.md) |
| **Labels** | The Project's [labels](labels.md) |
| **Assignees** | One or more members of the Project. Each is told in their [Inbox](inbox-and-notifications.md) |
| **Attachment** and **Cover** | Files, links and the image or color at the top: see [Attachments and covers](attachments-and-covers.md) |
| **Relations** | Links to other Items: see below |
| **Watch** | Tells you in your Inbox when someone comments on the Item |

On the focused Item, without opening it, the same pickers open with <kbd>M</kbd> (List), <kbd>1</kbd> to <kbd>4</kbd> (priority), <kbd>Shift</kbd> + <kbd>D</kbd> (dates), <kbd>L</kbd> (labels) and <kbd>A</kbd> (assignees).

## Comments and activity

Type in **Write a Comment…** at the top of **Activity**, or press <kbd>C</kbd>. <kbd>Enter</kbd> sends, and <kbd>Shift</kbd> + <kbd>Enter</kbd> starts a new line.

- Type `@` to mention a member: pick a name from the list. They are told in their Inbox.
- A Comment shows Markdown, such as `**bold**`, lists and links.
- **Reply** answers a Comment and mentions its author.
- **Add reaction** puts one of 18 emojis under a Comment. Click a reaction to add yours or take it back.
- On your own Comments, **Edit** changes the text, and **Delete** removes it after a second click. An edited Comment says **edited**.

Comments and the Item's changes share one timeline, newest first: who moved it, renamed it, completed it. Comments always show. Older changes wait behind **See all activity**, and **Search activity** finds a word in both.

The last row says who made the Item, such as "Robin with Scout (Claude Opus 5.6), for Martin": a person, an agent or both, with the AI the agent ran on and who answers for it, as far as that is known. **Change** (**Set creator** when nobody is known) corrects the person or the agent. An agent you keep also keeps its AI and who answers for it. The row then says **edited**, and pointing at that shows who changed it and what Todoi recorded.

## Relations

A relation links two Items of the same Project, and shows on both.

| Relation | Use it when |
| --- | --- |
| **Blocked by** | This Item can't start until the other one is done |
| **Blocks** | The other Item waits for this one |
| **Related** | The two belong together |

1. Click **Relations** in the side panel.
2. Pick the kind, then search for the other Item by key or title.

An open Item with an open blocker shows a **Blocked** mark on its row, its card and in the Calendar. The mark goes once every blocker is done, archived or deleted. To see only blocked Items, press <kbd>F</kbd> and tick **Blocked** under **Relations**.

## The ⋯ menu

| Choice | What it does |
| --- | --- |
| **Move to Project…** | Moves the Item to a List in another Project |
| **Duplicate** | Makes a copy right after it. <kbd>Shift</kbd> + <kbd>C</kbd> does too |
| **Copy to Project…** | Makes a copy in a List of another Project |
| **Make Subitem of…** | Puts it under another Item of the same Project |
| **Share** | Copies the Item's link. <kbd>Y</kbd> does too |
| **Export…** | Saves the Item as PDF, Markdown, JSON or CSV: see [Import and export](import-and-export.md) |
| **Cancel Item** | Closes it as Canceled. A canceled Item has **Reopen** here |
| **Archive** | Sets it aside: see [Undo, Archive and Trash](undo-archive-trash.md) |
| **Delete** | Sends it to the Trash for 90 days |

### What moves, and what a copy takes along

| | Move | Duplicate or copy |
| --- | --- | --- |
| Title, description, priority, dates, repeat | Yes | Yes |
| Subitems | Yes | Yes |
| Labels | Yes | Yes. In another Project they are matched by name, and made when missing |
| Assignees | Those who are members of the Project it lands in | The same |
| A color cover | Yes | Yes |
| Comments, activity, attachments | Yes | No. They stay with the original |
| Relations | Kept within the Project. Moving to another Project drops those to Items that stay behind | No |
| The key | Stays within its Project group. In another group, the Item gets a new key | A new key |

A moved Item lands at the end of the List you pick. The message that follows names what stayed behind, and has **Undo**. A link with an Item's old key still opens it.

## Good to know

- A Comment you haven't sent and a description you haven't saved are kept for the Item while the tab stays open, also when you close the window or switch to another Item.
- A title can be up to 5,000 characters, a description up to 100,000 and a Comment up to 20,000.
- Click the key at the top to copy it. <kbd>Shift</kbd> + <kbd>Y</kbd> does too.
- An Inbox Item has no labels, assignees or List until you move it to a Project.
- Changing an Item takes the Editor role. A Viewer can read everything in the window: see [Share a Project](share-a-project.md).

Next: [Keyboard shortcuts](keyboard-shortcuts.md)
