# How Todoi works

In the app, Settings › Help has the welcome tour. You can try Todoi without an account, in a guest workspace: see [Your account](your-account.md).

## Groups, Projects, Lists, Items

A **Project group** holds Projects. A **Project** holds Lists, and a **List** holds Items. Every Item has a short key such as `MP-102`. Items you capture without a Project land in your **Inbox**. More in [Projects and Project groups](projects-and-project-groups.md).

A List can also say how far its Items are: an Item in a List named Doing gets the Status Doing. See [Statuses and Lists](statuses-and-lists.md).

## Views

Show a Project as a **List** (the default), a **Board** or a **Calendar** with the switcher under the Project's title. Filters and sorts can be kept as a saved view. The URL keeps all of it, so a copied link opens what you see. More in [Views, filters and saved views](views-and-filters.md). For the theme, dark mode and what cards show, see [Appearance](appearance.md).

## Add and edit Items

- Press <kbd>A</kbd> to add an Item where you are, or <kbd>N</kbd> to add one from anywhere. Type `#label @name !high due fri >Doing` in the title to set those properties as you add it: see [Quick add](quick-add.md).
- Click an Item, or press <kbd>Enter</kbd>, to open it: description, Subitems, Comments, attachments and dates. See [The Item window](item-window.md).
- An Item with a due date can come back every day, week, month or year: see [Repeating Items](repeating-items.md).
- Drop files on an Item to attach them. The first image becomes the Item's cover on the Board, unless it has one already: see [Attachments and covers](attachments-and-covers.md).
- Sort Items with [Labels](labels.md), which belong to their Project.
- On the focused Item: <kbd>E</kbd> renames, <kbd>D</kbd> marks done, <kbd>1</kbd>–<kbd>4</kbd> sets the priority, <kbd>⌫</kbd> deletes. Drag Items, or move them with <kbd>Ctrl</kbd> or <kbd>⌘</kbd> + arrows.
- <kbd>Z</kbd> undoes the last change, up to 10 steps back. Deleted Items wait in the [Trash](undo-archive-trash.md) for 90 days.

## Subitems

Break an Item into steps with **Add a Subitem** in its window. A Subitem is an Item with its own key, so it can become one, and the other way round:

- **Item to Subitem:** open the Item (or use its card's **⋯** on the Board), choose **⋯** › **Make Subitem of…** and pick the Item it belongs under, in the same Project. It moves to that Item's List.
- **Subitem to Item:** open the Subitem and choose **⋯** › **Convert to Item**, or use the **⋯** on its row in the Item it is under. It goes to the end of the same List. To choose its place, drag it between two Items in the List view.
- **Under another Item:** choose **⋯** › **Move to another Item…**, or drag it onto that Item in the List view.

The key stays the same, and **Undo** in the message puts it back where it was. A Subitem can't have Subitems, so an Item that has some can't become one until you convert or move them.

## Find things

<kbd>/</kbd> searches, <kbd>Ctrl</kbd> or <kbd>⌘</kbd> + <kbd>K</kbd> opens the command palette (it finds Items by key too, and `>` lists every command), and <kbd>?</kbd> shows [every shortcut](keyboard-shortcuts.md). More in [Search and the command palette](search-and-command-palette.md).

## Work together

Invite members from a Project's Members menu: see [Share a Project](share-a-project.md). Roles are **Admin**, **Editor** and **Viewer**. Assign Items with `@name` and mention people in Comments. They are notified in their [Inbox](inbox-and-notifications.md).

## Your data

Export a view as PDF, Markdown, JSON or CSV from the Project's Share menu, a whole Project from the same menu, or your whole account from Account › Data. Import Markdown, a Todoi JSON file, a Trello board or a CSV from the Share menu or Settings › Storage & sync: see [Import and export](import-and-export.md). Edits made [offline](work-offline.md) are saved on your device and sent when you're back.
