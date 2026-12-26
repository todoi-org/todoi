import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, spyOn, waitFor, within } from "storybook/test";

import type { ActivityEntryView } from "./ActivityLog";
import { ProjectPanel, type PanelInvite, type PanelMember, type PanelProject } from "./ProjectPanel";

const PROJECT: PanelProject = {
  id: "p1",
  name: "Helicopter sales",
  icon: "rocket",
  color: "orange",
  description: "Quotes, demos and follow-ups for the Benelux market.",
  visibility: "shared",
  defaultView: "board",
  linkStatuses: true,
  groupId: "g1",
  groupName: "Helicopters Europe",
  keyPrefix: "HE",
  ownsGroup: true,
  url: "https://example.com/hs8d3kfw5t",
  role: "owner",
};
const MEMBERS: PanelMember[] = [
  { id: "u1", name: "Todoi", email: "info@todoi.org", color: "var(--label-teal)", role: "owner" },
  { id: "u2", name: "Sam Vale", email: "sam@todoi.org", color: "var(--label-orange)", role: "admin" },
  { id: "u3", name: "Jan Novak", color: "var(--label-blue)", role: "viewer" },
];
// ProjectPanel does not pass `now` to its ActivityLog, so entries are relative to the story's load time.
const ago = (minutes: number) => new Date(Date.now() - minutes * 60000).toISOString();
const ACTIVITY: ActivityEntryView[] = [
  { id: "a1", type: "item", actor: "Todoi", actorColor: "var(--label-teal)", text: "moved the quote to Doing", key: "HE-115", time: ago(5) },
  { id: "a2", type: "member", actor: "Sam Vale", actorColor: "var(--label-orange)", text: "invited jan@todoi.org as a viewer", time: ago(60 * 30) },
];

const meta = {
  title: "Project/ProjectPanel",
  component: ProjectPanel,
  args: { open: true, project: PROJECT, members: MEMBERS, activity: ACTIVITY, archivedCount: 3, currentUserId: "u1", onChange: fn(), onAction: fn(), onChangeRole: fn(), onRemoveMember: fn(), onInvite: fn(), onOpenEntry: fn(), onClose: fn() },
  parameters: { docs: { description: { component: "The Project's settings in one scrolling Dialog: Name, Access, Members, Defaults, Appearance, Activity, then Leave and archive. The caller owns the Project, members and activity and applies each patch from onChange. A rejected promise reverts the field. The viewer's `project.role` decides what is editable. Destructive rows confirm inline, and `section` scrolls to Members or Activity on open." } } },
} satisfies Meta<typeof ProjectPanel>;
export default meta;
type Story = StoryObj<typeof meta>;

const panelOf = async (canvasElement: HTMLElement) => {
  const dialog = await within(canvasElement.ownerDocument.body).findByRole("dialog", { name: /Helicopter sales/ });
  await waitFor(() => expect(dialog).toBeVisible());
  return within(dialog);
};

