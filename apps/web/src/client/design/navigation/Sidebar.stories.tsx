import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState, type ComponentProps } from "react";
import { expect, fn, waitFor, within } from "storybook/test";

import { DEFAULT_NAV, ITEM_DRAG_TYPE, Sidebar, type SidebarGroup } from "./Sidebar";
import { moveProject } from "./sidebarArrangement";

const GROUPS: SidebarGroup[] = [
  { id: "g1", name: "Helicopters Europe", projects: [{ id: "p1", name: "Helicopter sales", icon: "rocket", color: "var(--icon-orange)", iconColor: "orange", count: 24 }, { id: "p2", name: "Maintenance plans", icon: "wrench", color: "var(--icon-teal)", iconColor: "teal" }] },
  { id: "g2", name: "Internal", projects: [{ id: "p3", name: "Marketing site", icon: "globe", color: "var(--icon-blue)", iconColor: "blue" }, { id: "p4", name: "Hiring the next support engineer for the Benelux team", icon: "users", color: "var(--icon-pink)", iconColor: "pink" }] },
];

const meta = {
  title: "Navigation/Sidebar",
  component: Sidebar,
  // The rail sits beside the page (its header, then the content) and fills the window's height.
  decorators: [(Story) => <div style={{ display: "flex", height: "100vh", background: "var(--chrome-canvas)" }}><div style={{ flex: 1 }} /><Story /></div>],
  args: {
    groups: GROUPS,
    navItems: DEFAULT_NAV,
    activeId: "p1",
    side: "right",
    onSelect: fn(),
    onAdd: fn(),
    onNavAdd: fn(),
    onProjectRename: fn(),
    onProjectIconChange: fn(),
    onProjectColorChange: fn(),
    onProjectAction: fn(),
    onClose: fn(),
  },
  parameters: {
    layout: "fullscreen",
    docs: { description: { component: "The chrome rail of project groups and the Projects / Project groups / Inbox rows. The host owns the selection, collapse and every mutation through callbacks; the rail keeps only group expansion, the inline rename draft and drag state. Pass `modal` below the desktop class to get the same rail as a Base UI Dialog sheet, and `onItemDrop` to make project rows drop targets for Inbox items." } },
  },
} satisfies Meta<typeof Sidebar>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Rail: Story = {
  async play({ args, canvas, globals, userEvent }) {
    await expect(canvas.getByRole("button", { name: "Helicopter sales 24" })).toHaveAttribute("aria-current", "true");
    await userEvent.click(canvas.getByRole("button", { name: "Marketing site" }));
    await expect(args.onSelect).toHaveBeenCalledWith("p3");
    const header = canvas.getByRole("button", { name: "Internal" });
    await userEvent.click(header);
    await expect(header).toHaveAttribute("aria-expanded", "false");
    await expect(canvas.queryByRole("button", { name: "Marketing site" })).not.toBeInTheDocument();
    // Minimal hides the group header's + (its CSS sets display: none); Rounded shows it on hover and focus.
    if (globals.theme === "minimal") await expect(canvas.queryByRole("button", { name: "Add a Project to Helicopters Europe" })).not.toBeInTheDocument();
    else {
      await userEvent.click(canvas.getByRole("button", { name: "Add a Project to Helicopters Europe" }));
      await expect(args.onAdd).toHaveBeenCalledWith("g1");
    }
    await userEvent.click(canvas.getByRole("button", { name: "Add Item to the Inbox" }));
    await expect(args.onNavAdd).toHaveBeenCalledWith("inbox");
  },
};
/** Unread Inbox Items: a count at the Inbox row's end, which its + replaces on hover */
export const InboxUnread: Story = {
  args: { navItems: DEFAULT_NAV.map((n) => (n.id === "inbox" ? { ...n, unread: 3 } : n)) },
  async play({ canvas }) {
    // The name is the row's own words, and no hint on hover
    const row = canvas.getByRole("button", { name: "Inbox 3 unread" });
    for (const name of ["Projects", "Project groups", "Inbox 3 unread"]) await expect(canvas.getByRole("button", { name })).not.toHaveAttribute("data-tip");
    const badge = within(row).getByRole("img", { name: "3 unread" });
    await expect(badge).toHaveTextContent("3");
    await expect(badge).toBeVisible();
  },
};
/** The project first (Rename, Change icon, Duplicate), then Project settings; Archive and Delete apart. */
export const ProjectMenu: Story = {
  async play({ args, canvas, canvasElement, userEvent }) {
    const trigger = canvas.getByRole("button", { name: "Settings for Maintenance plans" });
    await userEvent.click(trigger);
    const page = within(canvasElement.ownerDocument.body);
    const menu = await page.findByRole("menu");
    await waitFor(() => expect(menu).toBeVisible());
    await expect(within(menu).getAllByRole("menuitem").map((r) => r.textContent)).toEqual(["Rename", "Change icon", "Duplicate", "Project settings", "Archive", "Delete"]);
    await userEvent.click(within(menu).getByRole("menuitem", { name: "Archive" }));
    await expect(args.onProjectAction).toHaveBeenCalledWith("p2", "archive");
    await waitFor(() => expect(page.queryByRole("menu")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};
/** The menu offers what the viewer's role may do: an Admin can't delete, an Editor or Viewer can't rename, change the icon, archive or delete. */
export const ProjectMenuByRole: Story = {
  args: { groups: [{ id: "g1", name: "Helicopters Europe", projects: [{ id: "p1", name: "Helicopter sales", icon: "rocket", role: "admin" }, { id: "p2", name: "Maintenance plans", icon: "wrench", role: "viewer" }] }] },
  async play({ canvas, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    const rows = async (project: string) => {
      await userEvent.click(canvas.getByRole("button", { name: `Settings for ${project}` }));
      const menu = await page.findByRole("menu");
      await waitFor(() => expect(menu).toBeVisible());
      const names = within(menu).getAllByRole("menuitem").map((r) => r.textContent);
      await userEvent.keyboard("{Escape}");
      await waitFor(() => expect(page.queryByRole("menu")).not.toBeInTheDocument());
      return names;
    };
    await expect(await rows("Helicopter sales")).toEqual(["Rename", "Change icon", "Duplicate", "Project settings", "Archive"]);
    await expect(await rows("Maintenance plans")).toEqual(["Duplicate", "Project settings"]);
  },
};
export const RenameProject: Story = {
  async play({ args, canvas, canvasElement, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: "Settings for Marketing site" }));
    await userEvent.click(await within(canvasElement.ownerDocument.body).findByRole("menuitem", { name: "Rename" }));
    const field = await canvas.findByRole("textbox", { name: "Rename Marketing site" });
    await waitFor(() => expect(field).toHaveFocus());
    await userEvent.clear(field);
    await userEvent.type(field, "Website{Enter}");
    await expect(args.onProjectRename).toHaveBeenCalledWith("p3", "Website");
  },
};
/** ⋯ › Change icon: the Project's own glyphs (Kanban, the automatic one, first) before "…"; where the theme draws project
 * colors (Rounded), the icon-color row a List's picker has: the pick shows as pressed and keeps the
 * picker open for an icon. Minimal draws one ink, so it keeps Automatic. */
export const ChangeIcon: Story = {
  async play({ args, canvas, canvasElement, globals, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: "Settings for Helicopter sales" }));
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByRole("menuitem", { name: "Change icon" }));
    const tiles = within(await page.findByRole("group", { name: "Basic icons" })).getAllByRole("button");
    await expect(tiles.map((t) => t.getAttribute("aria-label"))).toEqual(["Kanban", "Globe", "Megaphone", "Package", "Wrench", "Rocket", "Star", "Flag", "Calendar", "Book open", "Camera", "More icons"]);
    if (globals.theme === "minimal") {
      await expect(page.queryByRole("group", { name: "Icon color" })).not.toBeInTheDocument();
      await expect(page.getByRole("button", { name: /^Automatic/ })).toBeInTheDocument();
    } else {
      const colors = within(await page.findByRole("group", { name: "Icon color" }));
      await expect(colors.getAllByRole("button")).toHaveLength(12);
      await expect(colors.getByRole("button", { name: "Orange" })).toHaveAttribute("aria-pressed", "true");
      await userEvent.click(colors.getByRole("button", { name: "Lime" }));
      await expect(args.onProjectColorChange).toHaveBeenCalledWith("p1", "lime");
      await expect(page.getByRole("menu")).toBeInTheDocument();
    }
    await userEvent.click(await page.findByRole("button", { name: "Rocket" }));
    await expect(args.onProjectIconChange).toHaveBeenCalledWith("p1", "rocket");
    await waitFor(() => expect(page.queryByRole("menu")).not.toBeInTheDocument());
  },
};
/** ↑ / ↓ step between the visible Project and link rows, passing over group headers (and a closed group's projects),
 * Home / End go to the ends, and nothing wraps; the row stepped to opens, and focus on a project
 * row starts loading it. ← / → reach a row's own buttons and fold a group, and ↓ past the last row
 * reaches the links under the rows; those only move focus. */
