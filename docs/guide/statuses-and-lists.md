# Statuses and Lists

A List is where an Item is. A Status says how far it is: To-do, Doing, Done. In most Projects you never set a Status by hand, because moving an Item to another List sets it for you.

## The seven Statuses

| Status | It means | Counts as |
| --- | --- | --- |
| New | Just arrived, not looked at yet | Open |
| Backlog | For later | Open |
| To-do | Planned | Open |
| Doing | Being worked on | Open |
| Review | Waiting to be checked | Open |
| Done | Finished | Closed |
| Canceled | Dropped, won't be done | Closed |

An Item can also have no Status. Ticking an Item's box sets it to Done, and unticking it puts back the Status it had.

## A List sets the Status

A List can stand for a Status: its **Status role**. A List named like a stage of work takes that role by itself, when you add it and when you rename it.

| A List named | Takes the role |
| --- | --- |
| New, Ideas, Triage, Requests | New |
| Backlog, Icebox, Someday, Later | Backlog |
| To-do, Ready, Up next | To-do |
| Doing, In progress, Blocked | Doing |
| Review, In review, QA, Testing | Review |
| Done, Completed, Shipped, Closed | Done |
| Canceled, Won't do, Duplicate | Canceled |

These are examples: Todoi reads many more names. A name that says no stage, such as Website or List 3, gives the List no role.

With **Status follows List** on, an Item you add to a List or move into it takes that List's Status. So dragging a card from To-do to Doing on the Board sets its Status to Doing. It works one way only: picking a Status never moves an Item.

### Choose a List's role yourself

1. Open the List's **⋯** menu and choose **Status role**.
2. Pick a Status, or **None**.

A role you pick stays, also when you rename the List later.

When the List already holds Items, Todoi asks before it changes them. **Apply to existing Items** gives them the new Status. **Future moves only** leaves them as they are, and the role counts for Items that arrive from then on. A rename that gives a List a role asks the same.

### In the Item window

- The side panel's **List** field moves the Item, and names the Status that List sets.
- While the Item's List sets its Status, there is no separate Status field: the List stands for both.
- In a List without a role, and in your [Inbox](inbox-and-notifications.md), the **Status** field shows and you set it by hand.

## Turn it on or off for a Project

Both settings belong to the Project and are the same for all its members. Changing them takes the Owner or Admin role.

| Setting | On | Off |
| --- | --- | --- |
| **Status follows List** | An Item added to or moved into a List with a Status role takes that Status | List and Status are separate, and you set each yourself |
| **Checked Items move to Done** | Ticking an Item also moves it to the List with the Done role, and unticking sends it back | A ticked Item stays in its List |

1. Press <kbd>G</kbd> then <kbd>P</kbd> to open the Projects page.
2. Use the switches in the Project's row.

The same switches are under **Defaults** in **Project settings**, in the Project's **⋯** menu in the sidebar. A new Project starts with **Status follows List** on. Until you set it, **Checked Items move to Done** is on while Status follows List is.

## Cancel an Item

Canceled is for work that won't be done. A canceled Item is closed, like a done one, but shows a gray ring with a cross instead of a check.

- Open the Item and choose **⋯** › **Cancel Item**. On the Board, the card's **⋯** menu has it too.
- To bring it back, choose **Reopen** in the same menu, or untick its box. It returns to the Status it had.
- With **Checked Items move to Done** on, a canceled Item moves to the List with the Canceled role, when the Project has one.

## Hide or show closed Items

Done and canceled Items are closed. They are never overdue.

- **Show closed Items**, at the bottom of the **Filter** menu and in Settings › General, keeps them in view or hides them everywhere.
- With it off, a Board column says how many it hides, such as **3 closed items hidden**. Click that line to show them.

## Good to know

- To see Items by Status whatever their List, press <kbd>O</kbd> and choose **Status** under **Group Items by**, in the List view. Dragging an Item into another Status group moves it to the List with that role.
- **Filter** › **Status** narrows a view to one or more Statuses: see [Views, filters and saved views](views-and-filters.md).
- A List's automatic icon follows its role. With **Colorize Board columns** on in the **Appearance** menu, so does the tint of its column.
- **Status on cards** in Settings › Appearance decides when a card shows its Status: **When informative**, **Always** or **Never**.
- A new Project can start with Lists that have roles already: **Three steps** gives To-do, Doing and Done, and **Kanban** adds New, Review and Backlog. See [Projects and Project groups](projects-and-project-groups.md).
- In a file, a canceled Item has its box ticked and `status: canceled`: see [Import and export](import-and-export.md).

Next: [Repeating Items](repeating-items.md)
