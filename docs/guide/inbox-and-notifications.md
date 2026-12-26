# Inbox and notifications

Your Inbox is a List of your own. It does two jobs: it holds Items you haven't filed in a Project yet, and it is where notifications arrive. Only you see it.

Press <kbd>G</kbd> then <kbd>I</kbd> to open it. The sidebar's Inbox row counts your unread Items.

## Capture an Item

1. In the Inbox, press <kbd>A</kbd> or click **Add Item**.
2. Type the title. `!high` and `due fri` set a priority and a due date: see [Quick add](quick-add.md).
3. Press <kbd>Enter</kbd>.

Labels, assignees and Lists belong to a Project, so an Inbox Item gets them once it is in one.

## Move an Item to a Project

| How | Do this |
| --- | --- |
| With the keyboard | Focus the Item, press <kbd>M</kbd> and pick the Project |
| In the open Item | Click **Move to Project…** |
| By dragging | Drag the Item onto a Project in the sidebar |

To send new Items to the Inbox from anywhere, set **Default destination** to Inbox in Settings › General. **New Item** in the sidebar's **+** menu then opens the Inbox.

## What you are notified about

A notification is an unread Item in your Inbox. Its title says who did what, and a Comment is quoted under it.

| When | Who hears it |
| --- | --- |
| An Item is assigned to you | You |
| Someone mentions you with `@name` in a Comment | You |
| Someone comments on an Item you watch | You. Click **Watch** in an Item's side panel to watch it |
| Someone asks for a new invite after theirs expired | The person who invited them |

You aren't notified about what you do yourself, or about an Item you can no longer open.

## Read a notification

1. Open it. That marks it read.
2. Click **Open MP-112** at the top, with the Item's own key, to go to the Item it is about. A sync notification has **Open the Project** instead.

Press <kbd>R</kbd> to mark the focused Item read or unread, and <kbd>Shift</kbd>&nbsp;+&nbsp;<kbd>R</kbd>, or click **Mark all read**, for everything.

## Choose what you get

Open Settings › Notifications.

| Group | Switches | To start with |
| --- | --- | --- |
| Events | **Mentions**, **Assignments**, **Watched Items** | All on |
| Email notifications | **Mentions**, **Assignments**, **Invites** | On |
| Email notifications | **Comments**, on Items you watch | Off |

**Events** decides what reaches your Inbox. **Email notifications** sends an email as well, for what does.

Emails need email set up on your server. They go to your account's address, and only once it is confirmed. Until then the switches are grayed out, and **Send confirmation** sends you the link. Password resets, email confirmations and the invites you send are always emailed.

## Good to know

- The Inbox hides done and canceled Items when **Show closed Items** is off in Settings › General.
- An API token that reaches all Projects reaches your Inbox too. One limited to picked Projects doesn't: see [API tokens and connected apps](api-tokens.md).
- Your Inbox is part of **Export everything**, and its dated Items are in your calendar: see [Import and export](import-and-export.md).

Next: [Share a Project](share-a-project.md)