export const Owner: Story = {
  async play({ args, canvasElement, globals, userEvent }) {
    const panel = await panelOf(canvasElement);
    // Rounded offers the icon in the header and under Appearance; Minimal shows no project icons.
    await expect(panel.queryAllByRole("button", { name: "Change icon and color" })).toHaveLength(globals.theme === "minimal" ? 0 : 2);
    const name = panel.getByRole("textbox", { name: "Project name" });
    await userEvent.clear(name);
    await userEvent.type(name, "Helicopter sales Benelux{Enter}");
    await expect(args.onChange).toHaveBeenCalledWith({ name: "Helicopter sales Benelux" });
    await userEvent.click(panel.getByRole("switch", { name: "Status follows List" }));
    await expect(args.onChange).toHaveBeenLastCalledWith({ linkStatuses: false });
  },
};
/** The Project's background under Appearance, in every theme: the tile wears it, a pick patches it */
export const Background: Story = {
  args: { project: { ...PROJECT, background: "teal" } },
  async play({ args, canvasElement, userEvent }) {
    const panel = await panelOf(canvasElement);
    const appearance = within(panel.getByRole("region", { name: "Appearance" }));
    const tile = appearance.getByRole("button", { name: "Change background color" });
    await expect(tile.style.background).toBe("var(--project-bg-teal)");
    await userEvent.click(tile);
    const row = within(await within(canvasElement.ownerDocument.body).findByRole("group", { name: "Background color" }));
    await expect(row.getByRole("button", { name: "Teal" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(row.getByRole("button", { name: "None" }));
    await expect(args.onChange).toHaveBeenLastCalledWith({ background: null });
  },
};
/** An Editor reads the background but can't change it, as with the icon */
export const BackgroundReadOnly: Story = {
  args: { project: { ...PROJECT, background: "pink", role: "editor" } },
  async play({ canvasElement }) {
    const panel = await panelOf(canvasElement);
    await expect(within(panel.getByRole("region", { name: "Appearance" })).getByRole("button", { name: "Change background color" })).toBeDisabled();
  },
};
/** The Item ID prefix belongs to the group: the link and the value beside it both open where it is changed, and the row keeps one control and one tab stop. */
export const GroupItemIdPrefix: Story = {
  async play({ args, canvasElement, userEvent }) {
    const panel = await panelOf(canvasElement);
    const defaults = within(panel.getByRole("region", { name: "Defaults" }));
    const link = defaults.getByRole("button", { name: "Change the Item ID prefix set at group level" });
    const value = defaults.getByText("HE-");
    await expect(defaults.getAllByRole("button")).toEqual([link]);
    await expect(value).not.toHaveAttribute("tabindex");
    await expect(getComputedStyle(value).cursor).toBe("pointer");
    await userEvent.click(value);
    await expect(args.onAction).toHaveBeenCalledTimes(1);
    await expect(args.onAction).toHaveBeenLastCalledWith("open-group-settings");
    await userEvent.click(link);
    await expect(args.onAction).toHaveBeenCalledTimes(2);
    await expect(args.onAction).toHaveBeenLastCalledWith("open-group-settings");
  },
};
/** Someone who doesn't own the group (a Project shared from another account's group) reads the prefix and where it is set: no link, nothing that acts. */
export const GroupItemIdPrefixNotOwner: Story = {
  args: { project: { ...PROJECT, role: "editor", ownsGroup: false }, currentUserId: "u4" },
  async play({ args, canvasElement, userEvent }) {
    const panel = await panelOf(canvasElement);
    const defaults = within(panel.getByRole("region", { name: "Defaults" }));
    await expect(defaults.getByText("Item ID prefix set at group level")).toBeVisible();
    await expect(defaults.queryAllByRole("button")).toHaveLength(0);
    const value = defaults.getByText("HE-");
    await expect(getComputedStyle(value).cursor).not.toBe("pointer");
    await userEvent.click(value);
    await expect(args.onAction).not.toHaveBeenCalled();
  },
};
export const ConfirmDelete: Story = {
  async play({ args, canvasElement, userEvent }) {
    const panel = await panelOf(canvasElement);
    await userEvent.click(panel.getByRole("button", { name: "Delete" }));
    await expect(panel.getByText("Delete “Helicopter sales”?")).toBeVisible();
    await userEvent.click(panel.getByRole("button", { name: "Delete" }));
    await expect(args.onAction).toHaveBeenCalledWith("delete");
  },
};
export const InviteMember: Story = {
  args: { section: "members" },
  async play({ args, canvasElement, userEvent }) {
    const panel = await panelOf(canvasElement);
    const invite = panel.getByRole("button", { name: "Invite" });
    await expect(invite).toBeDisabled();
    await userEvent.type(panel.getByRole("textbox", { name: "Invite by email" }), "noor@todoi.org");
    await userEvent.click(invite);
    await expect(args.onInvite).toHaveBeenCalledWith("noor@todoi.org", "editor", true);
    await waitFor(() => expect(panel.getByRole("textbox", { name: "Invite by email" })).toHaveValue(""));
    // Unticked, the invite goes without an email, and stays so for the next address
    const email = panel.getByRole("checkbox", { name: "Email the invite" });
    await expect(email).toBeChecked();
    await userEvent.click(email);
    await userEvent.type(panel.getByRole("textbox", { name: "Invite by email" }), "sam@todoi.org{Enter}");
    await expect(args.onInvite).toHaveBeenLastCalledWith("sam@todoi.org", "editor", false);
    await expect(email).not.toBeChecked();
    await userEvent.click(panel.getByRole("button", { name: "Remove Jan Novak" }));
    await expect(args.onRemoveMember).toHaveBeenCalledWith(expect.objectContaining({ id: "u3" }));
  },
};
export const InviteFails: Story = {
  args: { section: "members", onInvite: fn(() => Promise.reject(new Error("that address already has access"))) },
  async play({ canvasElement, userEvent }) {
    const panel = await panelOf(canvasElement);
    await userEvent.type(panel.getByRole("textbox", { name: "Invite by email" }), "sam@todoi.org{Enter}");
    await expect(await panel.findByText(/Couldn't invite: that address already has access/)).toBeVisible();
    await expect(panel.getByRole("textbox", { name: "Invite by email" })).toHaveValue("sam@todoi.org");
  },
};
const INVITE_LINK: PanelInvite = { code: "link1", email: null, role: "editor", url: "https://example.com/i/link1", expiresAt: "2099-01-02T00:00:00.000Z", reusable: true, uses: 3 };
/** Members › Invite link, before there is one: pick Editor or Viewer (never Admin) and Create link, which copies it. */
export const InviteLink: Story = {
  args: { section: "members", invites: [], onRevokeInvite: fn(async () => {}), onMakeInviteLink: fn(async () => ({ url: "https://example.com/i/link1" })), onInviteLinkRole: fn(async () => {}) },
  async play({ args, canvasElement, userEvent }) {
    const write = spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    try {
      const panel = await panelOf(canvasElement);
      await expect(panel.getByText("One link several people can join with. Its preview names the Project.")).toBeVisible();
      await userEvent.click(panel.getByRole("combobox", { name: "Invite link role" }));
      const page = within(canvasElement.ownerDocument.body);
      const viewer = await page.findByRole("option", { name: /Viewer.*Read only/ });
      await waitFor(() => expect(viewer).toBeVisible());
      await expect(page.queryByRole("option", { name: /Admin/ })).not.toBeInTheDocument();
      await userEvent.click(viewer);
      await userEvent.click(panel.getByRole("button", { name: "Create link" }));
      await expect(args.onMakeInviteLink).toHaveBeenCalledWith("viewer");
      await waitFor(() => expect(write).toHaveBeenCalledWith("https://example.com/i/link1"));
    } finally {
      write.mockRestore();
    }
  },
};
/** With a link: how many joined and when it ends, its role changed in place, Copy link, and Reset, which asks first.
 * Pending invites lists the other invites only: the link has this row. */
export const InviteLinkShared: Story = {
  args: { section: "members", invites: [INVITE_LINK, { code: "inv1", email: "noor@company.com", role: "admin", url: "https://example.com/i/inv1", expiresAt: "2099-01-02T00:00:00.000Z" }], onRevokeInvite: fn(async () => {}), onMakeInviteLink: fn(async () => ({ url: "https://example.com/i/link2" })), onInviteLinkRole: fn(async () => {}) },
  async play({ args, canvasElement, userEvent }) {
    const write = spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    try {
      const panel = await panelOf(canvasElement);
      await expect(panel.getByText("3 joined · Expires Jan 2, 2099")).toBeVisible();
      const pending = within(panel.getByRole("region", { name: "Pending invites" }));
      await expect(pending.queryByText("Anyone with the link")).not.toBeInTheDocument();
      await expect(pending.getAllByRole("button", { name: "Revoke" })).toHaveLength(1);
      await expect(pending.getByText("Admin · Expires Jan 2, 2099")).toBeVisible();
      const row = within(panel.getByText("Invite link").closest<HTMLElement>("[data-setting]")!);
      await userEvent.click(row.getByRole("button", { name: "Copy link" }));
      await waitFor(() => expect(write).toHaveBeenCalledWith("https://example.com/i/link1"));
      await userEvent.click(row.getByRole("combobox", { name: "Invite link role" }));
      await userEvent.click(await within(canvasElement.ownerDocument.body).findByRole("option", { name: /Viewer/ }));
      await expect(args.onInviteLinkRole).toHaveBeenCalledWith(expect.objectContaining({ code: "link1" }), "viewer");
      // Reset asks first: the link people already have stops working
      await userEvent.click(row.getByRole("button", { name: "Reset" }));
      await expect(row.getByText("Reset the link? The one you shared stops working.")).toBeVisible();
      await expect(args.onMakeInviteLink).not.toHaveBeenCalled();
      await userEvent.click(row.getByRole("button", { name: "Reset link" }));
      await expect(args.onMakeInviteLink).toHaveBeenCalledWith("editor");
      await waitFor(() => expect(write).toHaveBeenLastCalledWith("https://example.com/i/link2"));
    } finally {
      write.mockRestore();
    }
  },
};
/** A link that added all the people it may: no more copying, Reset starts a new one. */
export const InviteLinkFull: Story = {
  args: { section: "members", invites: [{ ...INVITE_LINK, uses: 100 }], onRevokeInvite: fn(async () => {}), onMakeInviteLink: fn(async () => ({ url: "https://example.com/i/link2" })) },
  async play({ canvasElement }) {
    const panel = await panelOf(canvasElement);
    await expect(panel.getByText("100 joined, the most for one link. Reset it to invite more people.")).toBeVisible();
    const row = within(panel.getByText("Invite link").closest<HTMLElement>("[data-setting]")!);
    await expect(row.getByRole("button", { name: "Copy link" })).toBeDisabled();
    // The link alone is no pending invite: no such section
    await expect(panel.queryByRole("region", { name: "Pending invites" })).not.toBeInTheDocument();
  },
};
/** "Invite members…": the email field has focus; Enter on a partial address says why nothing happened; the roles say what they allow */
export const InviteFocusAndHelp: Story = {
  args: { section: "members" },
  async play({ args, canvasElement, userEvent }) {
    const panel = await panelOf(canvasElement);
    const field = panel.getByRole("textbox", { name: "Invite by email" });
    await waitFor(() => expect(field).toHaveFocus());
    await userEvent.keyboard("ben@{Enter}");
    await expect(await panel.findByText(/Enter a full email address/)).toBeVisible();
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(args.onInvite).not.toHaveBeenCalled();
    await userEvent.keyboard("example.com");
    await expect(panel.queryByText(/Enter a full email address/)).not.toBeInTheDocument();
    await userEvent.click(panel.getByRole("combobox", { name: "Invite role" }));
    const page = within(canvasElement.ownerDocument.body);
    const viewer = await page.findByRole("option", { name: /Viewer.*Read only/ });
    await waitFor(() => expect(viewer).toBeVisible());
    await userEvent.click(page.getByRole("option", { name: /Admin/ }));
    await userEvent.click(panel.getByRole("button", { name: "Invite" }));
    await expect(args.onInvite).toHaveBeenCalledWith("ben@example.com", "admin", true);
  },
};
/** Opened at Activity: the body scrolls to it, and the danger zone comes after it, ending the dialog. */
export const OpensAtActivity: Story = {
  args: { section: "activity" },
  async play({ canvasElement }) {
    const panel = await panelOf(canvasElement);
    const order = [...panel.getAllByRole("region")].map((s) => s.getAttribute("data-section"));
    await expect(order.slice(-2)).toEqual(["activity", "danger"]);
    const activity = panel.getByRole("region", { name: "Activity" });
    const body = activity.closest<HTMLElement>(".td-dialog-body")!;
    await waitFor(() => expect(body.scrollTop).toBeGreaterThan(0));
    // At the top of the body, unless the body ran out of room to scroll first.
    const top = activity.getBoundingClientRect().top - body.getBoundingClientRect().top;
    await expect(top < 24 || body.scrollTop >= body.scrollHeight - body.clientHeight - 1).toBe(true);
    await expect(top).toBeGreaterThanOrEqual(0);
  },
};
/** A viewer sees the settings read-only and can only leave. */
export const Viewer: Story = {
  args: { project: { ...PROJECT, role: "viewer" }, currentUserId: "u3" },
  async play({ args, canvasElement, userEvent }) {
    const panel = await panelOf(canvasElement);
    await expect(panel.getByRole("textbox", { name: "Project name" })).toBeDisabled();
    await expect(panel.queryByRole("button", { name: "Archive" })).not.toBeInTheDocument();
    await expect(panel.getByText("Only admins can invite people or change roles.")).toBeVisible();
    await userEvent.click(panel.getByRole("button", { name: "Leave" }));
    await userEvent.click(panel.getByRole("button", { name: "Leave" }));
    await expect(args.onAction).toHaveBeenCalledWith("leave");
  },
};
export const Closes: Story = {
  async play({ args, canvasElement, userEvent }) {
    const panel = await panelOf(canvasElement);
    await userEvent.click(panel.getByRole("button", { name: "Close Project settings" }));
    await expect(args.onClose).toHaveBeenCalledWith("close");
  },
};
