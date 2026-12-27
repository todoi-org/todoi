import type { Meta, StoryObj } from "@storybook/react-vite";
import { useLayoutEffect, useReducer, useState } from "react";
import { flushSync } from "react-dom";
import { expect, fn, spyOn, waitFor, within } from "storybook/test";

import { Button } from "../core/Button";
import type { PickableItem } from "../core/ItemPicker";
import { focusHintFor } from "../core/ShortcutHint";
import { ItemOverlay, type ItemOverlayProps, type OverlayItem } from "./ItemOverlay";

const svg = (fill: string) => "data:image/svg+xml;utf8," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="${fill}"/></svg>`);

const PROJECT_ITEMS: PickableItem[] = [
  { id: "i1", itemId: "HE-115", title: "Prepare the helicopter quote", listName: "Doing", status: "DOING" },
  { id: "i2", itemId: "HE-116", title: "Book the maintenance slot", listName: "To do", status: "TODO" },
  { id: "i3", itemId: "HE-102", title: "Send the training schedule", listName: "Done", status: "DONE", done: true },
  { id: "i4", itemId: "HE-120", title: "Confirm the export licence", listName: "Doing", status: "DOING" },
];
const ITEM: OverlayItem = {
  id: "i1",
  itemId: "HE-115",
  title: "Prepare the helicopter quote",
  description: "Quote the **H145** with the optional rescue hoist.\n\n- Delivery in March\n- Training for two pilots",
  listId: "l2",
  status: "DOING",
  done: false,
  priority: "HIGH",
  start: "2026-10-05",
  due: "2026-10-09",
  dueTime: "14:00",
  dueState: "default",
  repeat: null,
  labelIds: ["lb1"],
  assigneeIds: ["u1", "u2"],
  cover: null,
  watching: true,
  subitems: [
    { id: "s1", itemId: "HE-130", text: "Collect the optional equipment list", done: true },
    { id: "s2", itemId: "HE-131", text: "Agree the payment terms with finance", done: false },
  ],
  attachments: [
    { id: "f1", name: "hangar.png", mime: "image/png", src: svg("steelblue"), size: 482_000, meta: "Added Sep 12" },
    { id: "f2", name: "quote-helicopters-europe.pdf", mime: "application/pdf", size: 248_000, meta: "Added Sep 14" },
  ],
};
const retryDetails = fn();

const meta = {
  title: "Overlay/ItemOverlay",
  component: ItemOverlay,
  args: {
    open: true,
    item: ITEM,
    lists: [{ id: "l1", name: "To do" }, { id: "l2", name: "Doing", statusRole: "DOING" }, { id: "l3", name: "Done" }],
    labels: [{ id: "lb1", name: "Sales", color: "blue" }, { id: "lb2", name: "Customer", color: "teal" }],
    members: [
      { id: "u1", name: "Todoi", color: "var(--label-blue)" },
      { id: "u2", name: "Sam Vale", nickname: "sam", color: "var(--label-teal)" },
    ],
    currentUserId: "u1",
    comments: [
      { id: "c1", author: "Sam Vale", authorId: "u2", color: "var(--label-teal)", meta: "2 hours ago", at: "2026-10-07T08:00:00Z", text: "Booked the hangar for **Thursday**. See HE-116.", reactions: [{ emoji: "👍", count: 1, mine: true, by: ["Todoi"] }] },
      { id: "c2", author: "Todoi", authorId: "u1", color: "var(--label-blue)", meta: "1 hour ago", at: "2026-10-07T09:00:00Z", text: "@sam can you check the delivery dates?", reactions: [] },
    ],
    activity: [
      { id: "a2", author: "Todoi", meta: "90 minutes ago", at: "2026-10-07T08:30:00Z", text: "set the due date to Oct 9" },
      { id: "a1", author: "Sam Vale", meta: "yesterday", at: "2026-10-06T15:00:00Z", text: "moved this Item from To do to Doing" },
    ],
    relations: [{ type: "blocked_by", item: PROJECT_ITEMS[3]! }],
    projectItems: PROJECT_ITEMS,
    today: "2026-10-07",
    onClose: fn(),
    onRename: fn(),
    onMoveToList: fn(),
    onSetStatus: fn(),
    onSetPriority: fn(),
    onSetDates: fn(),
    onSetRepeat: fn(),
    onSetLabels: fn(),
    onSetAssignees: fn(),
    onSetCover: fn(),
    onToggleWatch: fn(),
    onSetDescription: fn(),
    onAddSubitem: fn(),
    onToggleSubitem: fn(),
    onReorderSubitem: fn(),
    onDeleteSubitem: fn(),
    onAddRelation: fn(),
    onRemoveRelation: fn(),
    onOpenItem: fn(),
    onOpenKey: fn(),
    onAddComment: fn(),
    onEditComment: fn(),
    onDeleteComment: fn(),
    onReactComment: fn(),
    onMenuAction: fn(),
    onAddFiles: fn(),
    onAttachmentAction: fn(),
  },
  parameters: { docs: { description: { component: "The assembled item-editing modal on Modal: title (click or E to rename), description, subitems, attachments, relations and the activity thread with the composer; the aside carries list, Status, Priority, Dates, Repeat, Labels, Assignees, Cover, Relations and Watch. Every change is the consumer's callback (ItemOverlayScreen wires them to mutations). Comments, files and links arrive separately: pass detailsState \"loading\" or { error, onRetry } until they do, never an empty thread. ctrl+↵ commits whatever is mid-edit and closes." } } },
} satisfies Meta<typeof ItemOverlay>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  async play({ canvasElement }) {
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "Prepare the helicopter quote" });
    await waitFor(() => expect(dialog).toBeVisible());
    // Focus starts on the title, not on the corner's Copy Item link
    await waitFor(() => expect(within(dialog).getByRole("heading", { level: 2, name: "Prepare the helicopter quote" })).toHaveFocus());
    await expect(within(dialog).getByRole("heading", { level: 2, name: "Prepare the helicopter quote" })).toBeVisible();
    await expect(within(dialog).getByRole("combobox", { name: "Move to List" })).toHaveTextContent(/^List: Doing$/);
    await expect(within(dialog).getByRole("combobox", { name: "Status" })).toHaveTextContent(/^Status Doing$/);
    await expect(within(dialog).getByRole("button", { name: "Watching" })).toHaveAttribute("aria-pressed", "true");
    await expect(within(dialog).getByText("Blocked", { selector: ".td-relations-blocked" })).toBeVisible();
  },
};
/** The Priority field's flag, and each one in its list, wears its level's color (--priority-*), in Minimal too, whose other
 * glyphs here are ink; "No priority" keeps the text's ink. */
export const PriorityFlagColors: Story = {
  async play({ canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "Prepare the helicopter quote" });
    const root = canvasElement.ownerDocument.documentElement;
    /** A token's color, as the browser computes it for a stroke */
    const token = (name: string) => {
      const probe = root.ownerDocument.createElement("i");
      probe.style.color = `var(${name})`;
      dialog.append(probe);
      const { color } = getComputedStyle(probe);
      probe.remove();
      return color;
    };
    const stroke = (el: HTMLElement) => getComputedStyle(el.querySelector("svg")!).stroke;
    const field = within(dialog).getByRole("combobox", { name: "Priority" });
    await expect(stroke(field)).toBe(token("--priority-high"));
    await userEvent.click(field);
    for (const level of ["Urgent", "High", "Medium", "Low"]) await expect(stroke(await page.findByRole("option", { name: level })), level).toBe(token(`--priority-${level.toLowerCase()}`));
    const none = page.getByRole("option", { name: "No priority" });
    await expect(stroke(none)).toBe(getComputedStyle(none.querySelector("svg")!).color);
    await userEvent.keyboard("{Escape}");
  },
};
/** Suggest shortcuts: the window names its keys (the app shell's pill shows them while keyboard focus is in it) — its
 * own on the title, the typing ones in a field, a Comment's in the composer, none inside a picker. */
export const NamesItsKeysForSuggestShortcuts: Story = {
  async play({ canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "Prepare the helicopter quote" });
    const title = within(dialog).getByRole("heading", { level: 2, name: "Prepare the helicopter quote" });
    await waitFor(() => expect(title).toHaveFocus());
    await expect(focusHintFor(title, false)).toBe("overlay-focus");
    await expect(focusHintFor(within(dialog).getByRole("textbox", { name: "Comment" }), false)).toBe("overlay-comment");
    await userEvent.keyboard("e");
    const field = await within(dialog).findByRole("textbox", { name: /title/i });
    await expect(focusHintFor(field)).toBe("overlay-typing");
    await userEvent.keyboard("{Escape}");
    await userEvent.click(within(dialog).getByRole("combobox", { name: "Status" }));
    const option = await page.findByRole("option", { name: /Done/ });
    await expect(focusHintFor(option, false)).toBe(null);
  },
};
// The newest 10 activity rows, the rest behind "See all activity"; a search looks through all of them
export const LongActivity: Story = {
  args: { activity: Array.from({ length: 13 }, (_, i) => ({ id: `a${i}`, author: "Sam Vale", meta: `${i + 1} days ago`, text: `renamed this Item (change ${i + 1})` })) },
  async play({ canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "Prepare the helicopter quote" });
    await expect(within(dialog).getByText("renamed this Item (change 10)")).toBeVisible();
    await expect(within(dialog).queryByText("renamed this Item (change 11)")).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Search activity" }));
    await userEvent.type(within(dialog).getByRole("textbox", { name: "Search activity" }), "change 13");
    await expect(within(dialog).getByText("renamed this Item (change 13)")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await userEvent.click(within(dialog).getByRole("button", { name: "See all activity · 3 more" }));
    await expect(within(dialog).getByText("renamed this Item (change 13)")).toBeVisible();
    await expect(within(dialog).queryByRole("button", { name: /See all activity/ })).not.toBeInTheDocument();
    await expect(within(dialog).getByText("renamed this Item (change 11)").closest(".td-comment")).toHaveFocus();
  },
};
/** The Item's own "added" row says who created it, and stays last, below "See all activity". Its Change picks a person, an
 *  agent or both; unticking everyone saves nothing (AM-35, 2026-12-22) */
export const ChangeCreator: Story = {
  args: {
    activity: [
      ...Array.from({ length: 12 }, (_, i) => ({ id: `a${i}`, author: "Sam Vale", meta: `${i + 1} days ago`, text: `renamed this Item (change ${i + 1})` })),
      { id: "creation", creation: true, author: "Todoi", color: "var(--label-blue)", meta: "Dec 17", text: "added this Item to Doing" },
    ],
    creator: { value: { person: "u1", agent: null }, people: [{ id: "u1", name: "Todoi", color: "var(--label-blue)" }, { id: "u2", name: "Sam Vale", nickname: "sam", color: "var(--label-teal)" }], agents: ["Claude", "Codex", "Cursor", "Copilot"], onChange: fn() },
  },
  async play({ args, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "Prepare the helicopter quote" });
    await expect(within(dialog).getByText("added this Item to Doing")).toBeVisible();
    await expect(within(dialog).getByRole("button", { name: "See all activity · 2 more" })).toBeVisible();
    const change = within(dialog).getByRole("button", { name: "Change who created this Item" });
    await userEvent.click(change);
    const panel = await page.findByRole("dialog", { name: "Created by" });
    const search = within(panel).getByRole("textbox", { name: /Search people and agents/ });
    await waitFor(() => expect(search).toHaveFocus());
    await userEvent.click(within(panel).getByRole("checkbox", { name: "Claude" }));
    await expect(within(panel).getByRole("checkbox", { name: "Claude" })).toBeChecked();
    await userEvent.click(within(panel).getByRole("checkbox", { name: "Todoi" }));
    await userEvent.click(within(panel).getByRole("checkbox", { name: "Claude" }));
    await expect(within(panel).getByRole("status")).toHaveTextContent("Pick a person or an agent.");
    await userEvent.type(search, "Hermes 2{Enter}");
    await expect(within(panel).getByRole("checkbox", { name: "Hermes 2" })).toBeChecked();
    // Saved once, as it closes: the steps on the way there are no answers.
    await expect(args.creator!.onChange).not.toHaveBeenCalled();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(page.queryByRole("dialog", { name: "Created by" })).not.toBeInTheDocument());
    await expect(args.creator!.onChange).toHaveBeenCalledTimes(1);
    await expect(args.creator!.onChange).toHaveBeenCalledWith({ person: null, agent: "Hermes 2" });
    await expect(dialog).toBeVisible();
    await waitFor(() => expect(change).toHaveFocus());
    await userEvent.click(within(dialog).getByRole("button", { name: "See all activity · 2 more" }));
    await expect(within(dialog).getByText("renamed this Item (change 11)").closest(".td-comment")).toHaveFocus();
  },
};
/** Shortened, the timeline stops after its 10th change: a comment older than that waits below "See all activity" with the
 *  older changes, and appears in its place once they show; focus goes to the first row added */
export const LongActivityOldComment: Story = {
  args: {
    activity: Array.from({ length: 13 }, (_, i) => ({ id: `a${i}`, author: "Sam Vale", meta: `${i + 1} days ago`, at: new Date(Date.UTC(2026, 9, 6 - i)).toISOString(), text: `renamed this Item (change ${i + 1})` })),
    comments: [{ id: "old", author: "Sam Vale", authorId: "u2", meta: "11 days ago", at: new Date(Date.UTC(2026, 9, 6 - 10, 12)).toISOString(), text: "An early note", reactions: [] }],
  },
  async play({ canvasElement, userEvent }) {
    const dialog = await within(canvasElement.ownerDocument.body).findByRole("dialog", { name: "Prepare the helicopter quote" });
    await expect(within(dialog).getByText("renamed this Item (change 10)")).toBeVisible();
    await expect(within(dialog).queryByText("An early note")).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "See all activity · 4 more" }));
    const rows = [...dialog.querySelectorAll(".td-comment")].map((el) => el.textContent ?? "");
    const at = (text: string) => rows.findIndex((r) => r.includes(text));
    await expect([at("(change 10)"), at("An early note"), at("(change 11)"), at("(change 13)")]).toEqual([9, 10, 11, 13]);
    await expect(within(dialog).getByText("An early note").closest(".td-comment")).toHaveFocus();
  },
};
export const DetailsLoading: Story = {
  args: { detailsState: "loading", comments: [], relations: [], item: { ...ITEM, attachments: [], watching: false }, onToggleWatch: undefined },
  async play({ canvasElement }) {
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "Prepare the helicopter quote" });
    // The loading region is the busy one (the composer keeps its own quiet "Sending…" region)
    const status = within(dialog).getByRole("status", { busy: true });
    await expect(status).toHaveAttribute("aria-busy", "true");
    await expect(status).toHaveTextContent("Loading Comments, files and links");
  },
};
export const DetailsError: Story = {
  args: { detailsState: { error: "The server didn't answer.", onRetry: retryDetails }, comments: [], relations: [], item: { ...ITEM, attachments: [], watching: false }, onToggleWatch: undefined },
  async play({ canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "Prepare the helicopter quote" });
    await expect(within(dialog).getByRole("alert")).toHaveTextContent("Couldn't load Comments, files and links. The server didn't answer.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Retry" }));
    await expect(retryDetails).toHaveBeenCalledOnce();
  },
};
export const RenameTitle: Story = {
  async play({ args, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "Prepare the helicopter quote" });
    await userEvent.click(within(dialog).getByRole("heading", { level: 2 }));
    const field = within(dialog).getByRole("textbox", { name: "Item title" });
    await expect(field).toHaveFocus();
    await userEvent.clear(field);
    await userEvent.type(field, "Prepare the H145 quote{Enter}");
    await expect(args.onRename).toHaveBeenCalledWith("Prepare the H145 quote");
  },
};
/** The key copies itself, as on a card: its glyph shows beside it on hover and turns into a check, and the key stays put. */
export const CopyKey: Story = {
  async play({ canvasElement, userEvent }) {
    const write = spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "Prepare the helicopter quote" });
    await waitFor(() => expect(dialog).toBeVisible());
    const key = within(dialog).getByRole("button", { name: "Copy HE-115" });
    const glyph = key.querySelector<HTMLElement>(".td-modal-key-icon")!;
    const textX = () => {
      const range = document.createRange();
      range.selectNodeContents(key.lastChild!);
      return range.getBoundingClientRect().x;
    };
    await expect(glyph).not.toBeVisible();
    const x = textX();
    await userEvent.click(key);
    await expect(write).toHaveBeenCalledWith("HE-115");
    await waitFor(() => expect(key).toHaveClass("is-copied"));
    await expect(glyph).toBeVisible();
    await expect(key).toHaveTextContent(/^HE-115$/);
    await expect(textX()).toBe(x);
    write.mockRestore();
  },
};
export const MenuAndClose: Story = {
  async play({ args, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "Prepare the helicopter quote" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Item options" }));
    await userEvent.click(await page.findByRole("menuitem", { name: "Archive" }));
    await expect(args.onMenuAction).toHaveBeenCalledWith("archive");
    await waitFor(() => expect(page.queryByRole("menu")).not.toBeInTheDocument());
    await userEvent.keyboard("{Escape}");
    await expect(args.onClose).toHaveBeenCalled();
  },
};
export const SendComment: Story = {
  async play({ args, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "Prepare the helicopter quote" });
    const sams = within(dialog).getByText(/Booked the hangar/).closest<HTMLElement>(".td-comment")!;
    await userEvent.click(within(sams).getByRole("button", { name: "Reply" }));
    const composer = within(dialog).getByRole("textbox", { name: "Comment" });
    await expect(composer).toHaveValue("@sam ");
    await expect(within(dialog).getByText("Replying to")).toBeVisible();
    await userEvent.type(composer, "the hangar works.{Enter}");
    await expect(args.onAddComment).toHaveBeenCalledWith("@sam the hangar works.", "c1");
    await waitFor(() => expect(composer).toHaveValue(""));
  },
};
/** Another listener on the page hears each key first and has the page drawn again (in the app, ShortcutHint) */
function RedrawnOnKeys(args: ItemOverlayProps) {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useLayoutEffect(() => {
    const onKey = () => flushSync(redraw);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("keydown", onKey);
    };
  }, []);
  return <ItemOverlay {...args} />;
}
/** The window takes its keys also when it is drawn again while one is on its way: none is lost. */
export const KeysWhileRedrawn: Story = {
  render: (args) => <RedrawnOnKeys {...args} />,
  async play({ canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "Prepare the helicopter quote" });
    await waitFor(() => expect(within(dialog).getByRole("heading", { level: 2, name: "Prepare the helicopter quote" })).toHaveFocus());
    await userEvent.keyboard("e");
    await expect(await within(dialog).findByRole("textbox", { name: /title/i })).toHaveFocus();
  },
};
/** ctrl+↵ too: it sends the Comment and closes the Item. */
export const SaveAndCloseWhileRedrawn: Story = {
  render: (args) => <RedrawnOnKeys {...args} />,
  async play({ args, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "Prepare the helicopter quote" });
    await userEvent.type(within(dialog).getByRole("textbox", { name: "Comment" }), "The hangar works.");
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await expect(args.onAddComment).toHaveBeenCalledWith("The hangar works.", undefined);
    await waitFor(() => expect(args.onClose).toHaveBeenCalledOnce());
  },
};
/** One timeline, newest first under the composer: comments and changes interleave by time */
export const ActivityNewestFirst: Story = {
  async play({ canvasElement }) {
    const dialog = await within(canvasElement.ownerDocument.body).findByRole("dialog", { name: "Prepare the helicopter quote" });
    const rows = [...dialog.querySelectorAll(".td-comment")].map((el) => el.textContent ?? "");
    const at = (text: string) => rows.findIndex((r) => r.includes(text));
    await expect([at("delivery dates"), at("due date to Oct 9"), at("Booked the hangar"), at("from To do to Doing")]).toEqual([0, 1, 2, 3]);
  },
};
export const DarkCover: Story = {
  args: { item: { ...ITEM, cover: { color: "var(--chrome-topbar)" } } },
};
export const ImageCover: Story = {
  args: { item: { ...ITEM, cover: { src: ITEM.attachments![0]!.src, attachmentId: "f1" }, attachments: [{ ...ITEM.attachments![0]!, isCover: true }, ITEM.attachments![1]!] } },
};
export const InboxItem: Story = {
  args: { inbox: true, onMoveToProject: fn(), projects: [{ id: "p1", name: "Helicopters Europe", lists: [{ id: "l1", name: "To do" }] }], item: { ...ITEM, labelIds: [], assigneeIds: [], subitems: [], attachments: [] }, relations: [], comments: [], activity: [] },
  async play({ args, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "Prepare the helicopter quote" });
    await expect(within(dialog).queryByRole("combobox", { name: "Move to List" })).not.toBeInTheDocument();
    // The aside button opens the ProjectPicker in a popover beside it, not a dialog over the overlay
    await userEvent.click(within(dialog).getByRole("button", { name: "Move to Project…" }));
    const picker = await page.findByRole("dialog", { name: "Move to Project" });
    await waitFor(() => expect(within(picker).getByRole("combobox", { name: "Search Projects…" })).toHaveFocus());
    await userEvent.click(within(picker).getByRole("option", { name: /Helicopters Europe/ }));
    await userEvent.click(within(picker).getByRole("option", { name: "To do" }));
    await expect(args.onMoveToProject).toHaveBeenCalledWith(args.projects![0], { id: "l1", name: "To do" });
    await waitFor(() => expect(page.queryByRole("dialog", { name: "Move to Project" })).not.toBeInTheDocument());
  },
};
/** A notification leads with the Item it is about */
export const InboxNotification: Story = {
  args: { ...InboxItem.args, item: { ...ITEM, title: "Sam Vale mentioned you on MP-112: Pricing page", description: "> Can you check the prices?", labelIds: [], assigneeIds: [], subitems: [], attachments: [] }, about: { label: "Open MP-112", onOpen: fn() } },
  async play({ args, canvasElement, userEvent }) {
    const dialog = await within(canvasElement.ownerDocument.body).findByRole("dialog", { name: /mentioned you on MP-112/ });
    const open = within(dialog).getByRole("button", { name: "Open MP-112" });
    await expect(open.compareDocumentPosition(within(dialog).getByRole("button", { name: "Move to Project…" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await userEvent.click(open);
    await expect(args.about!.onOpen).toHaveBeenCalledOnce();
  },
};
/** ⋯ › Move to Project… / Copy to Project… drill into the ProjectPicker inside the same menu. */
export const MoveToProjectDrill: Story = {
  args: { onMoveToProject: fn(), onCopyToProject: fn(), projects: [{ id: "p1", name: "Hangar renovation", lists: [{ id: "h1", name: "Backlog" }] }] },
  async play({ args, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "Prepare the helicopter quote" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Item options" }));
    const menu = await page.findByRole("menu", { name: "Item options" });
    await userEvent.click(within(menu).getByRole("menuitem", { name: "Copy to Project…" }));
    const search = within(menu).getByRole("combobox", { name: "Search Projects…" });
    await waitFor(() => expect(search).toHaveFocus());
    await expect(page.queryByRole("dialog", { name: "Copy to Project" })).not.toBeInTheDocument();
    // Esc steps back to the menu's rows; the overlay stays open
    await userEvent.keyboard("{Escape}");
    // (waitFor: the menu may still be fading in)
    const moveRow = await within(menu).findByRole("menuitem", { name: "Move to Project…" });
    await waitFor(() => expect(moveRow).toBeVisible());
    await expect(args.onClose).not.toHaveBeenCalled();
    await userEvent.click(within(menu).getByRole("menuitem", { name: "Move to Project…" }));
    await userEvent.click(await within(menu).findByRole("option", { name: /Hangar renovation/ }));
    await expect(within(menu).getByText("Move to Hangar renovation")).toBeVisible();
    await userEvent.click(within(menu).getByRole("option", { name: "Backlog" }));
    await expect(args.onMoveToProject).toHaveBeenCalledWith(args.projects![0], { id: "h1", name: "Backlog" });
    await expect(args.onCopyToProject).not.toHaveBeenCalled();
    await waitFor(() => expect(page.queryByRole("menu")).not.toBeInTheDocument());
  },
};
/** ⋯ › Make Subitem of… drills into the Item picker inside the same menu; Esc steps back. */
export const MakeSubitemDrill: Story = {
  args: { onMakeSubitemOf: fn(), item: { ...ITEM, subitems: [] } },
  async play({ args, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "Prepare the helicopter quote" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Item options" }));
    const menu = await page.findByRole("menu", { name: "Item options" });
    await userEvent.click(within(menu).getByRole("menuitem", { name: "Make Subitem of…" }));
    const search = within(menu).getByRole("combobox", { name: "Search Items…" });
    await waitFor(() => expect(search).toHaveFocus());
    await waitFor(() => expect(within(menu).getByText("This Item moves under the picked Item as a Subitem; its key stays.")).toBeVisible());
    // The item itself is not a candidate
    await expect(within(menu).queryByRole("option", { name: /HE-115/ })).not.toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await within(menu).findByRole("menuitem", { name: "Duplicate" });
    await expect(args.onClose).not.toHaveBeenCalled();
    // → on the drill row opens it again
    within(menu).getByRole("menuitem", { name: "Make Subitem of…" }).focus();
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.click(await within(menu).findByRole("option", { name: /HE-120/ }));
    await expect(args.onMakeSubitemOf).toHaveBeenCalledWith(PROJECT_ITEMS[3]);
    await waitFor(() => expect(page.queryByRole("menu")).not.toBeInTheDocument());
  },
};
/** An item with subitems can't become one: the row is disabled with "has Subitems" (the main menu widens for it). */
export const MakeSubitemBlocked: Story = {
  args: { onMakeSubitemOf: fn() },
  async play({ canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "Prepare the helicopter quote" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Item options" }));
    const row = await page.findByRole("menuitem", { name: /Make Subitem of…/ });
    await expect(row).toHaveAttribute("aria-disabled", "true");
    await expect(row).toHaveTextContent("has Subitems");
  },
};
/** A Subitem's own ⋯ has its checklist row's words: Convert to Item, and Move to another Item… in Make Subitem of…'s
 * place, whose picker leaves out the Item it is under. */
export const SubitemMenu: Story = {
  args: { onMakeSubitemOf: fn(), onConvertToItem: fn(), item: { ...ITEM, parentId: PROJECT_ITEMS[3]!.id, subitems: [] } },
  async play({ args, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "Prepare the helicopter quote" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Item options" }));
    let menu = await page.findByRole("menu", { name: "Item options" });
    await expect(within(menu).queryByRole("menuitem", { name: "Make Subitem of…" })).not.toBeInTheDocument();
    await userEvent.click(within(menu).getByRole("menuitem", { name: "Move to another Item…" }));
    await waitFor(() => expect(within(menu).getByText("Move to another Item")).toBeVisible());
    await expect(within(menu).queryByRole("option", { name: /HE-120/ })).not.toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await userEvent.click(await within(menu).findByRole("menuitem", { name: "Convert to Item" }));
    await expect(args.onConvertToItem).toHaveBeenCalledOnce();
    await waitFor(() => expect(page.queryByRole("menu")).not.toBeInTheDocument());
    // Left open for the look of the menu
    await userEvent.click(within(dialog).getByRole("button", { name: "Item options" }));
    menu = await page.findByRole("menu", { name: "Item options" });
    await waitFor(() => expect(within(menu).getByRole("menuitem", { name: "Convert to Item" })).toBeVisible());
  },
};
/** "Status follows List" on, the Item's Status set by its list: no Status field, even with a list that has no role
 * ("Ideas"). The List field stands for both (its name says the Status) and moves the Item. */
export const StatusFollowsList: Story = {
  args: { linkStatuses: true, lists: [{ id: "l1", name: "To do", statusRole: "TODO" }, { id: "l2", name: "Doing", statusRole: "DOING" }, { id: "l3", name: "Ideas" }] },
  async play({ args, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "Prepare the helicopter quote" });
    const list = within(dialog).getByRole("combobox", { name: "Move to List. Sets Status, now Doing" });
    await expect(list).toHaveTextContent(/^List: Doing$/);
    await expect(within(dialog).queryByRole("combobox", { name: /^(Status|No status)/ })).not.toBeInTheDocument();
    await userEvent.click(list);
    await userEvent.click(await page.findByRole("option", { name: "To do" }));
    await expect(args.onMoveToList).toHaveBeenCalledWith("l1");
    await expect(args.onSetStatus).not.toHaveBeenCalled();
  },
};
/** "New List" under the List picker's last List: the row turns into a name field in place; Escape
 * steps back to the row and then closes the picker, never the Item; ↵ hands the name over and the picker closes. */
export const NewList: Story = {
  args: { onCreateList: fn() },
  async play({ args, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "Prepare the helicopter quote" });
    await userEvent.click(within(dialog).getByRole("combobox", { name: "Move to List" }));
    await userEvent.click(await page.findByRole("button", { name: "New List" }));
    await waitFor(() => expect(page.getByRole("textbox", { name: "New List" })).toHaveFocus());
    await userEvent.keyboard("Research{Escape}");
    await waitFor(() => expect(page.getByRole("button", { name: "New List" })).toHaveFocus());
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(page.queryByRole("button", { name: "New List" })).not.toBeInTheDocument());
    await expect(page.getByRole("dialog", { name: "Prepare the helicopter quote" })).toBeInTheDocument();
    await expect(args.onCreateList).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole("combobox", { name: "Move to List" }));
    await userEvent.click(await page.findByRole("button", { name: "New List" }));
    await userEvent.keyboard("Research{Enter}");
    await expect(args.onCreateList).toHaveBeenCalledTimes(1);
    await expect(args.onCreateList).toHaveBeenCalledWith("Research");
    await expect(args.onMoveToList).not.toHaveBeenCalled();
    await waitFor(() => expect(page.queryByRole("button", { name: "New List" })).not.toBeInTheDocument());
  },
};
/** Without onCreateList (a Viewer, a nonmember of a Shared or Public Project) the picker has no New List row */
export const NewListNotOffered: Story = {
  async play({ canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "Prepare the helicopter quote" });
    await userEvent.click(within(dialog).getByRole("combobox", { name: "Move to List" }));
    await expect(await page.findByRole("option", { name: "To do" })).toBeInTheDocument();
    await expect(page.queryByRole("button", { name: "New List" })).not.toBeInTheDocument();
  },
};
/** In a list without a role the Status field shows and is editable, whatever the other lists have. */
export const StatusFollowsListNoRole: Story = {
  args: { linkStatuses: true, item: { ...ITEM, listId: "l3" }, lists: [{ id: "l1", name: "To do", statusRole: "TODO" }, { id: "l2", name: "Doing", statusRole: "DOING" }, { id: "l3", name: "Ideas" }] },
  async play({ canvasElement }) {
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "Prepare the helicopter quote" });
    await expect(within(dialog).getByRole("combobox", { name: "Move to List" })).toHaveTextContent(/^List: Ideas$/);
    await expect(within(dialog).getByRole("combobox", { name: "Status" })).toBeInTheDocument();
  },
};
/** A Status that differs from the List's role (here None in the Doing list) stays editable, and a pick never moves the Item. */
export const StatusFollowsListDiffers: Story = {
  args: { linkStatuses: true, item: { ...ITEM, status: null }, lists: [{ id: "l1", name: "To do", statusRole: "TODO" }, { id: "l2", name: "Doing", statusRole: "DOING" }, { id: "l3", name: "Done", statusRole: "DONE" }] },
  async play({ args, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "Prepare the helicopter quote" });
    // No Status assigned: the field reads "No status", and so does the picker's first option
    await expect(within(dialog).getByRole("combobox", { name: "Status" })).toHaveTextContent(/^No status$/);
    await userEvent.click(within(dialog).getByRole("combobox", { name: "Status" }));
    await expect(await page.findByRole("option", { name: "No status" })).toBeInTheDocument();
    await userEvent.click(await page.findByRole("option", { name: "Done" }));
    await expect(args.onSetStatus).toHaveBeenCalledWith("DONE");
    await expect(args.onMoveToList).not.toHaveBeenCalled();
  },
};


// ── Phone sheet: the fields fold into one Details line above the description ──────────────────────
/** A rich Item: its List, a Status of its own, High, an overdue due date with a time, a weekly repeat, 3 labels, 2 assignees */
const RICH: OverlayItem = { ...ITEM, status: "TODO", start: null, due: "2026-10-05", dueTime: "14:00", dueState: "overdue", repeat: { freq: "weekly", byWeekday: [1] }, labelIds: ["lb1", "lb2", "lb3"] };
const RICH_VALUES = "List: Doing; Status: To-do; Priority: High; Overdue: Oct 5 · 14:00; Repeat: Weekly on Mon; Labels: Sales, Customer, Rescue hoist; Assignees: Todoi, Sam Vale";
const PHONE_LABELS = [...meta.args.labels, { id: "lb3", name: "Rescue hoist", color: "orange" }];
const PHONE = { viewport: { value: "phone", isRotated: false } };
/** 606px: a phone held sideways, or a narrow window (the tester's screenshot); 320px: the narrowest phone */
const PHONE_WIDE = { viewport: { value: "phoneWide", isRotated: false } };
const PHONE_SMALL = { viewport: { value: "phoneSmall", isRotated: false } };
const phoneSizes = { viewport: { options: { phoneWide: { name: "Phone, wide", styles: { width: "606px", height: "800px" }, type: "mobile" }, phoneSmall: { name: "Phone, small", styles: { width: "320px", height: "640px" }, type: "mobile" } } } };
/** The line's order; a chip that has left keeps the others in it */
const CHIP_ORDER = ["list", "project", "status", "priority", "dates", "repeat", "labels", "assignees"];

/** The sheet's Details line, its disclosure and the field grid that controls */
async function sheetDetails(canvasElement: HTMLElement, title: string | RegExp = "Prepare the helicopter quote") {
  const doc = canvasElement.ownerDocument;
  const dialog = await within(doc.body).findByRole("dialog", { name: title });
  const toggle = await within(dialog).findByRole("button", { name: "Details" });
  const fields = doc.getElementById(toggle.getAttribute("aria-controls") ?? "");
  const line = toggle.closest<HTMLElement>(".td-details-line");
  if (!fields || !line) throw new Error("The Details disclosure controls no field grid");
  return { dialog, toggle, fields, line };
}
/** The line's chips (its measuring row holds unseen copies) */
const chipsOf = (line: HTMLElement) => [...line.querySelectorAll<HTMLElement>(":scope > .td-details-chip")];
const chipNames = (line: HTMLElement) => chipsOf(line).map((c) => c.querySelector(".td-sr-only")?.textContent);
/** One line, 48px tall: each chip whole, left of the disclosure, in the line's order; the values left out counted in "+n" */
async function expectFitted(line: HTMLElement, optional: number) {
  const box = line.getBoundingClientRect();
  await expect(box.height).toBe(48);
  const toggle = line.querySelector<HTMLElement>("button.td-details-toggle")!.getBoundingClientRect();
  const chips = chipsOf(line);
  for (const chip of chips) {
    const r = chip.getBoundingClientRect();
    await expect(r.left >= box.left - 0.5 && r.right <= toggle.left + 0.5 && r.top >= box.top && r.bottom <= box.bottom).toBe(true);
  }
  const order = chips.map((c) => CHIP_ORDER.indexOf(c.dataset.chip ?? ""));
  await expect(order).toEqual([...order].sort((a, b) => a - b));
  // Status, Priority and Repeat count one each, every label one
  const shown = chips.filter((c) => ["status", "priority", "repeat"].includes(c.dataset.chip ?? "")).length + line.querySelectorAll(":scope > .td-details-chip .td-label").length;
  const more = line.querySelector("button .td-details-more");
  await expect(more?.textContent ?? "").toBe(optional > shown ? `+${optional - shown}` : "");
  // Filled greedily: nothing left out (the date's time, a value, the next label) fits in the room that is left, the
  // "+n" it would end included. The natural widths come from the line's own measuring row.
  if (line.querySelector('[data-chip="list"][data-squeeze]')) return;
  const row = line.querySelector<HTMLElement>(".td-details-measure-row")!;
  const w = (k: string) => row.querySelector(`[data-measure="${k}"]`)?.getBoundingClientRect().width ?? 0;
  const room = toggle.left - (chips.at(-1)?.getBoundingClientRect().right ?? box.left);
  const has = (k: string) => chips.some((c) => c.dataset.chip === k);
  const labelsShown = line.querySelectorAll(":scope > .td-details-chip .td-label").length;
  const labelsAll = row.querySelectorAll('[data-measure^="labels-"]').length;
  const leftOut: number[] = [];
  for (const k of ["status", "priority", "repeat"]) if (row.querySelector(`[data-measure="${k}"]`) && !has(k)) leftOut.push(w(k));
  if (labelsShown < labelsAll) leftOut.push(w(`labels-${labelsShown + 1}`) - (labelsShown ? w(`labels-${labelsShown}`) : 0));
  const lastOne = optional - shown === 1 ? w("toggle-more") - w("toggle") : 0;
  for (const width of leftOut) await expect(width).toBeGreaterThan(room + lastOne - 0.5);
  const dateText = line.querySelector('[data-chip="dates"] .td-meta-text')?.textContent;
  if (dateText && dateText === row.querySelector('[data-measure="date-short"] .td-meta-text')?.textContent && dateText !== row.querySelector('[data-measure="date"] .td-meta-text')?.textContent) await expect(w("date") - w("date-short")).toBeGreaterThan(room - 0.5);
}

/** Phone: the title, then the Details line, then the description. Each chip opens its own field; the disclosure (the
 * chevron, named Details) opens them all, and its description lists every value, the ones the line left out too. */
export const PhoneSummary: Story = {
  globals: PHONE,
  args: { item: RICH, labels: PHONE_LABELS },
  async play({ canvasElement, userEvent }) {
    const { dialog, toggle, fields, line } = await sheetDetails(canvasElement);
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(toggle).toHaveAccessibleDescription(RICH_VALUES);
    await expect(fields).not.toBeVisible();
    // List, the date and the assignees always stay, then what fits ("Doing · High · Oct 5 · 14:00 · faces · +5" in
    // Rounded at 390); each chip is named "<Field>: <value>"
    await expect(within(line).getByRole("button", { name: "List: Doing" })).toBeVisible();
    await expect(within(line).getByRole("button", { name: "Overdue: Oct 5 · 14:00" })).toBeVisible();
    await expect(within(line).getByRole("button", { name: "Assignees: Todoi, Sam Vale" })).toBeVisible();
    await expectFitted(line, 6);
    // The content leads: the description starts in the top half of a 390×844 screen
    const description = dialog.querySelector(".td-overlay-description")!;
    await expect(description.getBoundingClientRect().top).toBeLessThan(canvasElement.ownerDocument.defaultView!.innerHeight / 2);
    // The line's empty part toggles too (a pointer's convenience; the disclosure is the keyboard's way)
    await userEvent.click(line);
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(fields).toBeVisible();
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(fields).not.toBeVisible();
  },
};
/** Open, the line is a plain header: "Details" and the chevron, no values repeated; the fields' glyphs share its column,
 * and the due date (with its time and year) takes the grid's whole width */
export const PhoneSummaryOpen: Story = {
  globals: PHONE,
  args: { item: RICH, labels: PHONE_LABELS },
  async play({ canvasElement, userEvent }) {
    const { toggle, fields, line } = await sheetDetails(canvasElement);
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(toggle).toHaveFocus();
    await expect(chipsOf(line)).toHaveLength(0);
    await expect(line).toHaveTextContent(/^Details$/);
    await expect(fields).toBeVisible();
    await expect(within(fields).getByRole("combobox", { name: "Status" })).toHaveTextContent(/^Status To-do$/);
    const header = line.querySelector(".td-details-toggle-label")!.getBoundingClientRect();
    const glyph = within(fields).getByRole("combobox", { name: "Move to List" }).querySelector("svg")!.getBoundingClientRect();
    await expect(Math.abs(glyph.left - header.left)).toBeLessThanOrEqual(1);
    const dates = within(fields).getByRole("button", { name: /^Dates: / });
    await expect(dates).toHaveTextContent("Oct 5, 2026 · 14:00");
    await expect(dates.getBoundingClientRect().width).toBeGreaterThan(fields.getBoundingClientRect().width * 0.9);
  },
};
/** The picker a chip opens: a bottom sheet across the screen, over the folded line */
async function expectSheet(picker: HTMLElement) {
  const win = picker.ownerDocument.defaultView!;
  // (waitFor: the sheet is still rising)
  await waitFor(() => expect(Math.round(picker.getBoundingClientRect().bottom)).toBe(win.innerHeight));
  await expect(picker).toHaveAttribute("data-sheet", "true");
  const box = picker.getBoundingClientRect();
  await expect(box.left).toBe(0);
  await expect(box.width).toBe(win.innerWidth);
}
/** Focus that stays put: still there two frames on, after the dialog's own focus rescue would have run */
async function expectFocusStays(el: HTMLElement) {
  await waitFor(() => expect(el).toHaveFocus());
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  await expect(el).toHaveFocus();
}
/** A shortcut for a field's picker (L: Labels) opens it over the folded line: the fields stay folded, and focus goes
 * back where it was when the picker closes */
export const PhoneShortcutOpensPicker: Story = {
  globals: PHONE,
  args: { item: RICH, labels: PHONE_LABELS },
  async play({ canvasElement, userEvent }) {
    const { toggle, fields } = await sheetDetails(canvasElement);
    toggle.focus();
    await userEvent.keyboard("l");
    const picker = await within(canvasElement.ownerDocument.body).findByRole("dialog", { name: "Labels" });
    await expectSheet(picker);
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(fields).not.toBeVisible();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(picker).not.toBeInTheDocument());
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expectFocusStays(toggle);
  },
};
/** The caller steps to the next Item (J) and closes and reopens the overlay, as ItemOverlayScreen does */
function SteppingOverlay(args: ItemOverlayProps) {
  const [open, setOpen] = useState(true);
  const [item, setItem] = useState(args.item);
  const next: OverlayItem = { ...args.item, id: "i2", title: "Book the hangar for the delivery" };
  return (
    <>
      <Button onClick={() => setOpen(true)}>Open Item</Button>
      <ItemOverlay {...args} open={open} item={item} onClose={() => setOpen(false)} onStep={() => setItem((it) => (it.id === next.id ? args.item : next))} onSetPriority={(priority) => setItem((it) => ({ ...it, priority }))} />
    </>
  );
}
/** A chip opens its own field's picker: a bottom sheet across the screen, the fields still folded. The pick closes it,
 * and focus is back on the chip, which shows the new value. The fields, opened, stay open for this Item only: the next
 * one (J), or this overlay opened again, starts folded. */
export const PhoneChipOpensField: Story = {
  globals: PHONE_WIDE,
  parameters: phoneSizes,
  args: { item: RICH, labels: PHONE_LABELS },
  render: (args) => <SteppingOverlay {...args} />,
  async play({ canvasElement, userEvent }) {
    const { dialog, toggle, fields, line } = await sheetDetails(canvasElement);
    const descriptionTop = dialog.querySelector(".td-overlay-description")!.getBoundingClientRect().top;
    await userEvent.click(within(line).getByRole("button", { name: "Priority: High" }));
    const body = within(canvasElement.ownerDocument.body);
    const urgent = await body.findByRole("option", { name: "Urgent" });
    const picker = urgent.closest<HTMLElement>(".td-popover")!;
    await expectSheet(picker);
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(fields).not.toBeVisible();
    // (hidden: the open sheet makes the rest of the screen inert) The field's own trigger stays closed
    await expect(within(fields).getByRole("combobox", { name: "Priority", hidden: true })).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(urgent);
    await waitFor(() => expect(picker).not.toBeInTheDocument());
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(dialog.querySelector(".td-overlay-description")!.getBoundingClientRect().top).toBe(descriptionTop);
    await expectFocusStays(within(line).getByRole("button", { name: "Priority: Urgent" }));
    await expectFitted(line, 6);
    // Escape closes it the same way, the Item staying open, even pressed before the sheet has taken focus
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(body.getByRole("option", { name: "Urgent" })).toBeVisible());
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(body.queryByRole("option", { name: "Urgent" })).not.toBeInTheDocument());
    await expectFocusStays(within(line).getByRole("button", { name: "Priority: Urgent" }));
    // Opened, the fields stay open for this Item only. J: the next Item opens folded
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await userEvent.keyboard("j");
    const next = await sheetDetails(canvasElement, "Book the hangar for the delivery");
    await expect(next.toggle).toHaveAttribute("aria-expanded", "false");
    // Opened, closed and opened again: folded
    await userEvent.click(next.toggle);
    await expect(next.toggle).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(within(next.dialog).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(within(canvasElement.ownerDocument.body).queryByRole("dialog")).not.toBeInTheDocument());
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Open Item" }));
    const again = await sheetDetails(canvasElement, "Book the hangar for the delivery");
    await expect(again.toggle).toHaveAttribute("aria-expanded", "false");
  },
};
/** 320px: List, the date and the assignees stay, what else fits joins them, the rest leaves whole (out of the DOM, so
 * out of the Tab order) and "+n" counts it; a press on "+n" opens the fields */
export const PhoneSmallMore: Story = {
  globals: PHONE_SMALL,
  parameters: phoneSizes,
  args: { item: RICH, labels: PHONE_LABELS },
  async play({ canvasElement, userEvent }) {
    const { toggle, line } = await sheetDetails(canvasElement);
    await expectFitted(line, 6);
    await expect(chipsOf(line).map((c) => c.dataset.chip)).toEqual(expect.arrayContaining(["list", "dates", "assignees"]));
    await expect(line.querySelector("button .td-details-more")).toBeVisible();
    await expect(toggle).toHaveAccessibleDescription(RICH_VALUES);
    await userEvent.click(line.querySelector<HTMLElement>("button .td-details-more")!);
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
  },
};
/** 606px wide: more of the line fits, in the same order */
export const PhoneWideSummary: Story = {
  globals: PHONE_WIDE,
  parameters: phoneSizes,
  args: { item: RICH, labels: PHONE_LABELS },
  async play({ canvasElement }) {
    const { line } = await sheetDetails(canvasElement);
    await expectFitted(line, 6);
    await expect(chipsOf(line).length).toBeGreaterThan(3);
  },
};
/** An Inbox Item leads with "Inbox", which opens Move to Project over the folded line; a notification's link stays
 * above the line */
export const PhoneInbox: Story = {
  globals: PHONE,
  args: { ...InboxNotification.args, item: { ...ITEM, title: "Prepare the helicopter quote", priority: "LOW", due: "2026-10-09", dueTime: null, start: null, dueState: "default", labelIds: [], assigneeIds: [], subitems: [], attachments: [] } },
  async play({ canvasElement, userEvent }) {
    const { dialog, toggle, line } = await sheetDetails(canvasElement);
    await expect(chipNames(line)).toEqual(["Inbox", "Status: Doing", "Priority: Low", "Due: Oct 9"]);
    await expect(within(line).getByRole("button", { name: "Status: Doing" })).toHaveTextContent("Status Doing");
    const about = within(dialog).getByRole("button", { name: "Open MP-112" });
    await expect(about).toBeVisible();
    await expect(about.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await expectFitted(line, 2);
    await userEvent.click(within(line).getByRole("button", { name: "Inbox" }));
    const picker = await within(canvasElement.ownerDocument.body).findByRole("dialog", { name: "Move to Project" });
    await expectSheet(picker);
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(picker).not.toBeInTheDocument());
    await expectFocusStays(within(line).getByRole("button", { name: "Inbox" }));
  },
};
/** Only a List set: the line shows just that, no placeholders and no "+n" */
export const PhoneSparse: Story = {
  globals: PHONE,
  args: { item: { ...ITEM, status: null, priority: null, start: null, due: null, dueTime: null, dueState: "default", repeat: null, labelIds: [], assigneeIds: [] } },
  async play({ canvasElement }) {
    const { toggle, line } = await sheetDetails(canvasElement);
    // Dates keeps a chip with no date set: a first date is one tap away; the description lists values only
    await expect(chipNames(line)).toEqual(["List: Doing", "Dates"]);
    await expect(line.querySelector('[data-chip="dates"]')).toHaveAttribute("data-empty", "true");
    await expect(toggle).toHaveAccessibleDescription("List: Doing");
    await expectFitted(line, 0);
  },
};
