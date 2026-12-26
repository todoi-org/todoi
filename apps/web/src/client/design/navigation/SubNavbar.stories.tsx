import type { Meta, StoryObj } from "@storybook/react-vite";
import { useEffect, useId, useState, type ReactNode } from "react";
import { expect, fn, spyOn, waitFor, within } from "storybook/test";

import { getAppearance, useAppearanceStore } from "../core/appearance";
import { getTheme } from "../core/themes";
import { applyViewportAttrs, getViewport } from "../core/viewport";
import { FilterMenu } from "./FilterMenu";
import { GroupOptions } from "./GroupOptions";
import { MembersMenu } from "./MembersMenu";
import { SavedViewTabs } from "./SavedViewTabs";
import { SortMenu } from "./SortMenu";
import { SubNavbar, type SubNavbarMenu, type SubNavbarProps } from "./SubNavbar";

const filterMenu = (
  <FilterMenu
    sections={[["Labels", "label"], ["Due date", "due"]]}
    available={[{ type: "label", value: "Sales", color: "var(--label-blue)" }, { type: "label", value: "Urgent", color: "var(--label-red)" }, { type: "due", value: "Overdue", icon: "clock" }]}
    filters={[{ type: "label", value: "Sales" }]}
    counts={{ "label:Sales": 12, "label:Urgent": 3, "due:Overdue": 2 }}
    onToggle={() => {}}
  />
);
const sortMenu = (grouping?: ReactNode) => (
  <SortMenu
    sections={[["Sort Items", "items"]]}
    options={{ items: [{ key: "none", label: "None", icon: "circle-slash-2", hint: "Board order" }, { key: "due", label: "Due date", icon: "clock", dirs: { asc: "Soonest first", desc: "Latest first" } }] }}
    sort={{ items: null }}
    onSelect={() => {}}
    grouping={grouping}
  />
);
const membersMenu = (
  <MembersMenu
    members={[{ id: "u1", name: "Todoi", email: "info@todoi.org", color: "var(--label-teal)", role: "owner" }, { id: "u2", name: "Sam Vale", color: "var(--label-orange)", role: "editor" }]}
    currentUserId="u1"
    canManage
    visibility="shared"
    onVisibilityChange={() => {}}
    onChangeRole={() => {}}
    url="https://example.com/hs8d3kfw5t"
  />
);

// Story state models the host: it owns the active view and the saved-views row the Views toggle
// controls, passing one id to both (the toggle's aria-controls and the row's id).
function ControlledSubNavbar(args: SubNavbarProps) {
  const savedViewsId = useId();
  const [view, setView] = useState(args.activeView);
  const [svOpen, setSvOpen] = useState(!!args.savedViewsOpen);
  return (
    <>
      <SubNavbar
        {...args}
        activeView={view}
        onViewChange={(id) => {
          setView(id);
          args.onViewChange?.(id);
        }}
        savedViewsOpen={svOpen}
        savedViewsId={savedViewsId}
        onSavedViewsToggle={(open) => {
          setSvOpen(open);
          args.onSavedViewsToggle?.(open);
        }}
      />
      {svOpen ? <SavedViewTabs id={savedViewsId} views={[{ id: "v1", name: "Bugs this sprint", shared: true, definition: {} }]} onSelect={() => {}} onSave={() => {}} onAction={() => {}} onHide={() => setSvOpen(false)} /> : null}
    </>
  );
}

