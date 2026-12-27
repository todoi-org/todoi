# Search and the command palette

There are two ways to find things. **Search** looks through your Projects for a word. The **command palette** jumps to an Item or runs a command, without leaving the keyboard.

| You want to | Use | Key |
| --- | --- | --- |
| Find an Item, a Project or a Project group by name | Search | <kbd>/</kbd> |
| Find a word in a description or a Comment | The Search page | <kbd>/</kbd>, then <kbd>Shift</kbd> + <kbd>Enter</kbd> |
| Jump to an Item, or run a command | The command palette | <kbd>Ctrl</kbd> + <kbd>K</kbd> (<kbd>⌘</kbd> + <kbd>K</kbd> on a Mac) |
| Find a row in a long List | Find in the List | <kbd>Ctrl</kbd> + <kbd>F</kbd> |

## Search

1. Press <kbd>/</kbd>, or click the search field at the top of the sidebar.
2. Type a word. Items show from the second character on.
3. Press <kbd>↓</kbd> and <kbd>↑</kbd> to pick a result, and <kbd>Enter</kbd> to open it. <kbd>Esc</kbd> closes the results.

The results come in groups: Project groups, Projects, Items and your Inbox. An Item is found by a word in its title or by its key, such as `MP-102`, and shows the List it is in.

Search covers every Project you can open, not only the one on screen.

## The Search page

The last row, **See all results, with descriptions and Comments**, opens the Search page. <kbd>Shift</kbd> + <kbd>Enter</kbd> in the search field does too.

The page also looks in descriptions and Comments. Each result says where the word was found (**Title**, **Description** or **Comment**) and shows the line around it.

| Filter | It narrows the results to |
| --- | --- |
| **Project** | One Project |
| **Status** | One Status, such as Doing |
| **Assignee** | One member, or Unassigned |
| **Include archived** | Adds archived Items, marked **Archived** |

The first 20 results show, and a button such as **Show 18 more** adds the next ones. The page's address holds the search, so you can bookmark it or send it to another member.

## The command palette

Press <kbd>Ctrl</kbd> + <kbd>K</kbd> anywhere.

- **Jump to an Item**: type its key, a word of its title or the name of its List, and press <kbd>Enter</kbd>.
- **Run a command**: type a word of it, such as `board` or `export`. The commands that match are listed above the Items.
- **See every command**: type `>`.

What the palette can do, among others:

| Kind | Commands |
| --- | --- |
| Views | Switch to the List, Board or Calendar view, filter, sort, group Items by Status, priority, assignee, label or due date, show saved views |
| Add | New Item, Add List, New Project, New Project group |
| Go to | The Inbox, Projects, Project groups, Archive, Trash, Settings, My activity, this guide and each of your Projects |
| The Project | Members, Project settings, Project activity, Share, Copy Project link, Import, Export this view as PDF, Markdown, JSON or CSV, and [Export Project as JSON 1.0, for older tools](project-file.md#compatibility-and-changelog) |
| The app | Hide the sidebar, switch to dark or light mode, undo the last change, show the keyboard shortcuts |

A command with a key of its own shows it beside its name, so the palette is also a way to learn the [shortcuts](keyboard-shortcuts.md).

## Find in a long List

In a List of more than 150 rows, <kbd>Ctrl</kbd> + <kbd>F</kbd> opens Todoi's own find, which also reaches rows that aren't on screen yet. Press it again for the browser's find.

## Good to know

- Search needs a connection. Offline, the Projects and Items you already have on the device still open: see [Work offline](work-offline.md).
- Items in the Trash aren't found. Look for them on the [Trash](undo-archive-trash.md) page.
- To narrow one Project instead of searching all of them, use filters: see [Views, filters and saved views](views-and-filters.md).
- An open Item has **Search activity**, which finds a word in its Comments and changes: see [The Item window](item-window.md#comments-and-activity).
- <kbd>?</kbd> opens the list of shortcuts, and typing there searches it. Settings › Help has **Search help** for the app's own help topics.

Next: [Appearance](appearance.md)
