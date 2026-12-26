import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor, within } from "storybook/test";

import { ListRow, TITLE_DOUBLE_CLICK_MS } from "./ListRow";

const meta = {
  title: "List/ListRow",
  component: ListRow,
  decorators: [(Story) => <div role="list" aria-label="Items" style={{ maxWidth: 820 }}><Story /></div>],
  args: { title: "Prepare the helicopter quote", itemId: "HE-115", onDone: fn(), onClick: fn() },
  parameters: { docs: { description: { component: "One item as a flat row for ListSection, the calendar day list and the inbox. Wrap rows in a named list. The row is a focusable listitem (Enter opens it through onClick) whose checkbox and key stay real buttons; done state is owned by the caller through onDone. Subitems render as an indented nested list." } } },
} satisfies Meta<typeof ListRow>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Basic: Story = {
  async play({ args, canvas, userEvent }) {
    await userEvent.click(canvas.getByRole("checkbox", { name: "Mark done" }));
    await expect(args.onDone).toHaveBeenCalledWith(true);
    await expect(args.onClick).not.toHaveBeenCalled();
    canvas.getByRole("listitem").focus();
    await userEvent.keyboard("{Enter}");
    await expect(args.onClick).toHaveBeenCalledOnce();
  },
};
export const Detailed: Story = {
  args: {
    labels: [{ color: "orange", text: "Sales" }, { color: "blue", text: "Q4" }],
    due: "Oct 2, 2026",
    dueState: "overdue",
    repeat: "Every month on the 2nd",
    priority: "High",
    attachments: 3,
    assignees: ["Todoi", "Sam Vale"],
    status: "DOING",
  },
};
/** An unsaved description or comment waits for the Item: a pencil badge, named for screen readers. */
export const WithDraft: Story = {
  args: { draft: true },
  async play({ canvas }) {
    await expect(canvas.getByTitle("Unsaved draft")).toHaveTextContent("Unsaved draft");
  },
};
export const Done: Story = { args: { done: true, due: "Sep 28, 2026", dueState: "complete" } };
/** Closed as Canceled: checked like Done, with a neutral cross instead of the green check */
export const Canceled: Story = { args: { done: true, canceled: true, status: "CANCELED", due: "Sep 28, 2026", dueState: "complete" } };
/** Blocked by an open Item: the red ban before the due date, its hint naming the blocker. Minimal sets the word "Blocked" in red. */
export const Blocked: Story = {
  args: { title: "Renew the airworthiness certificate", itemId: "HE-120", blocked: "Blocked by HE-115 · Prepare the helicopter quote", due: "Oct 14, 2026" },
  async play({ canvas, canvasElement }) {
    const badge = canvas.getByRole("img", { name: "Blocked by HE-115 · Prepare the helicopter quote" });
    await expect(badge.compareDocumentPosition(canvasElement.querySelector(".td-due")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  },
};
export const ManyLabelsAndAssignees: Story = {
  args: {
    labels: [{ color: "red", text: "Urgent" }, { color: "teal", text: "Parts" }, { color: "lime", text: "Ops" }, { color: "pink", text: "Finance" }, { color: "yellow", text: "Legal" }],
    assignees: ["Todoi", "Sam Vale", "Ana Lopes", "Jonas Berg", "Mia Hart"],
  },
  async play({ args, canvas, canvasElement, userEvent, globals }) {
    await expect(canvas.getByLabelText("3 more assignees")).toHaveTextContent("+3");
    if (globals.theme === "minimal") {
      // Minimal prints every name inline rather than hiding them behind a count.
      await expect(canvas.getByText("Finance")).toBeVisible();
      await expect(canvas.getByText("Legal")).toBeVisible();
      return;
    }
    const more = canvas.getByRole("button", { name: "2 more labels" });
    await userEvent.hover(more);
    await expect(more).toBeVisible();
    more.focus();
    await userEvent.keyboard("{Enter}");
    const page = within(canvasElement.ownerDocument.body);
    const panel = await page.findByRole("dialog", { name: `Labels for ${args.title}` });
    for (const label of ["Urgent", "Parts", "Ops", "Finance", "Legal"]) await waitFor(() => expect(within(panel).getByText(label)).toBeVisible());
    await expect(args.onClick).not.toHaveBeenCalled();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(page.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(more).toHaveFocus());
    await userEvent.click(more);
    await userEvent.click(await page.findByRole("button", { name: "Close labels" }));
    await waitFor(() => expect(page.queryByRole("dialog")).not.toBeInTheDocument());
    await expect(args.onClick).not.toHaveBeenCalled();
  },
};
/** A click on the title opens the Item like the rest of the row; a double-click renames it in place. */
export const InlineRename: Story = {
  args: { onRename: fn() },
  async play({ args, canvas, userEvent }) {
    const title = () => canvas.getByText("Prepare the helicopter quote");
    const settle = () => new Promise((resolve) => setTimeout(resolve, TITLE_DOUBLE_CLICK_MS + 50));
    // A click on the title opens once no second click follows.
    await userEvent.click(title());
    await waitFor(() => expect(args.onClick).toHaveBeenCalledOnce());
    await expect(canvas.queryByRole("textbox")).not.toBeInTheDocument();
    // A double-click edits it in place and opens nothing.
    await userEvent.dblClick(title());
    const field = canvas.getByRole("textbox", { name: "Item title" });
    await expect(field).toHaveFocus();
    await userEvent.keyboard(" v2{Enter}");
    await expect(args.onRename).toHaveBeenCalledWith("Prepare the helicopter quote v2");
    await waitFor(() => expect(canvas.queryByRole("textbox")).not.toBeInTheDocument());
    await settle();
    await expect(args.onClick).toHaveBeenCalledOnce();
    // Escape reverts; an unchanged title saves nothing.
    await userEvent.dblClick(title());
    await userEvent.keyboard("zzz{Escape}");
    await expect(args.onRename).toHaveBeenCalledOnce();
    await userEvent.dblClick(title());
    await userEvent.keyboard("{Enter}");
    await expect(args.onRename).toHaveBeenCalledOnce();
    await settle();
    await expect(args.onClick).toHaveBeenCalledOnce();
    // A click beside the title opens the Item at once.
    await userEvent.click(canvas.getByRole("listitem"));
    await expect(args.onClick).toHaveBeenCalledTimes(2);
  },
};
/** E on the focused row renames it in place, as a double-click does; Enter still opens the Item. */
export const RenameWithE: Story = {
  args: { onRename: fn() },
  async play({ args, canvas, userEvent }) {
    const row = canvas.getByRole("listitem");
    row.focus();
    await userEvent.keyboard("e");
    const field = canvas.getByRole("textbox", { name: "Item title" });
    await expect(field).toHaveFocus();
    await userEvent.keyboard(" v2{Enter}");
    await expect(args.onRename).toHaveBeenCalledWith("Prepare the helicopter quote v2");
    await waitFor(() => expect(row).toHaveFocus());
    // Escape leaves the title as it was.
    await userEvent.keyboard("e");
    await userEvent.keyboard("zzz{Escape}");
    await expect(args.onRename).toHaveBeenCalledOnce();
    await waitFor(() => expect(row).toHaveFocus());
    await expect(args.onClick).not.toHaveBeenCalled();
    await userEvent.keyboard("{Enter}");
    await expect(args.onClick).toHaveBeenCalledOnce();
  },
};
export const WithSubitems: Story = {
  args: {
    subitems: [
      { title: "Collect the engine hours", itemId: "HE-116", done: true },
      { title: "Price the optional floats", itemId: "HE-117" },
    ],
  },
  async play({ canvas }) {
    const subs = canvas.getByRole("list", { name: "Subitems of Prepare the helicopter quote" });
    await expect(subs.querySelectorAll('[role="listitem"]')).toHaveLength(2);
  },
};
/** The keyboard's frame stands at least 8px clear of the content on both sides, and showing it moves nothing */
export const Focused: Story = {
  args: { subitems: [{ title: "Ask for the range", itemId: "HE-116" }] },
  async play({ canvas, userEvent }) {
    for (const row of canvas.getAllByRole("listitem").filter((r) => r.matches(".td-list-row"))) {
      const [first, last] = [row.firstElementChild!, row.lastElementChild!];
      const before = [first.getBoundingClientRect().left, last.getBoundingClientRect().right];
      row.focus();
      await userEvent.keyboard("{Shift}");
      await expect(row.matches(":focus-visible")).toBe(true);
      const frame = row.getBoundingClientRect();
      await expect([first.getBoundingClientRect().left, last.getBoundingClientRect().right]).toEqual(before);
      await expect(before[0]! - frame.left).toBeGreaterThanOrEqual(8);
      await expect(frame.right - before[1]!).toBeGreaterThanOrEqual(8);
    }
  },
};
/** Point at the row: a six-dot grip hangs in the margin left of it, outside the row, and nothing in the row moves for it. It
 * only says that the row drags, so screen readers skip it; dropping belongs to the view (useItemDnd). */
export const Grip: Story = {
  args: { dragId: "it-1", grip: true, subitems: [{ title: "Ask for the range", itemId: "HE-116", dragId: "it-1/s-1", grip: true }] },
  decorators: [(Story) => <div style={{ paddingLeft: 32 }}><Story /></div>],
  async play({ args, canvasElement, userEvent }) {
    const rows = [...canvasElement.querySelectorAll(".td-list-row")];
    await expect(rows).toHaveLength(2);
    for (const row of rows) {
      const grip = row.querySelector(".td-list-row-grip")!;
      await expect(grip).toHaveAttribute("aria-hidden", "true");
      await expect(getComputedStyle(grip).maskImage.match(/circle/g)).toHaveLength(6);
      await expect(grip.getBoundingClientRect().right).toBeLessThanOrEqual(row.getBoundingClientRect().left);
      await userEvent.click(grip);
    }
    await expect(args.onClick).not.toHaveBeenCalled();
  },
};
export const Selected: Story = {
  args: { selected: true },
  async play({ canvas }) {
    await expect(canvas.getByText("Selected")).toBeInTheDocument();
  },
};
/** The key is a sibling of the meta group, so it stays on the first line while a long title wraps beside it. */
export const LongTitle: Story = {
  args: { title: "Prepare a detailed helicopter quote covering delivery dates, optional equipment, maintenance, training, insurance, and payment terms for the customer", due: "Oct 20, 2026", labels: [{ color: "orange", text: "Sales" }] },
  decorators: [(Story) => <div style={{ maxWidth: 560 }}><Story /></div>],
  async play({ args, canvas, canvasElement }) {
    const row = canvasElement.querySelector(".td-list-row")!;
    const title = canvas.getByText(args.title).getBoundingClientRect();
    const key = canvas.getByRole("button", { name: `Copy ${args.itemId}` });
    const box = key.getBoundingClientRect();
    await expect(key.parentElement).toBe(row);
    await expect(title.height).toBeGreaterThan(30); // the title wrapped
    await expect(box.bottom).toBeLessThan(title.top + 24); // the key did not
    await expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
  },
};
/** A crowded meta group wraps inside its cap (60% of the row) instead of crushing the title or pushing the key off the first line. */
export const LongTitleManyLabels: Story = {
  args: {
    title: "Prepare a detailed helicopter quote covering delivery dates, optional equipment and payment terms",
    due: "Oct 20, 2026", priority: "Urgent", attachments: 4, assignees: ["Todoi", "Sam Vale", "Ana Lopes"],
    labels: [{ color: "red", text: "Compliance paperwork" }, { color: "teal", text: "Spare parts order" }, { color: "lime", text: "Operations" }, { color: "pink", text: "Finance review" }, { color: "yellow", text: "Legal sign-off" }],
  },
  decorators: [(Story) => <div style={{ maxWidth: 560 }}><Story /></div>],
  async play({ args, canvas, canvasElement }) {
    const row = canvasElement.querySelector(".td-list-row")!;
    const width = row.getBoundingClientRect().width;
    const title = canvas.getByText(args.title).getBoundingClientRect();
    const key = canvas.getByRole("button", { name: `Copy ${args.itemId}` }).getBoundingClientRect();
    await expect(canvasElement.querySelector(".td-list-row-end")!.getBoundingClientRect().width).toBeLessThanOrEqual(width * 0.6 + 1);
    await expect(title.width).toBeGreaterThan(width * 0.2);
    await expect(canvasElement.querySelector('.td-list-row-badge[data-priority="urgent"]')).toHaveAttribute("title", "Priority: Urgent");
    await expect(canvas.getByRole("img", { name: "Urgent priority" })).toBeVisible();
    await expect(key.bottom).toBeLessThan(title.top + 24);
    await expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
  },
};
export const HiddenKey: Story = { args: { showId: false } };
/** The Inbox's row: no Status, a dot in front while unread. The dot marks it read or unread without opening it; subitems lead with nothing. */
export const InboxRead: Story = {
  args: {
    title: "Sam Vale mentioned you on HE-115: Prepare the helicopter quote",
    itemId: undefined,
    unread: true,
    lead: "read",
    onToggleRead: fn(),
    created: "Oct 6",
    from: { name: "Sam Vale" },
    subitems: [{ title: "Ask Sam for the hangar fee" }],
  },
  async play({ args, canvas, canvasElement, userEvent }) {
    await expect(canvas.queryByRole("checkbox")).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Unread: mark as read" }));
    await expect(args.onToggleRead).toHaveBeenCalledOnce();
    await expect(args.onClick).not.toHaveBeenCalled();
    await expect(canvasElement.querySelector('.td-list-row-sub[data-lead="none"]')).not.toBeNull();
  },
};
export const Notification: Story = {
  args: {
    title: "Sam Vale assigned you to “Prepare the helicopter quote”",
    itemId: undefined,
    unread: true,
    created: "Oct 6",
    from: { name: "Sam Vale" },
    about: { key: "HE-115", title: "Prepare the helicopter quote", onOpen: fn() },
  },
  async play({ args, canvas, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: "Open HE-115" }));
    await expect(args.about!.onOpen).toHaveBeenCalledOnce();
    await expect(args.onClick).not.toHaveBeenCalled();
  },
};
