# Labels

A label is a colored tag on an Item, such as `bug` or `finance`. Labels belong to a Project: each Project has its own set, shared by its members.

## Label an Item

| Where | How |
| --- | --- |
| On the focused Item | Press <kbd>L</kbd>, then tick labels |
| In the open Item | Click **Labels** in the side panel |
| While adding an Item | Type `#label` in the title: see [Quick add](quick-add.md) |
| On several Items | Select them, then use **Label** in the bar at the bottom |

In the picker, type to search. A name the Project doesn't have yet shows **Create “name”**, and **New label** lets you choose the color too. Hover a label and click its pencil to change its name or color, or to delete it.

## Label several Items at once

1. Select the Items: press <kbd>S</kbd> on each, or <kbd>Shift</kbd>&nbsp;+&nbsp;<kbd>↑</kbd> or <kbd>↓</kbd> to extend.
2. Click **Label** in the bar at the bottom.
3. Pick a label.

A label that some of the selected Items have is marked with a dash: picking it adds it to the rest. A label they all have comes off them all. **New label…** makes a label and puts it on every selected Item.

One **Undo** takes the whole change back.

## Find Items by label

- **Filter**: press <kbd>F</kbd> and tick labels under **Labels**. Two labels widen the result: Items with either one.
- **Group**: press <kbd>O</kbd> and choose **Label** under **Group Items by**, in the List view. An Item with two labels shows in both groups, and Items without one under **No label**.

Both can be kept in a saved view: see [Views, filters and saved views](views-and-filters.md).

## Manage a Project's labels

Settings › Labels lists the labels of one Project, with the number of Items each is on. It opens on the Project you were last in. Pick another under **Project**.

| To | Do this |
| --- | --- |
| Add a label | Click **New label**, name it and pick one of the 16 colors |
| Rename or recolor | Choose **Name and color** in the label's **⋯** menu. <kbd>Enter</kbd> saves, <kbd>Esc</kbd> cancels |
| Merge two labels | Choose **Merge into…** and pick the label to keep. Its Items take that label, and the merged one is gone |
| Delete a label | Choose **Delete**. A label that is on Items asks first, and comes off them |

Merged or deleted by mistake? Click **Undo** in the message that follows. The label comes back, on the Items it was on.

## Good to know

- Adding and changing labels takes the Editor role: see [Share a Project](share-a-project.md).
- A label's name can be up to 60 characters, and an Item can have up to 50 labels.
- To hide the label chips on cards and rows, untick **Show labels** in the toolbar's [**Appearance**](appearance.md) menu. The labels stay on the Items.
- An Item moved to another Project keeps its labels: it takes that Project's labels of the same names, and Todoi makes the ones that are missing.
- Inbox Items have no labels. Add them once the Item is in a Project.
- An import makes the labels a file names: tags in Markdown, the Labels column in a CSV. See [Import and export](import-and-export.md).

Next: [Attachments and covers](attachments-and-covers.md)
