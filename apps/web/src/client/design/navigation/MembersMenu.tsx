// MembersMenu — the Members action's panel: the roster with each member's role (a picker for admins),
// Pending invites (admins, while there are any: a popover of them with Copy link and Revoke), Invite members, Member
// settings & roles, the Visibility radio and the copyable project link. Body of a toolbar-tier Popover;
// the full roster (remove, invite form) stays in the project settings. Spec: DESIGN.md › Subnavbar.
import { useEffect, useId, useRef, type RefObject } from "react";

import type { MemberRole, ProjectVisibility } from "../../../shared/enums";
import { Avatar } from "../core/Avatar";
import { Button } from "../core/Button";
import { COPY_FAILED, copyIcon, useCopy } from "../core/clipboard";
import { Icon, type IconName } from "../core/Icon";
import { IconButton } from "../core/IconButton";
import { InlineError } from "../core/InlineError";
import { Popover, PopoverClose, usePopover } from "../core/Popover";
import { Select } from "../core/Select";
import { PROJECT_VISIBILITY } from "../project/ProjectDialog";
import { PROJECT_ROLES, roleName, useInviteActions, type PanelInvite, type PanelMember } from "../project/ProjectPanel";
import "./MembersMenu.css";

export interface MembersMenuProps {
  members: PanelMember[];
  currentUserId?: string;
  /** Admins and the owner change roles and visibility, and invite */
  canManage: boolean;
  visibility: ProjectVisibility;
  onVisibilityChange: (v: ProjectVisibility) => void;
  onChangeRole: (member: PanelMember, role: MemberRole) => void;
  /** Opens the project settings at Members, where the invite form is */
  onInvite?: () => void;
  /** Copies the Project's invite link (made first when there is none): the link to post where several people join, and the
   * one whose preview names the Project, which the Project link's doesn't. Pass it only to a person who may invite */
  onCopyInviteLink?: () => void;
  /** "Member settings & roles": the full roster in the project settings */
  onSettings?: () => void;
  /** "Activity": who changed what, the Project's log in the project settings */
  onActivity?: () => void;
  url: string;
  /** The Project's pending invites, for admins (the same list as Project settings › Members); the row shows while there are any. The Project's invite link (`reusable`) isn't one of them: it has its own row in the settings */
  invites?: PanelInvite[];
  onRevokeInvite?: (invite: PanelInvite) => Promise<unknown>;
}

