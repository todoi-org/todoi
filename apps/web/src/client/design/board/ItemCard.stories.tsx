import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor, within } from "storybook/test";

import { MakeSubitemDrill } from "../core/ItemPicker";
import { ProjectPicker } from "../core/ProjectPicker";
import { SAMPLE_COVERS } from "../covers";
import { ItemCard } from "./ItemCard";

const meta = {
  title: "Board/ItemCard",
  component: ItemCard,
  decorators: [(Story) => <div role="list" aria-label="Board Items" style={{ maxWidth: 340 }}><Story /></div>],
  args: { title: "Prepare the helicopter quote", itemId: "HE-115", onClick: fn(), onMenuAction: fn() },
  parameters: { docs: { description: { component: "A board list item with optional cover, labels, due date, progress, and assignees. Wrap cards in a named list. onClick opens the Item; onMenuAction delegates changes to application logic." } } },
} satisfies Meta<typeof ItemCard>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Basic: Story = {};
export const Detailed: Story = {
  args: { labels: [{ color: "var(--label-blue)", text: "Sales" }], due: "12 Sep", dueState: "overdue", priority: "High", badges: { description: true, checklist: { done: 2, total: 6 }, attachments: 3 }, assignees: ["Todoi", "Sam Vale"] },
};
/** An unsaved description or comment waits for the Item. */
export const WithDraft: Story = {
  args: { badges: { draft: true } },
  async play({ canvas }) {
    await expect(canvas.getByTitle("Unsaved draft")).toHaveTextContent("Unsaved draft");
  },
};
export const Completed: Story = { args: { done: true, badges: { checklist: { done: 6, total: 6 } } } };
/** Closed as Canceled: a gray cross where a completed card shows the green check */
export const Canceled: Story = { args: { done: true, canceled: true } };
/** Blocked by an open Item: the red ban before the due date, its hint naming the blocker. Minimal sets the word "Blocked" in red. */
export const Blocked: Story = {
  args: { title: "Renew the airworthiness certificate", itemId: "HE-120", labels: [{ color: "var(--label-red)", text: "Compliance" }], blocked: "Blocked by HE-115 · Prepare the helicopter quote", due: "Oct 14", priority: "Urgent" },
  async play({ canvas, canvasElement }) {
    const badge = canvas.getByRole("img", { name: "Blocked by HE-115 · Prepare the helicopter quote" });
    // Before the due date, among the card's badges
    await expect(badge.compareDocumentPosition(canvasElement.querySelector(".td-due")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  },
};
/** Several open blockers are counted. */
export const BlockedBySeveral: Story = { args: { blocked: "Blocked by 2 items", due: "Oct 14" } };
/** The key never sits over the title's words: beside or below them, and never above the title's last line. */
const keyClearOfTitle: Story["play"] = async ({ canvas }) => {
  await Promise.all([...document.fonts].map((face) => face.load().catch(() => undefined)));
  const card = canvas.getByRole("listitem");
  const key = card.querySelector(".td-card-id")!.getBoundingClientRect();
  const words = document.createRange();
  words.selectNodeContents(card.querySelector(".td-card-title > span")!);
  const lines = [...words.getClientRects()].filter((line) => line.width > 0);
  for (const line of lines) await expect(line.right <= key.left || line.bottom <= key.top + 2 || line.top >= key.bottom - 2, "a line of the title runs under the key").toBe(true);
  await expect(key.bottom).toBeGreaterThan(lines.at(-1)!.top);
};
/** Titles from todo.md or an import: `code` reads as code and a web link as its text; clicking the link doesn't open the Item */
export const TitleMarks: Story = {
  args: { title: "Move `site/` to the [new host](https://example.com/docs), see [notes](docs/notes.md)" },
  async play({ args, canvas, userEvent }) {
    await expect(canvas.getByText("site/").tagName).toBe("CODE");
    const link = canvas.getByRole("link", { name: "new host" });
    await expect(link).toHaveAttribute("href", "https://example.com/docs");
    await expect(canvas.queryByRole("link", { name: "notes" })).toBeNull();
    // Leave the click without its new tab: only the Item's own click handler is in question
    link.addEventListener("click", (e) => e.preventDefault(), { once: true });
    await userEvent.click(link);
    await expect(args.onClick).not.toHaveBeenCalled();
  },
};
export const LongTitle: Story = { args: { title: "Prepare a detailed helicopter quote covering delivery dates, optional equipment, maintenance, training, and payment terms" }, play: keyClearOfTitle };
/** Minimal lays a bare title and its key on one line: a title that reaches the key keeps its words clear of it. */
export const TitleReachingTheKey: Story = {
  args: { title: "just another list ok, you've got this", itemId: "PRO-11" },
  decorators: [(Story) => <div style={{ width: 196 }}><Story /></div>],
  play: keyClearOfTitle,
};
/** One line of title, too full for the key to share: the key takes the line below, at the right edge. */
export const TitleFillingItsLine: Story = { ...TitleReachingTheKey, args: { title: "just another list ok, you've", itemId: "PRO-12" } };
/** A title whose first line reaches the card's top corner wraps short of the ⋯, which shows on hover and on touch
 * screens, so no word sits under it; the lines below it keep the card's full width. */
export const TitleReachingTheMenu: Story = {
  args: { title: "Fill the host roles on dates that fit the hosts and the venue", itemId: "AM-11" },
  decorators: [(Story) => <div style={{ width: 261 }}><Story /></div>],
  async play({ canvas }) {
    await Promise.all([...document.fonts].map((face) => face.load().catch(() => undefined)));
    const card = canvas.getByRole("listitem");
    const more = card.querySelector(".td-card-more")!.getBoundingClientRect();
    const words = document.createRange();
    words.selectNodeContents(card.querySelector(".td-card-title > span")!);
    const lines = [...words.getClientRects()].filter((line) => line.width > 0);
    await expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) await expect(line.right <= more.left + 1 || line.top >= more.bottom - 2, "a word of the title sits under the ⋯").toBe(true);
  },
};
export const Selected: Story = { args: { selected: true } };
/** The ThumbHash of a seed photo (white-helicopter.png, 412×272): what a card draws while its cover image loads. */
const PHOTO_PREVIEW = { thumbhash: "YAgOHYRplXiPiHiahmeVholglwh2", width: 412, height: 272 };
const coverOf = (canvas: HTMLElement) => canvas.querySelector<HTMLImageElement>("img.td-card-cover")!;
/**
 * The cover image doesn't load (here it never does): the strip shows its ThumbHash, the photo's colours at the image's
 * size, as the image itself, never the browser's broken-image glyph. (While an image loads the same likeness is the
 * strip's background: tests/e2e/uploads.spec.ts.)
 */
export const CoverUnavailable: Story = {
  args: { cover: { src: "/api/attachments/not-here/thumb", preview: PHOTO_PREVIEW } },
  play: async ({ canvasElement }) => {
    const img = coverOf(canvasElement);
    // The test's own server answers the missing image, and in a full run it is busy: the error can take seconds
    await waitFor(() => expect(img).toHaveAttribute("data-failed"), { timeout: 5000 });
    await expect(img.getAttribute("src")).toMatch(/^data:image\/png/);
    await waitFor(() => expect(img.complete && img.naturalWidth > 0).toBe(true));
    await expect(img).not.toHaveAttribute("data-placeholder");
  },
};
/** Once the image has loaded the placeholder goes, so a transparent image shows the card behind it as before. */
export const CoverLoaded: Story = {
  args: { cover: { src: SAMPLE_COVERS["webpage-hero"], preview: PHOTO_PREVIEW } },
  play: async ({ canvasElement }) => {
    const img = coverOf(canvasElement);
    await waitFor(() => expect(img.complete && img.naturalWidth > 0).toBe(true));
    await waitFor(() => expect(img).not.toHaveAttribute("data-placeholder"));
    await expect(img.style.backgroundImage).toBe("");
  },
};
/** A square image with its subject low: a red block under a grey sky, as a helicopter in flight is photographed. */
const SUBJECT_LOW = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="620"><rect width="600" height="620" fill="#80828a"/><rect x="180" y="430" width="360" height="120" rx="40" fill="#d6281e"/></svg>')}`;
/**
 * The strip shows a fraction of the image's height: it is placed over the image's subject, where the server found it
 * (the preview's `focus`, shared/focus.ts), not over the image's middle or (Minimal) its top. Its placeholder sits
 * there too, so nothing moves when the image arrives.
 */
export const CoverOverItsSubject: Story = {
  args: { cover: { src: SUBJECT_LOW, preview: { ...PHOTO_PREVIEW, width: 600, height: 620, focus: "60,79" } } },
  decorators: [(Story) => <div style={{ width: 196 }}><Story /></div>],
  play: async ({ canvasElement }) => {
    const img = coverOf(canvasElement);
    await waitFor(() => expect(img.complete && img.naturalWidth > 0).toBe(true));
    await expect(img.style.objectPosition).toContain("clamp(");
    await expect(img.style.objectPosition).toContain("var(--td-card-cover-h)");
    // The strip's height the position is worked out with is the strip's own, in every theme
    await expect(getComputedStyle(img).getPropertyValue("--td-card-cover-h").trim()).toBe(`${img.getBoundingClientRect().height}px`);
  },
};
/** Until the server has looked (an image from before, or one just attached) the cover sits as the theme places it. */
export const CoverWithoutFocus: Story = {
  args: { cover: { src: SUBJECT_LOW, preview: { ...PHOTO_PREVIEW, width: 600, height: 620 } } },
  decorators: CoverOverItsSubject.decorators,
  play: async ({ canvasElement }) => {
    const img = coverOf(canvasElement);
    await waitFor(() => expect(img.complete && img.naturalWidth > 0).toBe(true));
    await expect(img.style.objectPosition).toBe("");
  },
};
export const KeyboardAndMenu: Story = {
  async play({ args, canvas, canvasElement, userEvent }) {
    canvas.getByRole("listitem").focus();
    await userEvent.keyboard("{Enter}");
    await expect(args.onClick).toHaveBeenCalledOnce();
    const options = canvas.getByRole("button", { name: "Item options" });
    await expect(options).toHaveAttribute("data-tip", "Options");
    await userEvent.click(options);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByRole("menuitem", { name: "Archive" }));
    await expect(args.onMenuAction).toHaveBeenCalledWith("Archive", "HE-115");
    await expect(args.onClick).toHaveBeenCalledOnce();
    await waitFor(() => expect(page.queryByRole("menu")).not.toBeInTheDocument());
  },
};

