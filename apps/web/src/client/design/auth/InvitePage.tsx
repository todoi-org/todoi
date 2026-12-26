// InvitePage — what an invite link opens: the project first, "X invited you to join as Editor",
// then exactly the next step for this state (accept, log in or sign up to accept, or a closed state).
import { useState } from "react";

import { Avatar } from "../core/Avatar";
import { Button } from "../core/Button";
import { Icon, type IconName } from "../core/Icon";
import { InlineError } from "../core/InlineError";
import { AuthLink, AuthShell, AuthState } from "./AuthShell";

const ROLE: Record<string, string> = { owner: "Owner", admin: "Admin", editor: "Editor", viewer: "Viewer" };
const fmtDate = (iso: string) => {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

export interface InviteView {
  project: { name: string; icon?: IconName | null; color?: string; description?: string | null };
  groupName?: string | null;
  itemCount?: number;
  memberCount?: number;
  inviter?: string | null;
  role: string;
  email?: string | null;
  createdAt?: string;
  acceptedAt?: string | null;
  expiresAt?: string;
}
/** `elsewhere`: signed in as someone other than the invited address (`status` then says where the invite stands).
 *  `used`: someone already accepted it; `accepted` is this page's own Accept. */
/** `full`: an invite link that added all the people one link may (shared/inviteLimits.ts) */
export type InviteState = "open" | "expired" | "revoked" | "member" | "accepted" | "used" | "elsewhere" | "full";
export type InviteStatus = "open" | "expired" | "revoked" | "accepted" | "full";

export interface InvitePageProps {
  invite: InviteView;
  state: InviteState;
  signedIn: boolean;
  user?: { name: string; email?: string; color?: string };
  /** The signed-in account's own seat in the Project (null: not a member) and whether it sent this invite */
  viewer?: { role: string | null; sentIt: boolean } | null;
  /** Where the invite itself stands, for `elsewhere` */
  status?: InviteStatus;
  /** Signed out: whether the invited address has an account (known from the emailed link). False offers sign-up
   *  only, true log-in only; unknown (null, or no prop) offers both. */
  hasAccount?: boolean | null;
  /** The button waits on a returned promise and shows the reason when it rejects */
  onAccept?: () => void | Promise<unknown>;
  onDecline?: () => void;
  onLogin?: () => void;
  onCreateAccount?: () => void;
  onSwitchAccount?: () => void;
  onOpenProject?: () => void;
  requested?: boolean;
  onRequestInvite?: () => Promise<unknown>;
  /** Joining would take the signed-in person past their limit of Projects (shared/accountLimits.ts): said in place of Accept */
  full?: string | null;
}

export function InvitePage({ invite, state, signedIn, user, viewer = null, status = "open", hasAccount = null, onAccept, onDecline, onLogin, onCreateAccount, onSwitchAccount, onOpenProject, requested = false, onRequestInvite, full = null }: InvitePageProps) {
  const p = invite.project;
  const [accepting, setAccepting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [sent, setSent] = useState(false);
  const requestInvite = async () => {
    if (!signedIn) { onLogin?.(); return; }
    if (!onRequestInvite || requesting || sent || requested) return;
    setRequesting(true);
    setError(null);
    try { await onRequestInvite(); setSent(true); }
    catch (err) { setError(`Couldn't request an invite: ${err instanceof Error ? err.message : "try again"}`); }
    finally { setRequesting(false); }
  };
  const accept = async () => {
    setAccepting(true);
    setError(null);
    try {
      await onAccept?.();
    } catch (err) {
      setError(`Couldn't accept the invite: ${err instanceof Error && err.message ? err.message : "something went wrong"}`);
    } finally {
      setAccepting(false);
    }
  };
  const roleName = ROLE[invite.role] ?? invite.role;
  const newcomer = hasAccount === false && !!invite.email && !!onCreateAccount;
  const meta = [invite.groupName, invite.itemCount != null ? `${invite.itemCount} item${invite.itemCount === 1 ? "" : "s"}` : null, invite.memberCount != null ? `${invite.memberCount} member${invite.memberCount === 1 ? "" : "s"}` : null].filter(Boolean).join(" · ");
  const head = (
    <div className="td-auth-project">
      <span className="td-auth-tile">
        <Icon name={p.icon ?? "kanban"} size={20} color={p.color ?? "var(--ink-600)"} />
      </span>
      <span className="td-auth-project-name">
        <b>{p.name}</b>
        {meta ? <span>{meta}</span> : null}
      </span>
    </div>
  );
  const closed = (icon: IconName, tone: "danger" | "success" | undefined, title: string, sub: React.ReactNode, action?: React.ReactNode) => (
    <AuthShell>
      {head}
      <AuthState icon={icon} tone={tone} title={title}>
        {sub}
      </AuthState>
      {action ? <div className="td-auth-stack">{action}</div> : null}
    </AuthShell>
  );
  if (state === "expired") return closed("clock", "danger", "This invite has expired", <>{invite.expiresAt ? `It stopped working on ${fmtDate(invite.expiresAt)}. ` : ""}{sent || requested ? "Your request is in the Project admin’s Inbox. They can send you a new link." : <>Ask <b>{invite.inviter ?? "the person who sent it"}</b> for a new one.</>}</>, onRequestInvite ? <>
    <InlineError message={error} />
    <Button variant="primary" size="lg" disabled={requesting || sent || requested} onClick={() => void requestInvite()}>{sent || requested ? "Invite requested" : requesting ? "Requesting…" : "Ask for a new invite"}</Button>
    {!signedIn ? <div className="td-auth-links is-center">Log in to send your request.</div> : null}
  </> : null);
  if (state === "revoked") return closed("ban", "danger", "This invite was withdrawn", <>You'd need a new invite from <b>{invite.inviter ?? "a Project admin"}</b>.</>);
  const openButton = onOpenProject ? <Button variant="primary" size="lg" onClick={onOpenProject}>Open Project</Button> : null;
  // The person's own role, not the invite's: an Owner opening an Admin invite is still the Owner.
  const ownRole = viewer?.role ? ROLE[viewer.role] ?? viewer.role : null;
  if (state === "member") return closed("circle-check", "success", "You're already a member", viewer?.role === "owner" ? <>You're the <b>Owner</b> of this Project.</> : <>You have <b>{ownRole ?? roleName}</b> access to this Project.</>, openButton);
  if (state === "full") return closed("ban", "danger", "This invite link is full", <>It added all the people one link can. Ask <b>{invite.inviter ?? "a Project admin"}</b> for a new one.</>);
  if (state === "used") return closed("ban", "danger", "This invite was already used", signedIn ? <>Ask <b>{invite.inviter ?? "a Project admin"}</b> for a new one.</> : <>If you accepted it, log in to open the Project.</>, signedIn ? null : <Button variant="primary" size="lg" onClick={onLogin}>Log in</Button>);
  if (state === "elsewhere") {
    // Most often the inviter opening the email they sent themselves (2026-12-17): name whose invite it is.
    const to = invite.email ?? "someone else";
    const sender = !!viewer?.sentIt;
    const title = sender && status === "open" ? `Waiting for ${to}` : sender && status === "accepted" ? `${to} joined` : `This invite is for ${to}`;
    const when = status === "open" ? (sender && invite.createdAt ? <>You invited them as <b>{roleName}</b> on {fmtDate(invite.createdAt)}. They haven't accepted yet.</> : null)
      : status === "accepted" ? (sender ? <>They joined as <b>{roleName}</b>{invite.acceptedAt ? ` on ${fmtDate(invite.acceptedAt)}` : ""}.</> : <>It was already accepted.</>)
      : status === "expired" ? <>It expired{invite.expiresAt ? ` on ${fmtDate(invite.expiresAt)}` : ""}.</>
      : <>It was withdrawn.</>;
    const who = sender ? null : ownRole ? <>You're signed in as {user?.email ?? user?.name}, already <b>{ownRole}</b> of this Project.</>
      : <>You're signed in as {user?.email ?? user?.name}.{status === "open" ? " Log in with the invited address to join." : ""}</>;
    const switchLink = onSwitchAccount ? <AuthLink label="Switch account" onClick={onSwitchAccount} /> : null;
    return (
      <AuthShell>
        {head}
        <AuthState icon={sender && status === "open" ? "hourglass" : status === "accepted" && sender ? "circle-check" : "mail"} tone={status === "accepted" && sender ? "success" : undefined} title={title}>
          {when}{when && who ? " " : null}{who}
        </AuthState>
        {ownRole && openButton ? (
          <>
            <div className="td-auth-stack">{openButton}</div>
            {switchLink ? <div className="td-auth-links is-center">{switchLink}</div> : null}
          </>
        ) : onSwitchAccount ? (
          <div className="td-auth-stack">
            <Button variant="primary" size="lg" onClick={onSwitchAccount}>Switch account</Button>
          </div>
        ) : null}
      </AuthShell>
    );
  }
  if (state === "accepted") return closed("circle-check", "success", "You're in", <>You joined as <b>{roleName}</b>.</>, openButton);
  return (
    <AuthShell>
      {head}
      <h1 className="td-auth-title">
        <span>{invite.inviter ?? "Someone"}</span> invited you to join
      </h1>
      <p className="td-auth-sub">
        as <b>{roleName}</b>
        {invite.expiresAt ? ` · invite valid until ${fmtDate(invite.expiresAt)}` : ""}
      </p>
      {p.description ? <p className="td-auth-description">{p.description}</p> : null}
      {signedIn && user ? (
        <>
          <div className="td-auth-who">
            <Avatar name={user.name} color={user.color} size={28} decorative />
            <span className="td-auth-who-text">
              <b>Joining as {user.name}</b>
              {user.email ? <span>{user.email}</span> : null}
            </span>
            {onSwitchAccount ? <AuthLink label="Not you?" onClick={onSwitchAccount} /> : null}
          </div>
          <div className="td-auth-stack">
            <InlineError message={error ?? full} />
            <Button variant="primary" size="lg" disabled={accepting || !!full} onClick={() => void accept()}>
              {accepting ? "Accepting…" : "Accept invite"}
            </Button>
            {onDecline ? (
              <Button variant="ghost" onClick={onDecline}>
                Decline
              </Button>
            ) : null}
          </div>
        </>
      ) : newcomer ? (
        // The invited address has no account: an invite locked to it can only be taken by signing up with it.
        <>
          <div className="td-auth-stack">
            <Button variant="primary" size="lg" onClick={onCreateAccount}>
              Create an account to accept
            </Button>
          </div>
          <div className="td-auth-links is-center">The invite was sent to {invite.email}, which has no Todoi account yet</div>
        </>
      ) : (
        <>
          <div className="td-auth-stack">
            <Button variant="primary" size="lg" onClick={onLogin}>
              Log in to accept
            </Button>
            {onCreateAccount && hasAccount !== true ? (
              <Button variant="outline" size="lg" onClick={onCreateAccount}>
                Create an account
              </Button>
            ) : null}
          </div>
          {invite.email ? <div className="td-auth-links is-center">The invite was sent to {invite.email}</div> : null}
        </>
      )}
    </AuthShell>
  );
}
