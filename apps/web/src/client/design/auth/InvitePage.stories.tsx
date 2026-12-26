import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";

import { InvitePage } from "./InvitePage";

const meta = {
  title: "Auth/InvitePage",
  component: InvitePage,
  args: {
    invite: {
      project: { name: "Helicopters Europe", icon: "kanban", color: "var(--label-blue)", description: "Quotes, deliveries and maintenance for the European fleet." },
      groupName: "Sales",
      itemCount: 42,
      memberCount: 6,
      inviter: "Todoi",
      role: "editor",
      email: "sam@example.net",
      expiresAt: "2026-10-21T12:00:00.000Z",
    },
    state: "open",
    signedIn: true,
    user: { name: "Sam Vale", email: "sam@example.net", color: "var(--label-teal)" },
    onAccept: fn(),
    onDecline: fn(),
    onLogin: fn(),
    onCreateAccount: fn(),
    onSwitchAccount: fn(),
    onOpenProject: fn(),
  },
  parameters: {
    layout: "fullscreen",
    docs: { description: { component: "What an invite link opens: the Project, who invited you and as which role, then exactly the next step for `state` (open, expired, revoked, member, accepted, used, elsewhere, full) and sign-in status. The screen owns the request: onAccept may return a promise, the button waits on it and shows the reason when it rejects." } },
  },
} satisfies Meta<typeof InvitePage>;
export default meta;
type Story = StoryObj<typeof meta>;

