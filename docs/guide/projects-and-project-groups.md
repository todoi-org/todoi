# Projects and Project groups

A **Project** holds the Lists and Items of one piece of work. A **Project group** holds related Projects, such as everything for one client or one team, and gives their Items their keys.

## Add a Project

1. Click **+** at the top of the sidebar and choose **New Project**. The **+** beside a Project group in the sidebar starts one in that group.
2. Name the Project and pick its Project group, one of your own.
3. Under **Start from**, choose what it begins with:

| Choice | You get |
| --- | --- |
| **Blank** | One empty List |
| **Three steps** | To-do, Doing and Done |
| **Kanban** | New, To-do, Doing, Review, Done and Backlog |
| **Copy an existing Project** | The Lists and settings of a Project you have, without its Items |

4. Choose its **Visibility**. A new Project is Private: see [Share a Project](share-a-project.md#visibility).
5. Click **Create Project**.

A file can start a Project too: see [Import and export](import-and-export.md#import-a-file).

## Add a Project group

1. Click **+** at the top of the sidebar and choose **New Project group**.
2. Name it and check the **Item ID** prefix Todoi suggests, such as `MP` for Marketing & PR.

Every Item in the group's Projects gets a key from that prefix and a number: `MP-102`. The numbers run across the whole group, so no two of its Items share a key.

## The Projects page

Press <kbd>G</kbd> then <kbd>P</kbd>. The page lists every Project you're in, with its lead, how many Items it has and how many are done.

- The two switches set **Status follows List** and **Checked Items move to Done** for a Project: see [Statuses and Lists](statuses-and-lists.md).
- **Settings** opens the Project's settings.

## Project settings

Open **Project settings** from the Project's **⋯** menu in the sidebar, or from the command palette. Changing them takes the Owner or Admin role.

| Section | What is there |
| --- | --- |
| Name | The Project's name, up to 120 characters |
| Access | Visibility, members and their roles, invites and the invite link: see [Share a Project](share-a-project.md) |
| Defaults | **Default view**: List, Board or Calendar, for people who haven't picked one. **Status follows List** and **Checked Items move to Done** |
| Appearance | The Project's icon and color, a background and a description |
| Activity | Who changed what: see [Share a Project](share-a-project.md#see-who-changed-what) |
| Leave and archive | Transfer ownership, leave, archive or delete the Project |

The same **⋯** menu also has **Rename** and **Change icon**. To rename the Project you have open, click its name at the top of the page.

## Change the Item ID prefix

1. Press <kbd>G</kbd> then <kbd>G</kbd> to open the Project groups page.
2. Click the prefix in the row of a group of your own and type the new one: 2 to 5 capital letters or digits.

Every key in the group changes with it, so `MP-102` becomes `MK-102`. A link with the old key still opens the same Item.

## Change the order

The sidebar lists your Project groups, with their Projects under them.

- Drag a Project or a Project group in the sidebar to another place.
- Or open Settings › Appearance and use the arrows under **Sidebar order**. That works on a phone or tablet and with the keyboard.
- On the Project groups page, <kbd>Alt</kbd> + <kbd>↑</kbd> or <kbd>↓</kbd> moves the focused group.

The order is yours: it is saved to your account, and other members keep their own.

### Move a Project to another Project group

Drag the Project onto the other group in the sidebar, or move it there under **Sidebar order**. This one is not only yours:

- The Project moves for every member.
- Its Items get new keys, from the new group's prefix. Their old keys still open them.
- You need to be the Project's Owner, and the owner of the Project group it goes to.

**Undo** in the message that follows puts the Project and its keys back.

## Duplicate, archive or delete a Project

All three are in the Project's **⋯** menu in the sidebar.

| Choice | What happens | Role |
| --- | --- | --- |
| **Duplicate** | A new Project named "… (copy)" in the same group, with the Lists and settings and without the Items | The owner of its Project group |
| **Archive** | The Project leaves the sidebar and search. Its Items stay, and it can be restored from the Archive | Owner or Admin |
| **Delete** | The Project goes to the Trash for 90 days, with its Items. **Undo** is in the message right after | Owner |

To get an archived or deleted Project back, see [Undo, Archive and Trash](undo-archive-trash.md).

## Delete a Project group

On the Project groups page, click the bin in the group's row and confirm. Its Projects go to the Trash. **Undo** brings everything back, and restoring one of those Projects from the Trash brings its Project group back too.

## Lists

Lists divide a Project. Press <kbd>Shift</kbd> + <kbd>N</kbd>, or click **Add List**, to add one. A List's **⋯** menu has the rest:

| Choice | What it does |
| --- | --- |
| **Rename** | Changes the List's name |
| **Icon** | Picks the List's icon |
| **Status role** | The Status the List gives its Items: see [Statuses and Lists](statuses-and-lists.md) |
| **Select all** | Selects every Item in the List |
| **Move up** and **Move down** | Changes the List's place, for everyone in the Project. On the Board they read **Move left** and **Move right** |
| **Hide List** | Hides the List and its Items for everyone in the Project. A **hidden lists** button after **Add List** brings them back |
| **Delete List** | Asks whether to move its Items to another List or delete them too. Deleted together, the List and its Items go to the Trash |

## Good to know

- You can be in up to 1,000 Projects, or 50 in a guest workspace: see [Your account](your-account.md#guest-workspace-or-account).
- A Project opens at its own short address, such as `https://tasks.example.com/epd5vjxy38`. The address stays the same when you rename the Project or move it to another group.
- The **Sample Project** row in Settings › Help makes a small Project to try things in. Delete it whenever you like.

Next: [Labels](labels.md)