const meta = {
  title: "Navigation/SubNavbar",
  component: SubNavbar,
  render: (args) => <ControlledSubNavbar {...args} />,
  decorators: [(Story) => <div style={{ background: "var(--chrome-canvas)", padding: 8 }}><Story /></div>],
  args: {
    activeView: "board",
    projectUrl: "https://example.com/hs8d3kfw5t",
    visibility: "Shared",
    filterMenu,
    sortMenu: sortMenu(),
    membersMenu,
    filterActive: true,
    savedViewsToggle: true,
    onViewChange: fn(),
    onAction: fn(),
    onOpenMenuChange: fn(),
    onExport: fn(),
    onExportProject: fn(),
    exportProjectCount: 42,
    onImport: fn(),
    onInvite: fn(),
    onCopyInviteLink: fn(),
    exportCount: 18,
    exportFiltered: true,
    onOpenAppearance: fn(),
    onSavedViewsToggle: fn(),
  },
  parameters: { docs: { description: { component: "The project toolbar: the List / Board / Calendar switcher (plus the Views toggle) and the Filter, Sort, Appearance, Members and Share actions. Hosts pass the menu bodies (FilterMenu, SortMenu, MembersMenu) as slots; the SubNavbar keeps exactly one menu open, controllable through openMenu / onOpenMenuChange so the host can show the matching chip row. Appearance edits the shared appearance store directly. Below the desktop class it is a row of its own that never wraps: views left, actions right, stepping down a measured fit ladder (data-fit: actions, icons, folded; the actions are icons at every width) — see the Compact stories." } } },
} satisfies Meta<typeof SubNavbar>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  async play({ args, canvas, userEvent }) {
    const list = canvas.getByRole("button", { name: "List" });
    await userEvent.click(list);
    await expect(args.onViewChange).toHaveBeenCalledWith("list");
    await expect(list).toHaveAttribute("aria-pressed", "true");
    const views = canvas.getByRole("button", { name: "Show saved views" });
    await userEvent.click(views);
    await expect(args.onSavedViewsToggle).toHaveBeenCalledWith(true);
    const toggle = canvas.getByRole("button", { name: "Hide saved views" });
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    // Open is a caret turned up, never the selected look: that stays with the current view
    await expect(toggle).not.toHaveAttribute("aria-pressed");
    await expect(toggle).toHaveTextContent("Views");
    const caret = toggle.querySelector(".td-subnav-viewscaret")!;
    await waitFor(() => expect(new DOMMatrixReadOnly(getComputedStyle(caret).transform).d).toBeLessThan(0));
    const rowId = toggle.getAttribute("aria-controls");
    await expect(rowId).toBeTruthy();
    await expect(canvas.getByRole("navigation", { name: "Saved views" })).toHaveAttribute("id", rowId);
  },
};
/** One open menu at a time: opening Sort closes Filter. */
export const OneMenuAtATime: Story = {
  async play({ args, canvas, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: /^Filter/ }));
    const filter = await page.findByRole("dialog", { name: "Filter options" });
    await expect(within(filter).getByRole("checkbox", { name: "Sales" })).toHaveAttribute("aria-checked", "true");
    await expect(args.onAction).toHaveBeenCalledWith("filter");
    await expect(args.onOpenMenuChange).toHaveBeenLastCalledWith("filter");
    await userEvent.click(canvas.getByRole("button", { name: "Sort" }));
    await expect(await page.findByRole("dialog", { name: "Sort options" })).toBeInTheDocument();
    await waitFor(() => expect(page.queryByRole("dialog", { name: "Filter options" })).not.toBeInTheDocument());
    await expect(args.onOpenMenuChange).toHaveBeenLastCalledWith("sort");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(page.queryByRole("dialog", { name: "Sort options" })).not.toBeInTheDocument());
    await expect(args.onOpenMenuChange).toHaveBeenLastCalledWith(null);
  },
};
export const AppearanceMenu: Story = {
  args: { activeView: "list" },
  async play({ args, canvas, canvasElement, globals, userEvent }) {
    // The action reads "Appearance" in both themes: the trigger's text in Rounded, the hint and accessible name of icon-only Minimal.
    const trigger = await canvas.findByRole("button", { name: "Appearance" });
    await expect(trigger).toHaveAttribute("data-tip", "Appearance");
    await userEvent.click(trigger);
    const page = within(canvasElement.ownerDocument.body);
    const dialog = within(await page.findByRole("dialog", { name: "Appearance" }));
    const ids = dialog.getByRole("checkbox", { name: "Show Item IDs" });
    const before = useAppearanceStore.getState().showItemIds;
    await userEvent.click(ids);
    await expect(useAppearanceStore.getState().showItemIds).toBe(!before);
    // Row dividers: offered in List view by a theme that rules its List rows (Minimal); it writes <html data-row-dividers>.
    const dividers = dialog.queryByRole("checkbox", { name: "Row dividers" });
    if (getTheme(globals.theme).ruledRows) {
      const root = canvasElement.ownerDocument.documentElement;
      await expect(dividers).toHaveAttribute("aria-checked", "true");
      await expect(root).toHaveAttribute("data-row-dividers", "true");
      await userEvent.click(dividers!);
      await expect(root).toHaveAttribute("data-row-dividers", "false");
      await expect(getAppearance().rowDividers).toBe(false);
    } else await expect(dividers).not.toBeInTheDocument();
    await userEvent.click(dialog.getByRole("button", { name: "More options" }));
    await expect(args.onOpenAppearance).toHaveBeenCalledOnce();
    await waitFor(() => expect(page.queryByRole("dialog", { name: "Appearance" })).not.toBeInTheDocument());
  },
};
/** Row dividers rule List rows only, so Board and Calendar leave the option out */
export const AppearanceMenuOnBoard: Story = {
  args: { activeView: "board" },
  async play({ canvas, canvasElement, userEvent }) {
    await userEvent.click(await canvas.findByRole("button", { name: "Appearance" }));
    const dialog = within(await within(canvasElement.ownerDocument.body).findByRole("dialog", { name: "Appearance" }));
    await expect(dialog.getByRole("checkbox", { name: "Show Item IDs" })).toBeInTheDocument();
    await expect(dialog.queryByRole("checkbox", { name: "Row dividers" })).not.toBeInTheDocument();
    await expect(dialog.queryByRole("checkbox", { name: "Show Subitems" })).not.toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
  },
};
/** List view adds Show Subitems. The display checkboxes on by default in this theme come first and those off by default below them. */
export const AppearanceMenuOrder: Story = {
  args: { activeView: "list" },
  async play({ canvas, canvasElement, userEvent }) {
    await userEvent.click(await canvas.findByRole("button", { name: "Appearance" }));
    const dialog = within(await within(canvasElement.ownerDocument.body).findByRole("dialog", { name: "Appearance" }));
    const names = dialog.getAllByRole("checkbox").map((box) => box.textContent?.trim() ?? "");
    const offByDefault = ["Sidebar on left side", ...(getAppearance().theme === "minimal" ? ["Colorize Board columns"] : [])];
    const firstOff = names.findIndex((name) => offByDefault.includes(name));
    await expect(names).toContain("Show Subitems");
    await expect(names.slice(firstOff).sort()).toEqual([...offByDefault].sort());
    await userEvent.keyboard("{Escape}");
  },
};
/** "Checked Items move to Done" is a project setting: one row-wide button (box, label, chevron) that shows the
 * project's value and opens the Projects page. It is not a checkbox, so it never toggles in place. While a menu is
 * open the toolbar marks it with data-open-menu, which turns the neighbouring triggers' hints off. */