export const ArrowKeys: Story = {
  args: { onIntent: fn() },
  async play({ args, canvas, canvasElement, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: "Helicopter sales 24" }));
    await userEvent.keyboard("{ArrowDown}");
    await expect(canvas.getByRole("button", { name: "Maintenance plans" })).toHaveFocus();
    await expect(args.onIntent).toHaveBeenLastCalledWith("p2");
    await expect(args.onSelect).toHaveBeenLastCalledWith("p2");
    await userEvent.keyboard("{ArrowDown}");
    await expect(canvas.getByRole("button", { name: "Marketing site" })).toHaveFocus();
    await expect(args.onSelect).toHaveBeenLastCalledWith("p3");
    // Helicopter sales is the open page already, and nothing above it but its group's header
    await userEvent.keyboard("{ArrowUp}{ArrowUp}{ArrowUp}");
    await expect(canvas.getByRole("button", { name: "Helicopter sales 24" })).toHaveFocus();
    await expect(args.onSelect).toHaveBeenLastCalledWith("p2");
    await userEvent.click(canvas.getByRole("button", { name: "Internal" }));
    await expect(canvas.getByRole("button", { name: "Internal" })).toHaveAttribute("aria-expanded", "false");
    await userEvent.keyboard("{ArrowDown}");
    await expect(canvas.getByRole("button", { name: /^Projects\b/ })).toHaveFocus();
    await expect(args.onSelect).toHaveBeenLastCalledWith("projects");
    await userEvent.keyboard("{End}");
    await expect(canvas.getByRole("button", { name: /^Inbox/ })).toHaveFocus();
    await expect(args.onSelect).toHaveBeenLastCalledWith("inbox");
    // Past the last row there is nothing to step to
    await userEvent.keyboard("{ArrowDown}");
    await expect(canvas.getByRole("button", { name: /^Inbox/ })).toHaveFocus();
    await userEvent.keyboard("{Home}");
    await expect(canvas.getByRole("button", { name: "Helicopter sales 24" })).toHaveFocus();
    // → the row's own ⋯ and ← back; ← again its group's header, which ← folds and → unfolds
    await userEvent.keyboard("{ArrowDown}");
    const first = canvas.getByRole("button", { name: "Maintenance plans" });
    await userEvent.keyboard("{ArrowRight}");
    await expect(canvas.getByRole("button", { name: "Settings for Maintenance plans" })).toHaveFocus();
    // ↑ / ↓ on a menu's button step to the rows around it and never open the menu
    await userEvent.keyboard("{ArrowDown}");
    await expect(canvas.getByRole("button", { name: /^Projects\b/ })).toHaveFocus();
    await expect(within(canvasElement.ownerDocument.body).queryByRole("menu")).not.toBeInTheDocument();
    await userEvent.keyboard("{ArrowUp}{ArrowRight}");
    await expect(canvas.getByRole("button", { name: "Settings for Maintenance plans" })).toHaveFocus();
    await userEvent.keyboard("{ArrowLeft}");
    await expect(first).toHaveFocus();
    await userEvent.keyboard("{ArrowLeft}");
    const head = canvas.getAllByRole("button", { expanded: true })[0]!;
    await expect(head).toHaveFocus();
    await userEvent.keyboard("{ArrowLeft}");
    await expect(head).toHaveAttribute("aria-expanded", "false");
    await userEvent.keyboard("{ArrowRight}");
    await expect(head).toHaveAttribute("aria-expanded", "true");
    await expect(args.onSelect).toHaveBeenLastCalledWith("p2");
  },
};
export const DropInboxItem: Story = {
  args: { activeId: "inbox", onItemDrop: fn() },
  async play({ args, canvas }) {
    const row = canvas.getByRole("button", { name: "Maintenance plans" });
    const dataTransfer = new DataTransfer();
    dataTransfer.setData(ITEM_DRAG_TYPE, "item-42");
    row.dispatchEvent(new DragEvent("dragenter", { bubbles: true, cancelable: true, dataTransfer }));
    row.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer }));
    await expect(await canvas.findByText("Drop on a Project to file it")).toBeVisible();
    await waitFor(() => expect(row).toHaveAttribute("data-drop", "true"));
    row.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
    await expect(args.onItemDrop).toHaveBeenCalledWith("p2", "item-42");
    await waitFor(() => expect(canvas.queryByText("Drop on a Project to file it")).not.toBeInTheDocument());
  },
};
export const DockedLeft: Story = {
  args: { side: "left" },
  decorators: [(Story) => <div style={{ display: "flex", height: "100vh", background: "var(--chrome-canvas)" }}><Story /><div style={{ flex: 1 }} /></div>],
};
export const Collapsed: Story = {
  args: { collapsed: true },
  async play({ canvasElement }) {
    // Collapsed, the rail stays mounted at width 0 and leaves the accessibility tree.
    await expect(canvasElement.querySelector("aside")).toHaveAttribute("aria-hidden", "true");
  },
};
/** Phone: the same rail as a full-height modal sheet. */
export const ModalSheet: Story = {
  args: { modal: true },
  async play({ args, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    const sheet = await page.findByRole("dialog", { name: "Sidebar" });
    await waitFor(() => expect(sheet).toBeVisible());
    await userEvent.click(within(sheet).getByRole("button", { name: "Marketing site" }));
    await expect(args.onSelect).toHaveBeenCalledWith("p3");
    await userEvent.keyboard("{ArrowDown}");
    await expect(within(sheet).getByRole("button", { name: "Hiring the next support engineer for the Benelux team" })).toHaveFocus();
    // A pick closes the sheet, so here the arrows only move focus
    await expect(args.onSelect).toHaveBeenCalledOnce();
    await userEvent.keyboard("{Escape}");
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};
/** The rail with the host's side of reordering: the order and the groups live here, as the app keeps them per account. */
function Reorderable(props: ComponentProps<typeof Sidebar>) {
  const [groups, setGroups] = useState(GROUPS);
  const [order, setOrder] = useState<string[]>([]);
  return (
    <Sidebar
      {...props}
      groups={groups}
      order={order}
      onReorder={(next) => {
        props.onReorder?.(next);
        setOrder(next);
      }}
      onProjectMove={(id, gid, index) => {
        props.onProjectMove?.(id, gid, index);
        setGroups((g) => moveProject(g, id, gid, index));
      }}
    />
  );
}

export const Reorder: Story = {
  args: { onReorder: fn(), onProjectMove: fn(), canMoveProject: (_id: string, gid: string) => gid !== "g2" },
  render: (args) => <Reorderable {...args} />,
  parameters: {
    docs: {
      description: {
        story:
          "Desktop reordering: drag a group header, a nav row or a project row (a 2px line marks where it lands; a project lands only inside a group), or press Alt+↑ / Alt+↓ on a focused row. A project at the edge of its group steps into the neighbouring group — only where `canMoveProject` allows it (here: not into Internal). The host stores the order; the app keeps it per account.",
      },
    },
  },
  async play({ args, canvas, userEvent }) {
    const group = canvas.getByRole("button", { name: "Helicopters Europe" });
    await expect(group).toHaveAttribute("aria-keyshortcuts", "Alt+ArrowUp Alt+ArrowDown");
    group.focus();
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    await expect(args.onReorder).toHaveBeenCalledWith(["g2", "g1", "projects", "groups", "inbox"]);
    await waitFor(() => expect(canvas.getByRole("button", { name: "Helicopters Europe" })).toHaveFocus());
    // A project moves inside its group, then stops at the edge: Internal (now above) is not allowed
    canvas.getByRole("button", { name: "Maintenance plans" }).focus();
    await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
    await expect(args.onProjectMove).toHaveBeenLastCalledWith("p2", "g1", 0);
    await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
    await expect(args.onProjectMove).toHaveBeenCalledOnce();
  },
};

