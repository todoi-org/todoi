import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, waitFor, within } from "storybook/test";

import type { ProjectVisibility } from "../../../shared/enums";
import { Button } from "../core/Button";
import { Popover, usePopover } from "../core/Popover";
import type { PanelInvite, PanelMember } from "../project/ProjectPanel";
import { MembersMenu, type MembersMenuProps } from "./MembersMenu";

const MEMBERS: PanelMember[] = [
  { id: "u1", name: "Todoi", email: "info@todoi.org", color: "var(--label-teal)", role: "owner" },
  { id: "u2", name: "Sam Vale", email: "sam@todoi.org", color: "var(--label-orange)", role: "admin" },
  { id: "u3", name: "Noor El Amrani", email: "noor@todoi.org", color: "var(--label-pink)", role: "editor" },
  { id: "u4", name: "Jan Novak", color: "var(--label-blue)", role: "viewer" },
];

const INVITES: PanelInvite[] = [
  { code: "inv1", email: "hi@max.example", role: "admin", url: "https://example.com/invite/inv1", expiresAt: "2099-01-02T00:00:00.000Z" },
  { code: "inv2", email: "noor@company.com", role: "editor", url: "https://example.com/invite/inv2", expiresAt: "2099-01-02T00:00:00.000Z" },
];

// MembersMenu is a Popover body (its Invite row is a PopoverClose), so the story hosts it the way the
// SubNavbar does: a toolbar-tier dialog Popover. The host owns visibility.
function MembersPopover(args: MembersMenuProps) {
  const pop = usePopover();
  const [visibility, setVisibility] = useState<ProjectVisibility>(args.visibility);
  // A revoked invite leaves the list, as the host's refetch does
  const [invites, setInvites] = useState(args.invites);
  return (
    <Popover open={pop.open} onOpenChange={pop.setOpen} tier="toolbar" role="dialog" aria-label="Project members and sharing" width={320} className="td-popover-flush" trigger={<Button icon="users">Members</Button>}>
      <MembersMenu
        {...args}
        visibility={visibility}
        invites={invites}
        onRevokeInvite={
          args.onRevokeInvite
            ? async (invite) => {
                await args.onRevokeInvite!(invite);
                setInvites((list) => list?.filter((i) => i.code !== invite.code));
              }
            : undefined
        }
        onVisibilityChange={(v) => {
          setVisibility(v);
          args.onVisibilityChange(v);
        }}
      />
    </Popover>
  );
}

const meta = {
  title: "Navigation/MembersMenu",
  component: MembersMenu,
  render: (args) => <MembersPopover {...args} />,
  args: { members: MEMBERS, currentUserId: "u1", canManage: true, visibility: "private", url: "https://example.com/hk4r7wq2mz", onVisibilityChange: fn(), onChangeRole: fn(), onInvite: fn() },
  parameters: { docs: { description: { component: "The Members action's panel: the roster with roles, Invite members, Member settings & roles, the Visibility radio group and the copyable project link. It must render inside a Popover (SubNavbar's `membersMenu`), because Invite closes it via PopoverClose. The host owns members, roles and visibility; canManage unlocks the role pickers and visibility." } } },
} satisfies Meta<typeof MembersMenu>;
export default meta;
type Story = StoryObj<typeof meta>;

const openMenu = async (canvasElement: HTMLElement, userEvent: { click: (el: Element) => Promise<void> }) => {
  await userEvent.click(within(canvasElement).getByRole("button", { name: "Members" }));
  const page = within(canvasElement.ownerDocument.body);
  const dialog = await page.findByRole("dialog", { name: "Project members and sharing" });
  await waitFor(() => expect(dialog).toBeVisible());
  return { page, dialog: within(dialog) };
};

export const Admin: Story = {
  async play({ args, canvasElement, userEvent }) {
    const { dialog, page } = await openMenu(canvasElement, userEvent);
    await expect(dialog.getByText("Todoi (you)")).toBeVisible();
    // The project link is the menu's last part
    await expect(dialog.queryByText(/Not a person\?/)).not.toBeInTheDocument();
    await expect(page.getByRole("dialog", { name: "Project members and sharing" }).querySelector(".td-members-menu-scroll")?.lastElementChild).toHaveClass("td-members-menu-link");
    await userEvent.click(dialog.getByRole("radio", { name: /Shared/ }));
    await expect(args.onVisibilityChange).toHaveBeenCalledWith("shared");
    await expect(dialog.getByRole("radio", { name: /Shared/ })).toHaveAttribute("aria-checked", "true");
    await userEvent.click(dialog.getByRole("combobox", { name: "Role for Jan Novak" }));
    await userEvent.click(await page.findByRole("option", { name: "Editor" }));
    await expect(args.onChangeRole).toHaveBeenCalledWith(expect.objectContaining({ id: "u4" }), "editor");
  },
};
export const InvitePeople: Story = {
  async play({ args, canvasElement, userEvent }) {
    const { dialog, page } = await openMenu(canvasElement, userEvent);
    await userEvent.click(dialog.getByRole("button", { name: "Invite members…" }));
    await expect(args.onInvite).toHaveBeenCalledOnce();
    await waitFor(() => expect(page.queryByRole("dialog", { name: "Project members and sharing" })).not.toBeInTheDocument());
  },
};
/** Copy invite link: the link for a group chat, the one whose preview names the Project; it closes the menu (the app answers with a toast). */
export const CopyInviteLink: Story = {
  args: { onCopyInviteLink: fn() },
  async play({ args, canvasElement, userEvent }) {
    const { dialog, page } = await openMenu(canvasElement, userEvent);
    const row = dialog.getByRole("button", { name: /^Copy invite link/ });
    await expect(row).toHaveTextContent("Its preview names the Project");
    await userEvent.click(row);
    await expect(args.onCopyInviteLink).toHaveBeenCalledOnce();
    await waitFor(() => expect(page.queryByRole("dialog", { name: "Project members and sharing" })).not.toBeInTheDocument());
  },
};
/** The Project's invite link is no pending invite (it has its row in Project settings): alone, there is no Pending invites row. */
export const InviteLinkNotPending: Story = {
  args: { invites: [{ code: "link1", email: null, role: "editor", url: "https://example.com/i/link1", expiresAt: "2099-01-02T00:00:00.000Z", reusable: true, uses: 3 }], onRevokeInvite: fn(async () => {}) },
  async play({ canvasElement, userEvent }) {
    const { dialog } = await openMenu(canvasElement, userEvent);
    await expect(dialog.getByRole("button", { name: "Invite members…" })).toBeVisible();
    await expect(dialog.queryByRole("button", { name: /^Pending invites/ })).not.toBeInTheDocument();
  },
};
/** Activity opens the Project's log (Project settings › Activity) and closes the menu. */
export const OpenActivity: Story = {
  args: { onSettings: fn(), onActivity: fn() },
  async play({ args, canvasElement, userEvent }) {
    const { dialog, page } = await openMenu(canvasElement, userEvent);
    await userEvent.click(dialog.getByRole("button", { name: "Activity" }));
    await expect(args.onActivity).toHaveBeenCalledOnce();
    await waitFor(() => expect(page.queryByRole("dialog", { name: "Project members and sharing" })).not.toBeInTheDocument());
  },
};
/** Pending invites: a row under the roster opens them beside the menu, each with Copy
 * link and Revoke; revoking the last one takes the row away and focus moves on to the next row. */