export const CheckedMoveShortcut: Story = {
  args: { checkedMove: true, onOpenCheckedMove: fn() },
  async play({ args, canvas, canvasElement, userEvent }) {
    await userEvent.click(await canvas.findByRole("button", { name: "Appearance" }));
    const page = within(canvasElement.ownerDocument.body);
    const dialog = within(await page.findByRole("dialog", { name: "Appearance" }));
    await expect(canvas.getByRole("toolbar", { name: "Project views and actions" })).toHaveAttribute("data-open-menu", "appearance");
    await expect(dialog.queryByRole("checkbox", { name: /Checked Items move to Done/ })).not.toBeInTheDocument();
    const row = dialog.getByRole("button", { name: "Checked Items move to Done: on. Opens the Projects page" });
    await expect(row.querySelector(".td-check-box-on")).not.toBeNull();
    const label = row.querySelector(".td-appearance-goto-label")!;
    await expect(label.getBoundingClientRect().height).toBeLessThanOrEqual(20);
    await userEvent.click(label);
    await expect(args.onOpenCheckedMove).toHaveBeenCalledOnce();
    await waitFor(() => expect(page.queryByRole("dialog", { name: "Appearance" })).not.toBeInTheDocument());
    await expect(canvas.getByRole("toolbar", { name: "Project views and actions" })).not.toHaveAttribute("data-open-menu");
  },
};
export const ShareAndExport: Story = {
  async play({ args, canvas, canvasElement, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: "Share" }));
    const page = within(canvasElement.ownerDocument.body);
    // Picking a row closes the menu, which stays in the page while it leaves. Opening it again waits that out first:
    // a query that finds the leaving menu holds a node about to be detached ("root.getElementById is not a function").
    const reopen = async () => {
      await waitFor(() => expect(page.queryByRole("menu", { name: "Share Project" })).not.toBeInTheDocument());
      await userEvent.click(canvas.getByRole("button", { name: "Share" }));
      return within(await page.findByRole("menu", { name: "Share Project" }));
    };
    const menu = within(await page.findByRole("menu", { name: "Share Project" }));
    await waitFor(() => expect(menu.getByRole("menuitem", { name: "Copy link" })).toBeVisible());
    await expect(menu.getByRole("menuitem", { name: "Copy link" })).toHaveAccessibleDescription("https://example.com/hs8d3kfw5t");
    // The link and the file rows are the sections.
    await expect([...page.getByRole("menu", { name: "Share Project" }).querySelectorAll(".td-menu-heading")].map((h) => h.textContent)).toEqual(["Project link", "Import & Export"]);
    await expect(within(menu.getByRole("group", { name: "Import & Export" })).getAllByRole("menuitem").map((row) => row.textContent)).toEqual(["Import…", "Export view…", "Export Project…"]);
    // The services fold into one row; the other rows sit under it.
    await expect(menu.queryByRole("menuitem", { name: "Slack" })).not.toBeInTheDocument();
    await userEvent.click(menu.getByRole("menuitem", { name: "Share to…" }));
    await expect(await menu.findByRole("menuitem", { name: "Slack" })).toBeVisible();
    await userEvent.click(menu.getByRole("menuitem", { name: "Back" }));
    await userEvent.click(await menu.findByRole("menuitem", { name: "Import…" }));
    await expect(args.onImport).toHaveBeenCalledOnce();
    // Export view… opens the formats of this view.
    const again = await reopen();
    await userEvent.click(await again.findByRole("menuitem", { name: "Export view…" }));
    await userEvent.click(await again.findByRole("menuitem", { name: /CSV/ }));
    await expect(args.onExport).toHaveBeenCalledWith("csv");
    // Export Project… opens the whole Project's: no PDF (that prints the view), and a note that says what goes out.
    const project = await reopen();
    await userEvent.click(await project.findByRole("menuitem", { name: "Export Project…" }));
    await waitFor(() => expect(project.getByText("The whole Project · 42 items · hidden Lists and done Items included")).toBeVisible());
    await expect(project.queryByRole("menuitem", { name: /PDF/ })).not.toBeInTheDocument();
    await userEvent.click(project.getByRole("menuitem", { name: /Markdown/ }));
    await expect(args.onExportProject).toHaveBeenCalledWith("md");
    await expect(args.onExport).toHaveBeenCalledOnce();
    // People who press Share to add someone find Invite members… here too, not only under Members.
    const invite = await reopen();
    await userEvent.click(await invite.findByRole("menuitem", { name: "Invite members…" }));
    await expect(args.onInvite).toHaveBeenCalledOnce();
    // And Copy invite link under it: the link whose preview names the Project, as its note says.
    const link = await reopen();
    const copyInvite = await link.findByRole("menuitem", { name: "Copy invite link" });
    await expect(copyInvite).toHaveAccessibleDescription("Its preview names the Project.");
    await userEvent.click(copyInvite);
    await expect(args.onCopyInviteLink).toHaveBeenCalledOnce();
  },
};
/** The Project link as a field: a click copies the address and selects it, a drag picks part of it
 * without copying, and its Copy button is the group's one row, so the keyboard copies there. The menu stays open. */