export const SignedIn: Story = {
  async play({ args, canvas, userEvent }) {
    await expect(canvas.getByRole("heading", { level: 1 })).toHaveTextContent("Todoi invited you to join");
    await userEvent.click(canvas.getByRole("button", { name: "Accept invite" }));
    await expect(args.onAccept).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Not you?" }));
    await expect(args.onSwitchAccount).toHaveBeenCalledOnce();
  },
};
export const AcceptFails: Story = {
  args: { onAccept: fn(() => Promise.reject(new Error("the invite was already used"))) },
  async play({ canvas, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: "Accept invite" }));
    await waitFor(() => expect(canvas.getByRole("alert")).toHaveTextContent("Couldn't accept the invite: the invite was already used"));
    await expect(canvas.getByRole("button", { name: "Accept invite" })).toBeEnabled();
  },
};
/** Joining would take the person past their limit of Projects: the page says so before they try, and Accept waits. */
export const ProjectLimitReached: Story = {
  args: { full: "You're in 50 projects, the most an account can have. Leave or delete a Project first." },
  async play({ canvas }) {
    await expect(canvas.getByRole("alert")).toHaveTextContent("You're in 50 projects, the most an account can have. Leave or delete a Project first.");
    await expect(canvas.getByRole("button", { name: "Accept invite" })).toBeDisabled();
  },
};
export const SignedOut: Story = {
  args: { signedIn: false, user: undefined },
  async play({ args, canvas, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: "Log in to accept" }));
    await expect(args.onLogin).toHaveBeenCalledOnce();
    await expect(canvas.getByText("The invite was sent to sam@example.net")).toBeVisible();
  },
};
/** The emailed link to an address with no account yet: sign-up is the one way in. */
export const SignedOutNoAccount: Story = {
  args: { signedIn: false, user: undefined, hasAccount: false },
  async play({ args, canvas, userEvent }) {
    await expect(canvas.queryByRole("button", { name: "Log in to accept" })).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Create an account to accept" }));
    await expect(args.onCreateAccount).toHaveBeenCalledOnce();
    await expect(canvas.getByText("The invite was sent to sam@example.net, which has no Todoi account yet")).toBeVisible();
  },
};
/** The emailed link to an address that has an account: log-in only. */
export const SignedOutHasAccount: Story = {
  args: { signedIn: false, user: undefined, hasAccount: true },
  async play({ canvas }) {
    await expect(canvas.getByRole("button", { name: "Log in to accept" })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Create an account" })).toBeNull();
  },
};
export const Expired: Story = { args: { state: "expired" } };
export const Revoked: Story = { args: { state: "revoked", invite: { project: { name: "Helicopters Europe", icon: "kanban" }, role: "editor", inviter: null } } };
/** The person's own role, not the invite's */
export const AlreadyMember: Story = {
  args: { state: "member", viewer: { role: "admin", sentIt: false } },
  async play({ args, canvas, userEvent }) {
    await expect(canvas.getByText(/You have/)).toHaveTextContent("You have Admin access to this Project.");
    await userEvent.click(canvas.getByRole("button", { name: "Open Project" }));
    await expect(args.onOpenProject).toHaveBeenCalledOnce();
  },
};
const elsewhere = {
  state: "elsewhere",
  status: "open",
  invite: { ...meta.args.invite, role: "admin", createdAt: "2026-10-07T12:00:00.000Z" },
  user: { name: "Robin Ito", email: "robin@todoi.org", color: "var(--label-blue)" },
} as const;
/** The inviter opens the email they sent (2026-12-17): it waits for the invitee, it doesn't say "already a member". */
export const InviterWaiting: Story = {
  args: { ...elsewhere, viewer: { role: "owner", sentIt: true } },
  async play({ args, canvas, userEvent }) {
    await expect(canvas.getByRole("heading", { level: 1 })).toHaveTextContent("Waiting for sam@example.net");
    await expect(canvas.getByText(/You invited them/)).toHaveTextContent("You invited them as Admin on Oct 7. They haven't accepted yet.");
    await expect(canvas.queryByText(/already a member/)).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Open Project" }));
    await expect(args.onOpenProject).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Switch account" }));
    await expect(args.onSwitchAccount).toHaveBeenCalledOnce();
  },
};
export const InviterAccepted: Story = {
  args: { ...elsewhere, status: "accepted", invite: { ...elsewhere.invite, acceptedAt: "2026-10-08T09:00:00.000Z" }, viewer: { role: "owner", sentIt: true } },
  async play({ canvas }) {
    await expect(canvas.getByRole("heading", { level: 1 })).toHaveTextContent("sam@example.net joined");
    await expect(canvas.getByText(/They joined/)).toHaveTextContent("They joined as Admin on Oct 8.");
  },
};
/** Another member of the Project opens someone else's invite */
export const OtherMember: Story = {
  args: { ...elsewhere, viewer: { role: "editor", sentIt: false } },
  async play({ canvas }) {
    await expect(canvas.getByRole("heading", { level: 1 })).toHaveTextContent("This invite is for sam@example.net");
    await expect(canvas.getByText(/signed in as/)).toHaveTextContent("You're signed in as robin@todoi.org, already Editor of this Project.");
    await expect(canvas.getByRole("button", { name: "Open Project" })).toBeVisible();
  },
};
/** Signed in with another address and not a member: switching account is the way in, Accept would be refused. */
export const OtherAccount: Story = {
  args: { ...elsewhere, viewer: { role: null, sentIt: false } },
  async play({ args, canvas, userEvent }) {
    await expect(canvas.getByText(/signed in as/)).toHaveTextContent("You're signed in as robin@todoi.org. Log in with the invited address to join.");
    await expect(canvas.queryByRole("button", { name: "Accept invite" })).toBeNull();
    await expect(canvas.queryByRole("button", { name: "Open Project" })).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Switch account" }));
    await expect(args.onSwitchAccount).toHaveBeenCalledOnce();
  },
};
/** Someone else already accepted the link: not "You're in". */
export const Used: Story = {
  args: { state: "used", signedIn: false, user: undefined },
  async play({ args, canvas, userEvent }) {
    await expect(canvas.getByRole("heading", { level: 1 })).toHaveTextContent("This invite was already used");
    await userEvent.click(canvas.getByRole("button", { name: "Log in" }));
    await expect(args.onLogin).toHaveBeenCalledOnce();
  },
};
/** An invite link that added all the people one link may: an admin resets it for more. */
export const Full: Story = {
  args: { state: "full", status: "full" },
  async play({ canvas }) {
    await expect(canvas.getByRole("heading", { level: 1 })).toHaveTextContent("This invite link is full");
    await expect(canvas.queryByRole("button", { name: "Accept invite" })).toBeNull();
  },
};
export const Accepted: Story = { args: { state: "accepted", invite: { project: { name: "Helicopters Europe" }, role: "viewer", inviter: "Todoi" } } };