export const PendingInvites: Story = {
  args: { invites: INVITES, onRevokeInvite: fn(async () => {}), onSettings: fn() },
  async play({ args, canvasElement, userEvent }) {
    const { dialog, page } = await openMenu(canvasElement, userEvent);
    const row = dialog.getByRole("button", { name: /^Pending invites/ });
    await expect(row).toHaveTextContent("Pending invites2");
    // Under the last member, before Invite members…
    await expect(row.previousElementSibling).toHaveAttribute("aria-label", "Members");
    row.focus();
    await userEvent.keyboard("{ArrowRight}");
    const invites = await page.findByRole("dialog", { name: "Pending invites" });
    await waitFor(() => expect(invites).toBeVisible());
    await expect(within(invites).getAllByRole("listitem")).toHaveLength(2);
    await expect(within(invites).getByText("Admin · Expires Jan 2, 2099")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(page.queryByRole("dialog", { name: "Pending invites" })).not.toBeInTheDocument());
    await expect(page.getByRole("dialog", { name: "Project members and sharing" })).toBeVisible();
    await waitFor(() => expect(row).toHaveFocus());
    await userEvent.click(row);
    const open = within(await page.findByRole("dialog", { name: "Pending invites" }));
    await userEvent.click(open.getByRole("button", { name: "Revoke the invite for hi@max.example" }));
    await expect(args.onRevokeInvite).toHaveBeenCalledWith(INVITES[0]);
    await waitFor(() => expect(open.getAllByRole("listitem")).toHaveLength(1));
    await expect(row).toHaveTextContent("Pending invites1");
    await userEvent.click(open.getByRole("button", { name: "Revoke the invite for noor@company.com" }));
    await waitFor(() => expect(page.queryByRole("dialog", { name: "Pending invites" })).not.toBeInTheDocument());
    await waitFor(() => expect(dialog.queryByRole("button", { name: /^Pending invites/ })).not.toBeInTheDocument());
    await waitFor(() => expect(dialog.getByRole("button", { name: "Invite members…" })).toHaveFocus());
  },
};
export const ReadOnly: Story = {
  args: { canManage: false, currentUserId: "u4", visibility: "public", invites: INVITES, onRevokeInvite: fn(async () => {}), onCopyInviteLink: fn() },
  async play({ canvasElement, userEvent }) {
    const { dialog } = await openMenu(canvasElement, userEvent);
    await expect(dialog.queryByRole("button", { name: /^Copy invite link/ })).not.toBeInTheDocument();
    // Pending invites are the admins' (as in Project settings)
    await expect(dialog.queryByRole("button", { name: /^Pending invites/ })).not.toBeInTheDocument();
    await expect(dialog.queryByRole("combobox")).not.toBeInTheDocument();
    await expect(dialog.queryByRole("button", { name: "Invite members…" })).not.toBeInTheDocument();
    for (const radio of dialog.getAllByRole("radio")) await expect(radio).toBeDisabled();
    await expect(dialog.getByText("Only admins can change roles or visibility.")).toBeVisible();
  },
};
/** Two panels at once (Storybook docs, a second project): each radio group is labelled by its own heading. */
export const TwoPanels: Story = {
  args: { canManage: false, onInvite: undefined },
  render: (args) => (
    <div style={{ display: "flex", gap: 16 }}>
      <MembersMenu {...args} />
      <MembersMenu {...args} visibility="shared" />
    </div>
  ),
  async play({ canvas }) {
    const groups = canvas.getAllByRole("radiogroup", { name: "Visibility" });
    await expect(groups).toHaveLength(2);
    await expect(groups[0]!.getAttribute("aria-labelledby")).not.toBe(groups[1]!.getAttribute("aria-labelledby"));
  },
};