export const ShareLink: Story = {
  async play({ canvas, canvasElement, userEvent }) {
    const write = spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    try {
      await userEvent.click(canvas.getByRole("button", { name: "Share" }));
      const el = await within(canvasElement.ownerDocument.body).findByRole("menu", { name: "Share Project" });
      const menu = within(el);
      const link = within(menu.getByRole("group", { name: "Project link" }));
      await expect(link.getAllByRole("menuitem").map((row) => row.getAttribute("aria-label"))).toEqual(["Copy link"]);
      await waitFor(() => expect(link.getByText("Shared")).toBeVisible());
      const field = el.querySelector<HTMLInputElement>(".td-share-url")!;
      await expect(field).toHaveValue("https://example.com/hs8d3kfw5t");
      await expect(field).toHaveAttribute("readonly");
      // A click copies it all and selects it, for a ⌘C of the person's own.
      await userEvent.click(field);
      await waitFor(() => expect(write).toHaveBeenCalledWith("https://example.com/hs8d3kfw5t"));
      await expect([field.selectionStart, field.selectionEnd]).toEqual([0, field.value.length]);
      await expect(await link.findByRole("menuitem", { name: "Link copied" })).toBeVisible();
      await expect(canvas.getByRole("status")).toHaveTextContent("Link copied");
      // Part of the address, picked by a drag, stays picked: no copy over it.
      write.mockClear();
      field.setSelectionRange(8, 16);
      field.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await expect(write).not.toHaveBeenCalled();
      await expect([field.selectionStart, field.selectionEnd]).toEqual([8, 16]);
      // The Copy row copies too, and the menu stays open.
      await userEvent.click(link.getByRole("menuitem", { name: /Copy link|Link copied/ }));
      await waitFor(() => expect(write).toHaveBeenCalledOnce());
      await expect(el).toBeVisible();
    } finally {
      write.mockRestore();
    }
  },
};
/** The link first, then Import & Export. */
export const ShareSections: Story = {
  async play({ canvas, canvasElement, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: "Share" }));
    const el = await within(canvasElement.ownerDocument.body).findByRole("menu", { name: "Share Project" });
    const menu = within(el);
    await waitFor(() => expect([...el.querySelectorAll(".td-menu-heading")].map((h) => h.textContent)).toEqual(["Project link", "Import & Export"]));
    await expect(within(menu.getByRole("group", { name: "Import & Export" })).getAllByRole("menuitem").map((row) => row.textContent)).toEqual(["Import…", "Export view…", "Export Project…"]);
  },
};
export const MembersAction: Story = {
  async play({ canvas, canvasElement, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: "Members" }));
    const page = within(canvasElement.ownerDocument.body);
    await expect(await page.findByRole("dialog", { name: "Project members and sharing" })).toBeInTheDocument();
  },
};
/** Without menu bodies the actions only report presses through onAction. */
export const ActionsOnly: Story = {
  args: { filterMenu: undefined, sortMenu: undefined, membersMenu: undefined, share: false, savedViewsToggle: false, filterActive: false, onExport: undefined },
  async play({ args, canvas, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: "Filter" }));
    await expect(args.onAction).toHaveBeenCalledWith("filter");
  },
};
/** List grouping is part of the Sort popover and marks its trigger active. */
export const GroupingInSort: Story = {
  args: {
    activeView: "list",
    sortActive: true,
    sortMenu: sortMenu(<GroupOptions group="priority" onSelect={fn()} showEmpty={false} onShowEmptyChange={fn()} allCollapsed={false} onCollapseAll={fn()} />),
  },
  async play({ canvas, canvasElement, userEvent }) {
    await expect(canvas.queryByRole("button", { name: /^Group/ })).not.toBeInTheDocument();
    const sort = canvas.getByRole("button", { name: /^Sort/ });
    await expect(sort).toHaveAttribute("data-active", "true");
    await userEvent.click(sort);
    const page = within(canvasElement.ownerDocument.body);
    const dialog = within(await page.findByRole("dialog", { name: "Sort options" }));
    await userEvent.click(dialog.getByRole("button", { name: "Group Items by Priority" }));
    const grouping = within(dialog.getByRole("radiogroup", { name: "Group Items by" }));
    await expect(grouping.getAllByRole("radio").map((row) => row.textContent)).toEqual(["NoneLists", "Status", "Priority", "Assignee", "Label", "Due"]);
    await expect(grouping.getByRole("radio", { name: "Priority" })).toBeChecked();
    await userEvent.click(grouping.getByRole("radio", { name: "Status" }));
    await waitFor(() => expect(dialog.getByRole("radiogroup", { name: "Sort Items" })).toBeVisible());
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(page.queryByRole("dialog", { name: "Sort options" })).not.toBeInTheDocument());
    await waitFor(() => expect(sort).toHaveFocus());
  },
};

