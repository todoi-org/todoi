# Repeating Items

Some work comes back: the weekly report, the monthly invoice. Give the Item a repeat, and ticking it moves it to its next date instead of closing it.

## Make an Item repeat

The repeat counts from the due date, so the Item needs one first.

1. Open the Item and set a due date under **Dates** in its side panel.
2. Click **Repeat** in the side panel.
3. Pick how often.

The menu words its choices from the Item's due date. For an Item due on Saturday 5 September it reads:

| Choice | It comes back |
| --- | --- |
| **Daily** | Every day |
| **Weekly on Sat** | Every Saturday |
| **Every weekday** | Monday to Friday |
| **Monthly on the 5th** | On the 5th of every month |
| **Yearly on Sep 5** | On 5 September every year |
| **Custom…** | By a rule of your own: see below |

To stop it, pick **Doesn't repeat**. The Item keeps its due date.

A repeating Item shows a repeat mark after its due date on rows and cards.

### A rule of your own

**Custom…** opens three settings:

| Setting | What you choose |
| --- | --- |
| Interval and unit | Every 2 weeks, every 3 months and so on: a number, and days, weeks, months or years |
| Weekdays | For weeks: the days it comes back on, such as Monday and Wednesday |
| Ends | **Never ends**, **Until date**, or after a **Number of times** |

The picker then reads the rule back as a sentence, such as "Every 2 weeks on Mon, Wed until Dec 31".

## Tick a repeating Item

Tick it as you would any Item, or press <kbd>D</kbd>.

- The Item stays open and moves to its next date. A message says so, such as "Completed “Weekly report” — next due Sep 12". With a number of times, it also counts: **3 of 10**.
- A start date moves along with the due date, so the Item keeps its length.
- Subitems you ticked are unticked again, so a checklist starts over for the next date.
- On its last date, the Item is done like any other, and its Subitems stay ticked. The message ends with "that was the last repeat".

Ticked it by mistake? Click **Undo** in the message, or press <kbd>Z</kbd>. The date goes back and the same Subitems are ticked again. Don't press <kbd>D</kbd> a second time: that completes the next date too.

## Good to know

- The next date counts from the due date, not from the day you tick. A weekly Item that was due last Monday moves to this Monday, even when you tick it on Thursday.
- A monthly Item due on the 31st moves to the last day of a shorter month, and goes on from that day.
- **Cancel Item** in the Item's **⋯** menu closes a repeating Item for good: it doesn't move on. See [Statuses and Lists](statuses-and-lists.md#cancel-an-item).
- The Calendar also shows a repeating Item on its later dates, as previews in a lighter style. Click one to open the Item. Only the current date can be ticked or dragged, and a preview shows the due date alone, without the days from a start date.
- A calendar you [subscribe to](views-and-filters.md#subscribe-in-a-calendar-app), and its .ics file, hold the current due date only.
- A copy made with **Duplicate** repeats the same way.
- A file doesn't carry the repeat: an export to Markdown, JSON or CSV holds the Item with its current due date. **Export everything** keeps the repeat.
- Setting or changing a repeat takes the Editor role: see [Share a Project](share-a-project.md).

Next: [Projects and Project groups](projects-and-project-groups.md)