export const DetailsRow: Story = {
  args: { created: "Aug 12", onQuickAction: fn() },
  parameters: { docs: { description: { story: "Opening the ⋯ menu also expands the details row under the card: the created date and six quick actions, each opening that field's picker at the icon (the board mounts it: CardQuickEdit). Clicks in the row never open the card." } } },
  async play({ args, canvas, canvasElement, userEvent }) {
    const row = canvas.getByRole("group", { name: "Item details", hidden: true });
    await expect(row.closest(".td-card-details")).not.toHaveAttribute("data-expanded");
    canvas.getByRole("listitem").focus();
    await userEvent.click(canvas.getByRole("button", { name: "Item options" }));
    const page = within(canvasElement.ownerDocument.body);
    await page.findByRole("menu");
    await waitFor(() => expect(row.closest(".td-card-details")).toHaveAttribute("data-expanded", "true"));
    await expect(row).toHaveTextContent("Created Aug 12");
    await userEvent.click(within(row).getByRole("button", { name: "Due date" }));
    await expect(args.onQuickAction).toHaveBeenCalledWith("due", within(row).getByRole("button", { name: "Due date" }), "icon");
    await expect(args.onClick).not.toHaveBeenCalled();
    await waitFor(() => expect(row.closest(".td-card-details")).not.toHaveAttribute("data-expanded"));
  },
};