/*
 * The compact row: below the desktop class (a tablet or a phone, set here by the story's viewport) the toolbar is a
 * row of its own, one line that never wraps. A wrapper sets the row's width; the row measures what it holds and steps
 * down its fit ladder until it fits. Minimal is icon-only at every level, so it stays at "actions" until it must fold.
 */
const COMPACT_VIEWPORTS = {
  tabletWide: { name: "Tablet (wide)", styles: { width: "1000px", height: "800px" }, type: "tablet" },
  phoneWide: { name: "Phone (wide)", styles: { width: "640px", height: "800px" }, type: "mobile" },
  phoneLarge: { name: "Phone (large)", styles: { width: "460px", height: "844px" }, type: "mobile" },
};
const compact = (width: number, viewport: "tablet" | "phone" | keyof typeof COMPACT_VIEWPORTS) => ({
  parameters: { layout: "fullscreen", viewport: { options: COMPACT_VIEWPORTS } },
  globals: { viewport: { value: viewport, isRotated: false } },
  decorators: [(Story: () => ReactNode) => <div style={{ width }}><Story /></div>],
});
const toolbarOf = (canvas: { getByRole: (role: string, options: { name: string }) => HTMLElement }) => canvas.getByRole("toolbar", { name: "Project views and actions" });
/** The row settles at `fit` and holds every control it shows on one line: one line tall, each control across its middle, nothing past its edge. (The level hides the others: ⋯ until the row folds, the buttons it folds once it has.) */
async function expectOneRow(bar: HTMLElement, fit: string) {
  await waitFor(() => expect(bar).toHaveAttribute("data-fit", fit));
  const row = bar.getBoundingClientRect();
  await expect(row.height).toBeLessThanOrEqual(49);
  const middle = row.top + row.height / 2;
  const shown = [...bar.querySelectorAll<HTMLElement>(".td-subnav-action, .td-subnav-seg")].filter((control) => control.getClientRects().length > 0);
  await expect(shown.some((control) => control.dataset.menu === "more")).toBe(fit === "folded");
  for (const control of shown) {
    const box = control.getBoundingClientRect();
    await expect([box.top < middle, box.bottom > middle]).toEqual([true, true]);
  }
  await expect(bar.scrollWidth).toBeLessThanOrEqual(bar.clientWidth);
}
/** Where a button's ink ends: its glyph or its word (not the dots at its corner) */
function inkRight(button: HTMLElement) {
  const range = button.ownerDocument.createRange();
  let right = button.querySelector("svg")?.getBoundingClientRect().right ?? 0;
  for (const node of button.childNodes) {
    if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim()) continue;
    range.selectNodeContents(node);
    right = Math.max(right, range.getBoundingClientRect().right);
  }
  return right;
}
/** Views lead the compact row, the actions end it (the DOM order is the Tab order). Its edges are the content's: the
 * views start on the row's gutter and the last glyph (or word) ends the same distance from the right edge. */
async function expectViewsFirst(bar: HTMLElement) {
  await expect([...bar.children].map((el) => el.className)).toEqual(["td-subnav-views", "td-subnav-actions"]);
  const row = bar.getBoundingClientRect();
  const gutter = Math.round(parseFloat(getComputedStyle(bar).paddingLeft));
  const views = bar.querySelector(".td-subnav-views")!.getBoundingClientRect();
  const actions = bar.querySelector(".td-subnav-actions")!.getBoundingClientRect();
  await expect(views.right).toBeLessThan(actions.left);
  // The first view's ink stands on the gutter: its glyph where glyph tabs keep a target around it (Rounded), else the tab
  const first = bar.querySelector<HTMLElement>(".td-subnav-seg")!;
  const glyph = first.querySelector("svg");
  const lead = glyph && getComputedStyle(glyph).display !== "none" && getComputedStyle(first).fontSize === "0px" ? glyph.getBoundingClientRect().left : views.left;
  await expect(Math.round(lead - row.left)).toBe(gutter);
  const shown = [...bar.querySelectorAll<HTMLElement>(".td-subnav-action")].filter((b) => b.getClientRects().length > 0);
  await expect(Math.round(row.right - inkRight(shown[shown.length - 1]!))).toBe(gutter);
}
/** A portrait iPad (820px): the actions are their glyphs, as on the desktop bar (their names in the hints, and still
 * their accessible names); the views keep their words, Calendar spelled out. */
