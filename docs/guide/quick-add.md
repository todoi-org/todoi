# Quick add

For example:

```
Send the invoice #finance @maya !high due fri >Doing
```

This adds **Send the invoice** with the label finance, assigned to Maya, at High priority, due on Friday, in the Doing List.

## Add an Item

1. In a Project's List or Board view, or in the Inbox, press <kbd>A</kbd> or click **Add Item**.
2. Type the title, with any of the shorthand below. The row under the field previews what Todoi understood.
3. Press <kbd>Enter</kbd>. The field stays open for your next Item. <kbd>Esc</kbd> closes it without adding.

From anywhere else, press <kbd>N</kbd>: a New Item window opens with the same field, in the List you last used. <kbd>Enter</kbd> adds the Item and opens it.

In Board view, an Item you type in the **Add Item** field at the foot of a List goes to the bottom of that List, under the field. Items you add another way, from the List’s ⋯ › **Add Item** or with <kbd>N</kbd>, start at the top of their List in manual order. To see the newest Items first, open **Sort** and choose **Created date** under **Sort Items**. The first click sorts **Newest first**. Use **Save view** to keep that Board view.

## Shorthand

| You type | It sets | Example |
| --- | --- | --- |
| `#label` | Label | `#finance` |
| `@name` | Assignee | `@maya` |
| `!priority` | Priority | `!urgent` `!high` `!medium` `!low`, or `!1` to `!4` |
| `due` and a date | Due date | `due fri` |
| `>List` | List | `>Doing` |

### Good to know

- Put a space before each shorthand, or start the title with it. Any order works. `C#` and `me@example.com` stay as typed.
- `#label` picks a label the Project has, and you can use several. A name it doesn't have yet makes a new [label](labels.md): the preview marks it **new label**.
- `@name` matches a member's handle, first name or full name, and `>List` a List's name. First letters are enough: `@ma` finds Maya, `>doi` finds Doing. A title sets one assignee; add more on the Item.
- A priority, date or List that Todoi can't read stays in the title. The preview names a List it can't find, such as **No List named Later**. An `@name` that isn't a member is left out, so check the preview before you press <kbd>Enter</kbd>.

## Dates

Write `due` or `by`, then the date:

| You type | You get |
| --- | --- |
| `due today` or `due tomorrow` | Today or tomorrow |
| `due fri` | The coming Friday |
| `due next fri` | The Friday after that |
| `due next week` or `due next month` | A week or a month from today |
| `due in 3 days` or `due in 2 weeks` | 3 days or 2 weeks from today |
| `due 12 sep` or `due sep 12` | The next 12 September |
| `due 9/12` | The next 12 September (month first) |
| `due 2027-03-01` | 1 March 2027 |

To keep words like `due fri` or `by sun` in your titles, turn off **Smart date recognition** in Settings › General.

## Where it works

| Place | What Todoi reads |
| --- | --- |
| List and Board views | All of the shorthand |
| Inbox | Priority and due date |
| Calendar | Nothing. Double-click a day, or use its **+**, to add an Item due that day |

Labels, assignees and Lists belong to a Project, so set them once an [Inbox](inbox-and-notifications.md) Item is in one. Typed in the Inbox, `#label` and `@name` are left out of the title.

## Defaults

- An Item without a typed priority takes the **Default priority** from Settings › General.
- An Item added under a **Group by** heading, such as High when grouped by priority, takes that heading's value unless you type another.
- **New Item** in the **+** menu (at the top of the sidebar, or of the page while the sidebar is hidden) and in the command palette opens the field in the **Default destination** from Settings › General: the current Project, the Inbox or a Project you pick.

Next: [The Item window](item-window.md)
