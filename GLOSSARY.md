# Todoi

Todoi is a task manager for people and teams. These are the words we use for its data and for how that data reaches each device. In what people read, content types are capitalised (Account, Inbox, Project, List, Item, Subitem, Comment), "Project group" has a lowercase g, and counts are lowercase ("3 items").

## Content

**Account**:
One person's sign-in and everything they can see and do in Todoi.
_Avoid_: User (when you mean the person's data), profile

**Account limits**:
What one account may hold and upload: Projects, items, text and files. Every account has the same limits, and a guest workspace has smaller ones (`apps/web/src/shared/accountLimits.ts`, `apps/web/src/shared/uploads.ts`).
_Avoid_: Plan

**Workspace**:
All the content an account can reach: its groups, projects, lists, items and labels.
_Avoid_: Using "workspace" for what one browser keeps

**Project group**:
A set of projects shared by the same people; "group" for short. In what people read it is "Project group", capital P and lowercase g ("New Project group", "Project groups"), and a count stays lowercase ("2 project groups").

**Project**:
A body of work inside a group, made of lists.

**List**:
An ordered set of items inside a project.

**Status**:
Where an item stands: New, Backlog, To-do, Doing, Review, Done or Canceled, or none. Done and Canceled are closed: the item counts as done.

**Stage**:
The kind of work a Status stands for, used to read list names: Intake (New), Someday (Backlog), Committed (To-do), Active (Doing), Review (Review), Finished (Done) and Dropped (Canceled). "Completed" and "Shipped" are the Finished stage, so Done. Not shown in the app.

**Status role**:
The Status a list stands for. A list takes it from its name, or from a person's pick.

**Inbox**:
The account's own list for items not yet filed into a project.

**Item**:
One task or note in a list. It can have subitems, comments, labels and attachments.
_Avoid_: Task, card, todo (a card is how the board shows an item)

**Creator**:
Who an Item is said to be made by: a person, an AI agent, or a person with an agent. It can also say which AI was used and who answers for the agent, who isn't an author by that. It can be corrected; what Todoi recorded when the Item was added stays beside it ([ADR 0013](docs/adr/0013-an-items-creator-is-said-not-recorded.md)).
_Avoid_: Owner, assignee

**Agent**:
An AI agent that made an Item or helped a person make it, known by its name alone ("Hermes", "Scout"). It has no account and is no member. A file writes the word before the name of one that worked alone (`agent Hermes`); the app shows a robot icon instead. An agent isn't the AI it runs on: Scout can run on Claude Opus 5.6 today and on another model tomorrow. When a person used an AI and no agent is named, the AI's name stands in the agent's place. Someone can answer for an agent: a person, or another agent.
_Avoid_: Bot, AI, assistant

**Subitem**:
An item that belongs to another item.

**Archive**:
Projects and items set aside: kept, but not part of the open workspace.

## On the device

**Device copy**:
The part of a workspace a browser keeps for itself, so the app opens and works without waiting for the network.
_Avoid_: Workspace, cache, snapshot (when you mean the stored copy)

**View switch**:
Moving from one view to another inside the app, such as from one project to another or from list to board.
_Avoid_: Page load, tabbing (which can also mean switching browser tabs)

## Saving and receiving changes

**Sync engine**:
Everything that moves changes between a device copy and the server, in both directions. A name for the code and these documents: the app itself says an edit is *saved* on the device and *sent* to the server, never synced.

**Operation**:
One change the person made, recorded on the device until the server has accepted or refused it.
_Avoid_: Mutation, request, job

**Outbox**:
The operations a device has recorded but the server has not yet accepted, in the order they were made.
_Avoid_: Queue, pending changes

**Acknowledgement**:
The server's confirmation that it has accepted an operation.
_Avoid_: Receipt (that is the server's own record of it), ack

**Conflict**:
An operation made against an older version of something that someone else has changed since.

**Refresh**:
A device asking the server for the current state of part of the workspace.
_Avoid_: Poll, refetch, revalidate

**Push**:
The server telling a device, without being asked, that something has changed.
_Avoid_: Notification (which is for people, not devices)

**Nudge**:
One push message: it says only that something the account can see has changed, not what.
_Avoid_: Event, ping

**Change feed**:
The server's ordered record of what changed in a workspace, from which a device catches up on everything since it last looked.
_Avoid_: Delta, diff, changelog (the product's release notes)