export const CompactViewLabels: Story = {
  ...compact(820, "tabletWide"),
  async play({ canvas }) {
    const bar = toolbarOf(canvas);
    await expectOneRow(bar, "actions");
    await expectViewsFirst(bar);
    await expect(canvas.getByRole("button", { name: "Calendar" })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: /^More/ })).not.toBeInTheDocument();
    const appearance = canvas.getByRole("button", { name: "Appearance" });
    await expect(appearance).toHaveAttribute("data-tip", "Appearance");
    for (const name of ["Filter (active)", "Sort", "Appearance", "Members", "Share"]) await expect(getComputedStyle(canvas.getByRole("button", { name })).fontSize).toBe("0px");
  },
};
/** A large phone: the actions show their glyphs, their names move into the hints (and stay their accessible names). */
export const CompactActionIcons: Story = {
  ...compact(606, "phoneWide"),
  async play({ canvas, globals }) {
    const bar = toolbarOf(canvas);
    await expectOneRow(bar, "actions");
    const filter = canvas.getByRole("button", { name: "Filter (active)" });
    await expect(filter).toHaveAttribute("data-tip", "Filter");
    await expect(getComputedStyle(filter).fontSize).toBe("0px");
    for (const name of ["Sort", "Appearance", "Members", "Share"]) await expect(canvas.getByRole("button", { name })).toBeVisible();
    // The view labels still read
    if (globals.theme !== "minimal") await expect(getComputedStyle(canvas.getByRole("button", { name: "Calendar" })).fontSize).not.toBe("0px");
    // The last button's hint ends at it, so it never runs past the screen's edge
    await expect(canvas.getByRole("button", { name: "Share" })).toHaveAttribute("data-tip-side", "bottom-end");
  },
};
/** A narrow window off the phone class (a tablet's): the view segments show their glyphs too (Minimal's views stay
 * words at every level); the Views toggle keeps its word. (A Rounded phone has no "icons" level: CompactViewWords.) */
export const CompactIcons: Story = {
  ...compact(430, "tablet"),
  async play({ canvas, globals }) {
    const bar = toolbarOf(canvas);
    await expectOneRow(bar, globals.theme === "minimal" ? "actions" : "icons");
    const calendar = canvas.getByRole("button", { name: "Calendar" });
    await expect(calendar).toHaveAttribute("data-tip", "Calendar");
    if (globals.theme === "minimal") await expect(getComputedStyle(calendar).fontSize).toBe("13px");
    else await expect(getComputedStyle(calendar).fontSize).toBe("0px");
    await expect(canvas.getByRole("button", { name: "Show saved views" })).toHaveTextContent("Views");
    await expect(getComputedStyle(canvas.getByRole("button", { name: "Show saved views" })).fontSize).not.toBe("0px");
  },
};
/** A phone (Rounded): the ladder is actions → words → folded. Where the actions no longer fit, the row folds but the
 * views keep their words (data-fit="folded", data-views="words"): Filter, Sort and ⋯ beside List, Board and Calendar,
 * whose hints stay off while their words show. Minimal keeps its own ladder (its views are words at every level). */