export function MembersMenu({ members, currentUserId, canManage, visibility, onVisibilityChange, onChangeRole, onInvite, onCopyInviteLink, onSettings, onActivity, url, invites = [], onRevokeInvite }: MembersMenuProps) {
  const [copied, copy] = useCopy();
  const scrollRef = useRef<HTMLDivElement>(null);
  const vis = PROJECT_VISIBILITY.find((v) => v.value === visibility) ?? PROJECT_VISIBILITY[0]!;
  const visLabelId = useId();
  return (
    <div className="td-members-menu" data-visibility={vis.value}>
      <div className="td-members-menu-head">
        <Icon name="users" size={16} />
        <span className="td-members-menu-title">Members</span>
        <span className="td-members-menu-visibility" title={vis.detail}>
          <Icon name={vis.icon} size={12} />
          {vis.label}
        </span>
      </div>
      <div className="td-members-menu-scroll" ref={scrollRef}>
        <div className="td-members-menu-section">Members ({members.length})</div>
        <div role="list" aria-label="Members">
          {members.map((m) => (
            <div key={m.id} className="td-members-menu-row" role="listitem">
              <Avatar name={m.name} src={m.image ?? undefined} color={m.color} size={28} decorative />
              <span className="td-members-menu-name">
                <span className="td-members-menu-line">
                  {m.name}
                  {m.id === currentUserId ? " (you)" : ""}
                </span>
                {m.email ? <span className="td-members-menu-sub">{m.email}</span> : null}
              </span>
              {canManage && m.role !== "owner" ? (
                <span className="td-members-menu-rolepick">
                  <Select aria-label={`Role for ${m.name}`} variant="ghost" value={m.role} options={PROJECT_ROLES} onChange={(r) => onChangeRole(m, r)} placement="bottom-end" tier="toolbar" width={160} />
                </span>
              ) : (
                <span className="td-members-menu-role">{roleName(m.role)}</span>
              )}
            </div>
          ))}
        </div>
        {canManage && onRevokeInvite ? <PendingInvites invites={invites.filter((i) => !i.reusable)} onRevoke={onRevokeInvite} menuRef={scrollRef} /> : null}
        {canManage && onInvite ? <ActionRow icon="user-plus" label="Invite members…" onClick={onInvite} /> : null}
        {canManage && onCopyInviteLink ? <ActionRow icon="link" label="Copy invite link" sub="Its preview names the Project" onClick={onCopyInviteLink} /> : null}
        {onSettings ? <ActionRow icon="settings" label="Member settings & roles" onClick={onSettings} /> : null}
        {onActivity ? <ActionRow icon="history" label="Activity" onClick={onActivity} /> : null}
        <div className="td-members-menu-section" id={visLabelId}>
          Visibility
        </div>
        <div role="radiogroup" aria-labelledby={visLabelId}>
          {PROJECT_VISIBILITY.map((v) => (
            <button key={v.value} type="button" className="td-members-menu-row td-members-menu-action" role="radio" aria-checked={visibility === v.value} disabled={!canManage} onClick={() => visibility !== v.value && onVisibilityChange(v.value)}>
              <Icon name={v.icon} size={15} />
              <span className="td-members-menu-name">
                <span className="td-members-menu-line">{v.label}</span>
                <span className="td-members-menu-sub">{v.detail}</span>
              </span>
              {visibility === v.value ? <Icon name="check" size={15} color="var(--text-link)" /> : null}
            </button>
          ))}
        </div>
        {canManage ? null : <div className="td-members-menu-caption">Only admins can change roles or visibility.</div>}
        <div className="td-members-menu-section">Project link</div>
        <div className="td-members-menu-link">
          <Icon name="link" size={14} />
          <input className="td-members-menu-url" readOnly tabIndex={-1} value={url} onClick={(e) => e.currentTarget.select()} aria-label="Project link" />
          <Button className="td-members-menu-copy" icon={copyIcon(copied, "copy")} title={copied === "failed" ? COPY_FAILED : undefined} onClick={() => void copy(url)}>
            {copied === "copied" ? "Copied" : "Copy"}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** A row that does something elsewhere (the project settings) and closes the menu on the way */
function ActionRow({ icon, label, sub, onClick }: { icon: IconName; label: string; /** A quiet second line under the label */ sub?: string; onClick: () => void }) {
  return (
    <PopoverClose
      render={
        <button type="button" className="td-members-menu-row td-members-menu-action" onClick={onClick}>
          <Icon name={icon} size={15} />
          <span className="td-members-menu-name">{sub ? <><span className="td-members-menu-line">{label}</span><span className="td-members-menu-sub">{sub}</span></> : label}</span>
        </button>
      }
    />
  );
}

/** "Pending invites" under the roster: a row with the count that opens a popover of the
 * invites beside it (a bottom sheet on phones), each with Copy link and Revoke as in the settings. → opens it as a drill
 * row does; Escape or ← closes it and focus returns to the row. Revoking the last one takes the row away, and focus moves
 * on to the menu's next row: the row stays (hidden) for the popover to close from. */
function PendingInvites({ invites, onRevoke, menuRef }: { invites: PanelInvite[]; onRevoke: (invite: PanelInvite) => Promise<unknown>; menuRef: RefObject<HTMLDivElement | null> }) {
  const pop = usePopover();
  const titleId = useId();
  const last = !invites.length;
  // The last one revoked: the popover closes, and the row goes with it
  const { open, setOpen } = pop;
  useEffect(() => {
    if (last && open) setOpen(false);
  }, [last, open, setOpen]);
  const finalFocus = () => (last ? (menuRef.current?.querySelector<HTMLElement>("button.td-members-menu-action:not(.td-members-menu-pending)") ?? true) : true);
  return (
    <Popover
      open={pop.open}
      onOpenChange={pop.setOpen}
      finalFocus={finalFocus}
      tier="toolbar"
      placement="right-start"
      role="dialog"
      aria-label="Pending invites"
      width={300}
      offset={6}
      className="td-popover-flush"
      trigger={
        <button type="button" hidden={last && !pop.open} className="td-members-menu-row td-members-menu-action td-members-menu-pending" aria-haspopup="dialog" onKeyDown={(e) => {
          if (e.key !== "ArrowRight") return;
          e.preventDefault();
          pop.setOpen(true);
        }}>
          <Icon name="mail" size={15} />
          <span className="td-members-menu-name">Pending invites</span>
          <span className="td-members-menu-count">{invites.length}</span>
          <Icon name="chevron-right" size={13} className="td-members-menu-chevron" />
        </button>
      }
    >
      <div className="td-members-menu td-members-menu-invites" onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" || (e.target as HTMLElement).closest("input, textarea")) return;
        e.preventDefault();
        pop.setOpen(false);
      }}>
        <div className="td-members-menu-head">
          <Icon name="mail" size={16} />
          <span className="td-members-menu-title" id={titleId}>Pending invites</span>
        </div>
        <div className="td-members-menu-scroll" role="list" aria-labelledby={titleId}>
          {invites.map((i) => <InviteRow key={i.code} invite={i} onRevoke={onRevoke} />)}
        </div>
      </div>
    </Popover>
  );
}

function InviteRow({ invite, onRevoke }: { invite: PanelInvite; onRevoke: (invite: PanelInvite) => Promise<unknown> }) {
  const a = useInviteActions(invite, onRevoke);
  const who = invite.email ?? "Anyone with the link";
  return (
    <div role="listitem">
      <div className="td-members-menu-row">
        <span className="td-members-menu-name">
          <span className="td-members-menu-line" title={who}>{who}</span>
          <span className="td-members-menu-sub">{a.detail}</span>
        </span>
        <IconButton name={copyIcon(a.copied, "copy")} label={`Copy invite link for ${who}`} tooltip={a.copied === "copied" ? "Copied" : "Copy link"} size={26} iconSize={14} disabled={a.expired} onClick={a.copy} />
        <IconButton name="x" label={`Revoke the invite for ${who}`} tooltip="Revoke" size={26} iconSize={14} disabled={a.busy} onClick={a.revoke} />
      </div>
      <InlineError message={a.error} className="td-members-menu-error" />
    </div>
  );
}