/** The ⋯ rows in order */
export const MenuRows: Story = {
  async play({ canvas, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    canvas.getByRole("listitem").focus();
    await userEvent.click(canvas.getByRole("button", { name: "Item options" }));
    const menu = await page.findByRole("menu");
    await expect(within(menu).getAllByRole("menuitem").map((row) => row.textContent)).toEqual(["Rename", "Duplicate", "Move to", "Make Subitem of…", "Cancel Item", "Archive", "Delete"]);
  },
};

export const MenuDrills: Story = {
  args: {
    moveOptions: [
      { value: "l1", label: "New", icon: "circle-dashed", checked: true },
      { value: "l2", label: "Doing", icon: "circle-dot" },
      { value: null, label: "", divider: true },
      { value: "__move", label: "Move to another Project…", icon: "folder-input" },
      { value: "__copy", label: "Copy to another Project…", icon: "folder-output" },
    ],
  },
  parameters: { docs: { description: { story: "Move to drills into a view inside the same menu (Back, ← or Esc return): the Project's lists with the current one checked, then another Project. Without subitemPanel, Make Subitem of… reports straight away." } } },
  async play({ args, canvas, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    canvas.getByRole("listitem").focus();
    await userEvent.click(canvas.getByRole("button", { name: "Item options" }));
    await userEvent.click(await page.findByRole("menuitem", { name: "Move to" }));
    const menu = await page.findByRole("menu");
    await expect(within(menu).getByText("Move to", { selector: ".td-project-picker-head-title" })).toBeInTheDocument();
    // Esc steps back to the main rows instead of closing the menu
    await userEvent.keyboard("{Escape}");
    await expect(await page.findByRole("menuitem", { name: "Duplicate" })).toBeInTheDocument();
    await userEvent.click(await page.findByRole("menuitem", { name: "Move to" }));
    await userEvent.click(within(menu).getByText("Doing"));
    await expect(args.onMenuAction).toHaveBeenCalledWith("Move to", "HE-115", "l2");
    await waitFor(() => expect(page.queryByRole("menu")).not.toBeInTheDocument());
    canvas.getByRole("listitem").focus();
    await userEvent.click(await canvas.findByRole("button", { name: "Item options" }));
    await userEvent.click(await page.findByRole("menuitem", { name: "Make Subitem of…" }));
    await expect(args.onMenuAction).toHaveBeenCalledWith("Make subitem of", "HE-115");
  },
};

const pickProject = fn();
/** Move to › Copy to another Project… carries a panel: the ProjectPicker opens one level deeper in the same menu; ← or Back return to the lists. */
export const MenuDrillsToProject: Story = {
  args: {
    moveOptions: [
      { value: "l1", label: "New", icon: "circle-dashed", checked: true },
      { value: null, label: "", divider: true },
      { value: "__copy", label: "Copy to another Project…", icon: "folder-output", panel: (close, back) => <ProjectPicker projects={[{ id: "p2", name: "Hangar renovation", lists: [{ id: "h1", name: "Backlog" }] }]} action="copy" onBack={back} onPick={(p, l) => { close(); pickProject(p.id, l.id); }} /> },
    ],
  },
  async play({ args, canvas, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    canvas.getByRole("listitem").focus();
    await userEvent.click(canvas.getByRole("button", { name: "Item options" }));
    await userEvent.click(await page.findByRole("menuitem", { name: "Move to" }));
    const menu = await page.findByRole("menu");
    // → on the drill row opens it, as a click does
    within(menu).getByRole("menuitem", { name: "Copy to another Project…" }).focus();
    await userEvent.keyboard("{ArrowRight}");
    const search = await within(menu).findByRole("combobox", { name: "Search Projects…" });
    await waitFor(() => expect(search).toHaveFocus());
    // ← in the field moves the caret; it doesn't step back
    await userEvent.keyboard("ha{ArrowLeft}");
    await expect(search).toHaveFocus();
    await userEvent.click(within(menu).getByRole("button", { name: "Back" }));
    await expect(await within(menu).findByRole("menuitemradio", { name: "New" })).toBeVisible();
    await userEvent.click(within(menu).getByRole("menuitem", { name: "Copy to another Project…" }));
    await userEvent.click(await within(menu).findByRole("option", { name: /Hangar renovation/ }));
    await userEvent.click(within(menu).getByRole("option", { name: "Backlog" }));
    await expect(pickProject).toHaveBeenCalledWith("p2", "h1");
    await expect(args.onMenuAction).not.toHaveBeenCalled();
    await waitFor(() => expect(page.queryByRole("menu")).not.toBeInTheDocument());
  },
};

const pickParent = fn();
/** Make Subitem of… drills into the parent picker inside the same menu (as the overlay ⋯; Design: ItemOverlay); Esc or Back return. */
export const MenuDrillsToParent: Story = {
  args: {
    subitemPanel: (close, back) => (
      <MakeSubitemDrill
        items={[{ id: "i2", itemId: "HE-116", title: "Book the maintenance slot", listName: "To do", status: "TODO" }, { id: "i4", itemId: "HE-120", title: "Confirm the export licence", listName: "Doing", status: "DOING" }]}
        onBack={back}
        onPick={(t) => {
          close();
          pickParent(t.id);
        }}
      />
    ),
  },
  async play({ args, canvas, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    canvas.getByRole("listitem").focus();
    await userEvent.click(canvas.getByRole("button", { name: "Item options" }));
    const menu = await page.findByRole("menu", { name: "Item options" });
    await userEvent.click(within(menu).getByRole("menuitem", { name: "Make Subitem of…" }));
    const search = within(menu).getByRole("combobox", { name: "Search Items…" });
    await waitFor(() => expect(search).toHaveFocus());
    await expect(page.queryByRole("dialog")).not.toBeInTheDocument();
    // ← in the field moves the caret; Esc steps back to the rows
    await userEvent.keyboard("ex{ArrowLeft}");
    await expect(search).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await userEvent.click(await within(menu).findByRole("menuitem", { name: "Make Subitem of…" }));
    await userEvent.keyboard("export{Enter}");
    await expect(pickParent).toHaveBeenCalledWith("i4");
    await expect(args.onMenuAction).not.toHaveBeenCalled();
    await waitFor(() => expect(page.queryByRole("menu")).not.toBeInTheDocument());
  },
};
/** An item holding subitems can't become one: the row is disabled and says why. */
export const MakeSubitemBlocked: Story = {
  args: { hasSubitems: true, subitemPanel: () => null },
  async play({ canvas, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    canvas.getByRole("listitem").focus();
    await userEvent.click(canvas.getByRole("button", { name: "Item options" }));
    const row = await page.findByRole("menuitem", { name: /Make Subitem of…/ });
    await expect(row).toHaveAttribute("aria-disabled", "true");
    await expect(row).toHaveTextContent("has Subitems");
    await expect(row).not.toHaveAttribute("aria-haspopup");
  },
};

export const KeyboardOpensMenu: Story = {
  parameters: { docs: { description: { story: "Shift+F10 (or the menu key) on the focused card opens its ⋯ menu; Esc closes it and focus returns to the ⋯." } } },
  async play({ args, canvas, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    canvas.getByRole("listitem").focus();
    await userEvent.keyboard("{Shift>}{F10}{/Shift}");
    const menu = await page.findByRole("menu", { name: "Item options" });
    await userEvent.click(within(menu).getByRole("menuitem", { name: "Duplicate" }));
    await expect(args.onMenuAction).toHaveBeenCalledWith("Duplicate", "HE-115");
    await waitFor(() => expect(page.queryByRole("menu")).not.toBeInTheDocument());
    await expect(args.onClick).not.toHaveBeenCalled();
  },
};

export const CrowdedMetadata: Story = {
  args: {
    due: "Oct 20, 2026", repeat: "Every week", priority: "High", status: "DOING",
    badges: { description: true, checklist: { done: 12, total: 16 }, attachments: 8 },
    assignees: ["Todoi", "Sam Vale", "Ana Lopes", "Jonas Berg"],
  },
  decorators: [(Story) => <div style={{ width: 220 }}><Story /></div>],
  async play({ canvas }) {
    const card = canvas.getByRole("listitem");
    const bounds = card.getBoundingClientRect();
    for (const selector of [".td-card-badges > *", ".td-card-badge .td-meta-text"]) {
      for (const badge of card.querySelectorAll(selector)) {
        if (!badge.getClientRects().length) continue;
        const r = badge.getBoundingClientRect();
        await expect(r.left).toBeGreaterThanOrEqual(bounds.left);
        await expect(r.right).toBeLessThanOrEqual(bounds.right);
      }
    }
    await expect(canvas.getByText("12 of 16")).toBeVisible();
    await expect(canvas.getByText("HE-115")).toBeVisible();
    // A crowded row wraps instead of collapsing to glyphs, so the date keeps its text; the priority badge names its level for themes.
    await expect(card.querySelector(".td-due .td-meta-text")).toBeVisible();
    await expect(card.querySelector('.td-card-badge[data-priority="high"]')).toHaveAttribute("title", "Priority: High");
  },
};