export const CompactViewWords: Story = {
  ...compact(430, "phoneLarge"),
  async play({ canvas, globals }) {
    const bar = toolbarOf(canvas);
    if (globals.theme === "minimal") {
      await expectOneRow(bar, "actions");
      await expect(bar).not.toHaveAttribute("data-views");
      return;
    }
    await expectOneRow(bar, "folded");
    await expect(bar).toHaveAttribute("data-views", "words");
    await expectViewsFirst(bar);
    const shown = [...bar.querySelectorAll<HTMLElement>(".td-subnav-seg, .td-subnav-action")].filter((b) => b.getClientRects().length > 0);
    await expect(shown.map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual(["List", "Board", "Calendar", "Filter (active)", "Sort", "More"]);
    for (const name of ["List", "Board", "Calendar"]) {
      const tab = canvas.getByRole("button", { name });
      await expect(getComputedStyle(tab).fontSize).not.toBe("0px");
      await expect(tab).not.toHaveClass("td-tooltip-labeled");
    }
  },
};
/** The saved-views row below the desktop class: the tabs and Save view alone, on one line. The toolbar's Views toggle
 * (or, folded, ⋯ More's "Saved views" row) already names the row and hides it, so the row's own "Views" label and
 * "Hide views" stay on the desktop. */
export const CompactSavedViews: Story = {
  ...compact(390, "phoneLarge"),
  args: { savedViewsOpen: true },
  async play({ canvas, canvasElement, userEvent }) {
    const row = canvas.getByRole("navigation", { name: "Saved views" });
    await expect(within(row).queryByRole("button", { name: "Hide views" })).not.toBeInTheDocument();
    await expect(row.querySelector(".td-chip-bar-label")).toBeNull();
    const middles = within(row).getAllByRole("button").map((b) => b.getBoundingClientRect()).map((r) => r.top + r.height / 2);
    await expect(Math.max(...middles) - Math.min(...middles)).toBeLessThanOrEqual(2);
    const bar = toolbarOf(canvas);
    await waitFor(() => expect(bar).toHaveAttribute("data-fit"));
    if (bar.getAttribute("data-fit") !== "folded") {
      await expect(canvas.getByRole("button", { name: "Hide saved views" })).toHaveAttribute("aria-expanded", "true");
      return;
    }
    // Folded, the toggle is a row of ⋯ More that says the row shows
    await expect(canvas.queryByRole("button", { name: "Hide saved views" })).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "More" }));
    const more = await within(canvasElement.ownerDocument.body).findByRole("menu", { name: "More actions" });
    await expect(within(more).getByRole("menuitem", { name: /^Saved views/ })).toHaveTextContent("Shown");
    await userEvent.keyboard("{Escape}");
  },
};
/** A narrow phone: Appearance, Members and Share fold into ⋯ More (in toolbar order). Its rows open the same panels (here a bottom sheet), and focus comes back to ⋯. */
export const CompactFolded: Story = {
  ...compact(360, "phone"),
  async play({ canvas, canvasElement, userEvent }) {
    const bar = toolbarOf(canvas);
    await expectOneRow(bar, "folded");
    await expectViewsFirst(bar);
    for (const name of ["Appearance", "Members", "Share"]) await expect(canvas.queryByRole("button", { name })).not.toBeInTheDocument();
    await expect(canvas.getByRole("button", { name: "Filter (active)" })).toBeVisible();
    const more = canvas.getByRole("button", { name: "More" });
    await expect(more).toHaveAttribute("data-tip", "More");
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(more);
    const menu = await page.findByRole("menu", { name: "More actions" });
    await expect(menu).toHaveAttribute("data-sheet", "true");
    await expect(within(menu).getAllByRole("menuitem").map((row) => row.textContent)).toEqual(["Saved views", "Appearance", "Members", "Share"]);
    await userEvent.click(within(menu).getByRole("menuitem", { name: "Members" }));
    const members = await page.findByRole("dialog", { name: "Project members and sharing" });
    await waitFor(() => expect(members.contains(canvasElement.ownerDocument.activeElement)).toBe(true));
    await waitFor(() => expect(page.queryByRole("menu", { name: "More actions" })).not.toBeInTheDocument());
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(page.queryByRole("dialog", { name: "Project members and sharing" })).not.toBeInTheDocument());
    await waitFor(() => expect(more).toHaveFocus());
    // Escape on the More menu itself also hands focus back to ⋯
    await userEvent.keyboard("{Enter}");
    await page.findByRole("menu", { name: "More actions" });
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(page.queryByRole("menu", { name: "More actions" })).not.toBeInTheDocument());
    await waitFor(() => expect(more).toHaveFocus());
  },
};
/** Folded on a tablet (a narrow window): the More menu and every panel it opens hang from ⋯, right-aligned under it, and give focus back to ⋯ when they close. */
export const CompactFoldedAnchored: Story = {
  ...compact(360, "tablet"),
  async play({ canvas, canvasElement, globals, userEvent }) {
    const bar = toolbarOf(canvas);
    await expectOneRow(bar, "folded");
    const more = canvas.getByRole("button", { name: "More" });
    const page = within(canvasElement.ownerDocument.body);
    const panels: Array<[string, () => Promise<HTMLElement>]> = [
      ["Appearance", () => page.findByRole("dialog", { name: "Appearance" })],
      ["Members", () => page.findByRole("dialog", { name: "Project members and sharing" })],
      ["Share", () => page.findByRole("menu", { name: "Share Project" })],
    ];
    for (const [row, find] of panels) {
      await userEvent.click(more);
      const menu = await page.findByRole("menu", { name: "More actions" });
      await expect(menu).not.toHaveAttribute("data-sheet");
      await userEvent.click(within(menu).getByRole("menuitem", { name: new RegExp(`^${row}`) }));
      const panel = await find();
      await expect(panel).not.toHaveAttribute("data-sheet");
      await expect(more).toHaveAttribute("data-panel-open", "true");
      // Assistive tech hears it too: ⋯ is expanded while the panel it opened hangs from it
      await expect(more).toHaveAttribute("aria-expanded", "true");
      // Minimal marks it as it marks the current view, with the 1px ink underline
      if (globals.theme === "minimal") await expect(getComputedStyle(more).backgroundImage).toContain("linear-gradient");
      await waitFor(() => {
        const anchor = more.getBoundingClientRect();
        const box = panel.getBoundingClientRect();
        expect(box.top).toBeGreaterThanOrEqual(anchor.bottom);
        expect(Math.abs(box.right - anchor.right)).toBeLessThanOrEqual(1);
      });
      await userEvent.keyboard("{Escape}");
      await waitFor(() => expect(panel).not.toBeInTheDocument());
      await waitFor(() => expect(more).toHaveFocus());
      await expect(more).not.toHaveAttribute("data-panel-open");
      await expect(more).toHaveAttribute("aria-expanded", "false");
    }
    // ⋯ looks pressed while a panel hangs from it, so a press closes the panel (as its own button's would), and the
    // next one opens the More menu
    for (const [row, find] of panels) {
      await userEvent.click(more);
      await userEvent.click(within(await page.findByRole("menu", { name: "More actions" })).getByRole("menuitem", { name: new RegExp(`^${row}`) }));
      const panel = await find();
      await userEvent.click(more);
      await waitFor(() => expect(panel).not.toBeInTheDocument());
      await expect(page.queryByRole("menu", { name: "More actions" })).not.toBeInTheDocument();
      await expect(more).not.toHaveAttribute("data-panel-open");
      await userEvent.click(more);
      await page.findByRole("menu", { name: "More actions" });
      await userEvent.keyboard("{Escape}");
      await waitFor(() => expect(page.queryByRole("menu", { name: "More actions" })).not.toBeInTheDocument());
    }
  },
};
/** The story's host: what a play function changes from outside, as the app does — a filter cleared by its shortcut
 * (the row's content changes), a menu opened by a shortcut. */
