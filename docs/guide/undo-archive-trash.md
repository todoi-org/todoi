# Undo, Archive and Trash

Changed or deleted something by mistake? One of these three brings it back.

| You want to | Use | It lasts |
| --- | --- | --- |
| Take back your last change | Undo | Until you leave the page |
| Set finished work aside | Archive | Until you restore it |
| Get back something you deleted | Trash | 90 days |

## Undo

1. Press <kbd>Z</kbd>, or click **Undo** in the message that follows a change.
2. Press <kbd>Z</kbd> again, or click **Undo more**, to go further back, up to 10 steps.

A change that shows **Undo** in its message can be undone: deleting, archiving, moving an Item or a List, and changes to dates, status, priority, labels and assignees, including on several Items at once. So can deleting or merging a [label](labels.md) in Settings › Labels, from its message. Text edits, such as a new title, a description or a Comment, have no Undo.

There is no redo, and opening another Project or page clears the steps.

Marked an Item done by mistake? Press <kbd>D</kbd> again. For an Item that repeats, click **Undo** in the message instead: <kbd>D</kbd> would complete its next date too. Completing an Item that repeats unticks its Subitems for the next date, and **Undo** ticks the same ones again. More in [Repeating Items](repeating-items.md).

## Archive

Archived Items and Projects leave your Lists and sidebar, and are kept until you restore them.

1. To archive an Item, press <kbd>Shift</kbd>&nbsp;+&nbsp;<kbd>Backspace</kbd>, or choose **Archive** in the open Item's **⋯** menu.
2. To archive a Project, choose **Archive** in its **⋯** menu in the sidebar. This takes the Owner or Admin role.
3. To find them again, press <kbd>G</kbd> then <kbd>A</kbd>, or open Account › Data and click **Open** beside **Archive and trash**.
4. Click **Restore**. The message names the List an Item went back to.

## Trash

Deleted Items, Lists and Projects wait in the Trash for 90 days, then they are removed for good. Each row shows how many days are left.

1. Press <kbd>G</kbd> then <kbd>A</kbd>, and switch to **Trash**. Or run **Go to Trash** in the command palette (<kbd>Ctrl</kbd> or <kbd>⌘</kbd>&nbsp;+&nbsp;<kbd>K</kbd>).
2. Click **Restore** to put an Item, List or Project back.
3. To remove one now, choose **Delete forever** in its **⋯** menu and confirm. **Empty trash** removes everything in the Trash. Neither can be undone.

The Trash has its own address, `/archive?tab=trash` on your server, such as `https://tasks.example.com/archive?tab=trash`, so you can bookmark it.

## Good to know

- Undoing an Item you added on a calendar day removes it for good, so it isn't in the Trash, unless someone else has worked on it in the meantime.
- Comments and attachments don't go to the Trash: a deleted one is gone at once. A List deleted together with its Items goes to the Trash with them, and **Restore** brings it back. A List deleted empty, or after moving its Items elsewhere, comes back only with **Undo**.
- Deleting a List that has Items asks whether to move them to another List or delete them too. Deleted with their List, its Items go to the Trash, the archived ones too.
- Deleting a Project group sends its Projects to the Trash. **Undo** brings everything back, and restoring one of those Projects from the Trash brings its Project group back too.
- The message after a delete counts what went along, such as Subitems and files. **Undo** brings an Item's Subitems back with it.
- Anyone who can edit a Project can restore or delete its Items. Restoring a Project takes the Owner or Admin role, and deleting one takes the Owner role.
- On a Mac, <kbd>delete</kbd> is the Backspace key. More keys are in [Keyboard shortcuts](keyboard-shortcuts.md).