const host: { setFiltered?: (on: boolean) => void; setMenu?: (menu: SubNavbarMenu | null) => void } = {};
function HostedSubNavbar(args: SubNavbarProps) {
  const [filtered, setFiltered] = useState(!!args.filterActive);
  const [menu, setMenu] = useState<SubNavbarMenu | null>(null);
  useEffect(() => {
    host.setFiltered = setFiltered;
    host.setMenu = setMenu;
    return () => {
      host.setFiltered = undefined;
      host.setMenu = undefined;
    };
  }, []);
  return <SubNavbar {...args} filterActive={filtered} openMenu={menu} onOpenMenuChange={setMenu} />;
}
const frames = (n: number) => new Promise<void>((done) => {
  const step = (left: number) => (left ? requestAnimationFrame(() => step(left - 1)) : done());
  step(n);
});
/** What the row holds changes while it is folded (a filter cleared, Members arriving as the Project loads): the ladder
 * measures again from its roomiest level, but the levels only show and hide, so the open More menu stays open and
 * focus on ⋯ stays there. */
export const CompactFoldedContentChange: Story = {
  ...compact(320, "phone"),
  render: (args) => <HostedSubNavbar {...args} />,
  async play({ canvas, canvasElement, userEvent }) {
    const bar = toolbarOf(canvas);
    await expectOneRow(bar, "folded");
    const more = canvas.getByRole("button", { name: "More" });
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(more);
    const menu = await page.findByRole("menu", { name: "More actions" });
    await waitFor(() => expect(menu.contains(canvasElement.ownerDocument.activeElement)).toBe(true));
    host.setFiltered?.(false);
    // (The sheet hides the row from the accessibility tree meanwhile)
    await waitFor(() => expect(bar.querySelector('[data-menu="filter"]')).not.toHaveAttribute("data-active"));
    await frames(3);
    await expect(bar).toHaveAttribute("data-fit", "folded");
    await expect(menu).toBeInTheDocument();
    await expect(menu.contains(canvasElement.ownerDocument.activeElement)).toBe(true);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(more).toHaveFocus());
    host.setFiltered?.(true);
    await waitFor(() => expect(canvas.getByRole("button", { name: "Filter (active)" })).toBeVisible());
    await frames(3);
    await expect(more).toHaveFocus();
  },
};
/** A panel opened from the More menu, then another by its shortcut (F for Filter): focus goes into the new one and
 * stays there; only the closing panel's own focus goes back to ⋯. */
export const CompactFoldedShortcutHandoff: Story = {
  ...compact(320, "phone"),
  render: (args) => <HostedSubNavbar {...args} />,
  async play({ canvas, canvasElement, userEvent }) {
    const bar = toolbarOf(canvas);
    await expectOneRow(bar, "folded");
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: "More" }));
    await userEvent.click(within(await page.findByRole("menu", { name: "More actions" })).getByRole("menuitem", { name: "Appearance" }));
    const appearance = await page.findByRole("dialog", { name: "Appearance" });
    await waitFor(() => expect(appearance.contains(canvasElement.ownerDocument.activeElement)).toBe(true));
    host.setMenu?.("filter");
    const filter = await page.findByRole("dialog", { name: "Filter options" });
    await waitFor(() => expect(page.queryByRole("dialog", { name: "Appearance" })).not.toBeInTheDocument());
    await waitFor(() => expect(filter.contains(canvasElement.ownerDocument.activeElement)).toBe(true));
    await frames(3);
    await expect(filter.contains(canvasElement.ownerDocument.activeElement)).toBe(true);
  },
};
/** A touch screen (forced with html[data-force-touch]: Storybook's viewport only sets the width): the compact row's icon targets grow to 40px, which the ladder measures. */
export const CompactTouch: Story = {
  ...compact(360, "phoneLarge"),
  beforeEach() {
    const root = document.documentElement;
    root.setAttribute("data-force-touch", "true");
    applyViewportAttrs(getViewport());
    return () => {
      root.removeAttribute("data-force-touch");
      applyViewportAttrs(getViewport());
    };
  },
  async play({ canvas, globals }) {
    const bar = toolbarOf(canvas);
    await expectOneRow(bar, "folded");
    for (const name of ["Filter (active)", "Sort", "More"]) {
      const box = canvas.getByRole("button", { name }).getBoundingClientRect();
      await expect([box.width, box.height]).toEqual([40, 40]);
    }
    // The views are tabs, 40px tall: Rounded's a glyph in a 40px square, Minimal's still a word
    const list = canvas.getByRole("button", { name: "List" });
    const box = list.getBoundingClientRect();
    await expect(box.height).toBe(40);
    if (globals.theme === "minimal") await expect(getComputedStyle(list).fontSize).toBe("13px");
    else await expect(box.width).toBe(40);
    // Minimal keeps its last glyph on the edge of what holds the row (the page header's content edge): the row's
    // right margin gives back the 12px its 40px target has round the glyph
    if (globals.theme === "minimal") {
      const glyph = canvas.getByRole("button", { name: "More" }).querySelector("svg")!.getBoundingClientRect();
      const holder = bar.parentElement!;
      await expect(Math.round(holder.getBoundingClientRect().right - parseFloat(getComputedStyle(holder).paddingRight) - glyph.right)).toBe(0);
    }
  },
};
