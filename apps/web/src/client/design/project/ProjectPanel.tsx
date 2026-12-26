// ProjectPanel — the project's own settings, from the project itself. One scrolling 640px Dialog,
// no tabs: Name; Access; Members (roster + invite, by email or with the invite link);
// Defaults; Appearance; Activity; Leave and
// archive, last. Rows use the Account idiom (label + hint left, one control right);
// destructive rows confirm inline. `section` scrolls to Members or Activity on open. Spec: DESIGN.md › Project lifecycle › Settle.
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";

import { INVITE_LINK_MAX_JOINS, type InviteLinkRole } from "../../../shared/inviteLimits";
import type { IconColor, MemberRole, ProjectSettingsSection, ProjectView, ProjectVisibility } from "../../../shared/enums";
import { useProjectIcons } from "../core/appearance";
import { Avatar } from "../core/Avatar";
import { validEmail } from "../core/text";
import { Button } from "../core/Button";
import { Checkbox } from "../core/Checkbox";
import { Dialog } from "../core/Dialog";
import { COPY_FAILED, copyIcon, useCopy } from "../core/clipboard";
import { Icon, type IconName } from "../core/Icon";
import { InlineError } from "../core/InlineError";
import { IconButton } from "../core/IconButton";
import { Select } from "../core/Select";
import { Switch } from "../core/Switch";
import { TextField } from "../core/TextField";
import { ActivityLog, type ActivityEntryView } from "./ActivityLog";
import { formatDate } from "../core/dates";
import { PROJECT_VISIBILITY } from "./ProjectDialog";
import { ProjectIconPicker } from "./ProjectIconPicker";
import { ProjectBackgroundPicker } from "./ProjectBackgroundPicker";
import "../core/text.css";
import "./ProjectPanel.css";

export const PROJECT_ROLES: ReadonlyArray<{ value: Exclude<MemberRole, "owner">; label: string }> = [
  { value: "admin", label: "Admin" },
  { value: "editor", label: "Editor" },
  { value: "viewer", label: "Viewer" },
];
/** What each role may do, on the invite form's role choices. A Viewer can't comment: comments need edit access. */
const ROLE_HINTS: Record<Exclude<MemberRole, "owner">, string> = { admin: "Edit, invite, settings", editor: "Add and edit Items", viewer: "Read only" };
const BAD_MAIL = "Enter a full email address, like name@company.com";
const INVITE_ROLES = PROJECT_ROLES.map((r) => ({ ...r, hint: ROLE_HINTS[r.value] }));
/** An invite link gives Editor or Viewer, never Admin: nobody chose the people who use it */
const LINK_ROLES = INVITE_ROLES.filter((r): r is typeof r & { value: InviteLinkRole } => r.value !== "admin");
export const roleName = (r: MemberRole) => (r === "owner" ? "Owner" : (PROJECT_ROLES.find((x) => x.value === r)?.label ?? r));
const VIEW_OPTS: ReadonlyArray<{ value: ProjectView; label: string; icon: IconName }> = [
  { value: "list", label: "List", icon: "list" },
  { value: "board", label: "Board", icon: "kanban" },
  { value: "calendar", label: "Calendar", icon: "calendar" },
];

export interface PanelProject {
  id: string;
  name: string;
  icon?: IconName | null;
  color?: IconColor | string | null;
  /** The color behind the Project's views, for everyone who opens it; null is none */
  background?: IconColor | string | null;
  description?: string | null;
  visibility: ProjectVisibility;
  defaultView: ProjectView;
  linkStatuses: boolean;
  /** "Checked items move to Done"; null follows linkStatuses */
  checkedMove?: boolean | null;
  groupId: string;
  groupName?: string;
  keyPrefix?: string;
  /** The viewer owns the Project's group, so may change its Item ID prefix: the row links to where that is done */
  ownsGroup?: boolean;
  url?: string;
  /** The viewer's role */
  role: MemberRole;
}
export interface PanelMember {
  id: string;
  name: string;
  email?: string | null;
  color?: string;
  image?: string | null;
  isAnonymous?: boolean;
  role: MemberRole;
}
export interface PanelInvite {
  code: string;
  email: string | null;
  role: MemberRole;
  url: string;
  expiresAt: string;
  /** The Project's invite link: several people join with it, `uses` so far. It has its own row in the settings (Invite link) and isn't listed with the pending invites */
  reusable?: boolean;
  uses?: number;
}
export type PanelAction = "leave" | "archive" | "delete" | "open-archive" | "open-group-settings";
export interface ProjectPatch {
  name?: string;
  icon?: IconName;
  color?: IconColor | null;
  background?: IconColor | null;
  description?: string;
  visibility?: ProjectVisibility;
  defaultView?: ProjectView;
  linkStatuses?: boolean;
  checkedMove?: boolean;
}

export interface ProjectPanelProps {
  open: boolean;
  project: PanelProject;
  members: PanelMember[];
  activity: ActivityEntryView[];
  archivedCount?: number;
  currentUserId: string;
  section?: ProjectSettingsSection;
  /** A returned promise that rejects means the change did not land (the parent explains why); the field goes back */
  onChange: (patch: ProjectPatch) => void | Promise<unknown>;
  onAction: (action: PanelAction) => void;
  onChangeRole?: (member: PanelMember, role: MemberRole) => void;
  onRemoveMember?: (member: PanelMember) => void;
  /** The form keeps the address and shows the reason when a returned promise rejects */
  /** `sendEmail`: Email the invite, ticked unless the admin unticked it */
  onInvite?: (email: string, role: Exclude<MemberRole, "owner">, sendEmail: boolean) => void | Promise<unknown>;
  invites?: PanelInvite[];
  invitesLoading?: boolean;
  invitesError?: string;
  onRetryInvites?: () => void;
  onRevokeInvite?: (invite: PanelInvite) => Promise<unknown>;
  /** Members › Invite link: makes the Project's link (again: Reset, which stops the one before) and resolves to it; the row copies it */
  onMakeInviteLink?: (role: InviteLinkRole) => Promise<{ url: string }>;
  /** The link's role, changed in place */
  onInviteLinkRole?: (invite: PanelInvite, role: InviteLinkRole) => Promise<unknown>;
  onTransferOwnership?: (member: PanelMember) => Promise<unknown>;
  onOpenEntry?: (entry: ActivityEntryView) => void;
  onClose: () => void;
}

/** Inside the panel a change resolves to whether it landed. */
type InnerProps = Omit<ProjectPanelProps, "onChange"> & { onChange: (patch: ProjectPatch) => Promise<boolean>; inviteRef?: RefObject<HTMLInputElement | null> };

export function ProjectPanel(props: ProjectPanelProps) {
  // "Invite members…" opens on Members: focus waits in the email field, not on the first control at the top
  const inviteRef = useRef<HTMLInputElement>(null);
  const p: InnerProps = { ...props, onChange: (patch) => Promise.resolve(props.onChange(patch)).then(() => true, () => false) };
  const inviting = props.section === "members" && !!props.onInvite && (props.project.role === "owner" || props.project.role === "admin");
  return (
    <Dialog open={p.open} onClose={p.onClose} width={640} initialFocus={inviting ? inviteRef : undefined} closeLabel="Close Project settings" title={<PanelTitle {...p} />} titleExtra={p.project.url ? <CopyLink url={p.project.url} /> : null}>
      {p.open ? <PanelBody {...p} inviteRef={inviteRef} /> : null}
    </Dialog>
  );
}

function CopyLink({ url }: { url: string }) {
  const [copied, copy] = useCopy(900);
  return (
    <IconButton
      name={copyIcon(copied, "link")}
      label="Copy Project link"
      tooltip={copied === "failed" ? COPY_FAILED : "Copy Project link"}
      size={28}
      iconSize={16}
      onClick={() => void copy(url)}
    />
  );
}

function PanelTitle({ project, onChange }: InnerProps) {
  const isAdmin = project.role === "owner" || project.role === "admin";
  // Minimal shows no project glyphs: no icon tile in the header.
  const projectIcons = useProjectIcons();
  return (
    <span className="td-project-panel-head">
      {projectIcons ? <ProjectIconPicker icon={project.icon} color={project.color} size={32} onChange={(v) => onChange({ icon: v.icon, color: v.color })} disabled={!isAdmin} /> : null}
      <span className="td-project-panel-title">
        <span className="td-project-panel-name">{project.name}</span>
        {project.groupName ? (
          <span className="td-project-panel-crumb">
            <Icon name="folders" size={12} />
            {project.groupName}
          </span>
        ) : null}
      </span>
    </span>
  );
}

function PanelBody({ project, members, activity, archivedCount, currentUserId, section, onChange, onAction, onChangeRole, onRemoveMember, onInvite, invites = [], invitesLoading, invitesError, onRetryInvites, onRevokeInvite, onMakeInviteLink, onInviteLinkRole, inviteRef, onTransferOwnership, onOpenEntry }: InnerProps) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const projectIcons = useProjectIcons();
  const [confirm, setConfirm] = useState<PanelAction | null>(null);
  const [desc, setDesc] = useState(project.description ?? "");
  const [nameDraft, setNameDraft] = useState(project.name);
  const [inviteMail, setInviteMail] = useState("");
  const [inviteRole, setInviteRole] = useState<Exclude<MemberRole, "owner">>("editor");
  const [newOwner, setNewOwner] = useState("");
  const [transferConfirm, setTransferConfirm] = useState(false);
  const [transferring, setTransferring] = useState(false);
  const [transferError, setTransferError] = useState<string | null>(null);
  const eligibleOwners = members.filter((m) => m.id !== currentUserId && m.role !== "owner" && !m.isAnonymous);
  const chosenOwner = eligibleOwners.find((m) => m.id === newOwner);
  const transfer = async () => {
    if (!chosenOwner || !onTransferOwnership || transferring) return;
    setTransferring(true);
    setTransferError(null);
    try {
      await onTransferOwnership(chosenOwner);
      setTransferConfirm(false);
      setNewOwner("");
    } catch (err) {
      setTransferError(`Couldn't transfer ownership: ${err instanceof Error ? err.message : "try again"}`);
    } finally { setTransferring(false); }
  };
  const isOwner = project.role === "owner", isAdmin = isOwner || project.role === "admin";
  const vis = PROJECT_VISIBILITY.find((v) => v.value === project.visibility) ?? PROJECT_VISIBILITY[0]!;
  useEffect(() => {
    if (section !== "members" && section !== "activity") return;
    const sec = bodyRef.current?.querySelector<HTMLElement>(`[data-section="${section}"]`);
    const body = sec?.closest<HTMLElement>(".td-dialog-body");
    if (sec && body) body.scrollTop = sec.offsetTop - body.offsetTop - 8;
  }, [section]);
  const commitName = () => {
    const v = nameDraft.trim();
    if (v && v !== project.name) void onChange({ name: v }).then((landed) => landed || setNameDraft(project.name));
    else setNameDraft(project.name);
  };
  const row = (id: string, label: ReactNode, hint: ReactNode, ctl: ReactNode) => (
    <div className="td-project-panel-row" key={id} data-setting={id}>
      <div className="td-project-panel-rowtext">
        <span className="td-project-panel-label">{label}</span>
        {hint ? <span className="td-project-panel-hint">{hint}</span> : null}
      </div>
      <div className="td-project-panel-control">{ctl}</div>
    </div>
  );
  // Destructive rows: the control swaps to "Do it · Cancel" and the hint asks the question.
  const dangerRow = (id: PanelAction, label: string, hint: string, verb: string, danger: boolean, disabled?: boolean, disabledHint?: string) => {
    const on = confirm === id;
    return row(
      id,
      label,
      on ? `${verb} “${project.name}”?` : disabled ? disabledHint : hint,
      on ? (
        <>
          <Button variant="ghost" onClick={() => setConfirm(null)}>
            Cancel
          </Button>
          <Button
            variant={danger ? "danger" : "subtle"}
            onClick={() => {
              setConfirm(null);
              onAction(id);
            }}
          >
            {verb}
          </Button>
        </>
      ) : (
        <Button icon={id === "leave" ? "log-out" : id === "archive" ? "archive" : "trash-2"} disabled={disabled} className={danger && !disabled ? "td-project-panel-danger" : undefined} onClick={() => setConfirm(id)}>
          {verb}
        </Button>
      ),
    );
  };
  const sec = (id: string, title: string | null, children: ReactNode) => (
    <section className="td-project-panel-section" aria-label={title?.replace(/ · .*$/, "") ?? "About"} data-section={id}>
      {title ? <h3 className="td-project-panel-section-title">{title}</h3> : null}
      {children}
    </section>
  );
  // The Project's invite link has its own row (Invite link), so Pending invites lists the others only
  const pendingInvites = invites.filter((i) => !i.reusable);
  const validMail = validEmail(inviteMail);
  const [inviting, setInviting] = useState(false);
  // Email the invite: on, as before; off, the link is copied for the admin to send themselves. Kept while the panel
  // is open, for the next address
  const [sendInvite, setSendInvite] = useState(true);
  const [inviteError, setInviteError] = useState<string | null>(null);
  /** The address clears only once the invite exists; a failure keeps it and says why. */
  const invite = async () => {
    if (!validMail || inviting) return;
    setInviting(true);
    setInviteError(null);
    try {
      await onInvite?.(inviteMail.trim(), inviteRole, sendInvite);
      setInviteMail("");
    } catch (err) {
      setInviteError(`Couldn't invite: ${err instanceof Error && err.message ? err.message : "something went wrong"}`);
    } finally {
      setInviting(false);
    }
  };
  return (
    <div ref={bodyRef}>
      {sec("about", null, row("name", "Name", null, <input className="td-field td-project-panel-namefield" value={nameDraft} aria-label="Project name" disabled={!isAdmin} onChange={(e) => setNameDraft(e.target.value)} onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commitName();
          e.currentTarget.blur();
        } else if (e.key === "Escape") {
          e.stopPropagation();
          setNameDraft(project.name);
        } else if (e.key.length === 1) e.stopPropagation();
      }} onBlur={commitName} />))}
      {sec("access", "Access", row("visibility", "Visibility", vis.hint, <Select aria-label="Visibility" value={project.visibility} options={PROJECT_VISIBILITY.map((v) => ({ value: v.value, label: v.label, icon: v.icon }))} onChange={(v) => onChange({ visibility: v })} placement="bottom-end" tier="detached" width={200} disabled={!isAdmin} />))}
      {sec("members", `Members${members.length ? ` · ${members.length}` : ""}`, (
        <>
          <div role="list" aria-label="Members">
            {members.map((m) => (
              <div className="td-project-panel-member" role="listitem" key={m.id}>
                <Avatar name={m.name} src={m.image ?? undefined} color={m.color} size={28} decorative />
                <span className="td-project-panel-member-name">
                  <b>
                    {m.name}
                    {m.id === currentUserId ? " (you)" : ""}
                  </b>
                  {m.email ? <span>{m.email}</span> : null}
                </span>
                {m.role === "owner" || !isAdmin || !onChangeRole ? <span className="td-project-panel-member-role">{roleName(m.role)}</span> : <Select aria-label={`Role for ${m.name}`} value={m.role} options={PROJECT_ROLES} onChange={(v) => onChangeRole(m, v)} placement="bottom-end" tier="detached" width={160} />}
                {isAdmin && onRemoveMember && m.role !== "owner" ? <IconButton name="x" label={`Remove ${m.name}`} tooltip="Remove" size={28} iconSize={15} onClick={() => onRemoveMember(m)} /> : null}
              </div>
            ))}
          </div>
          {isAdmin && onInvite ? (
            <div className="td-project-panel-invite">
              <TextField ref={inviteRef} type="email" icon="user-plus" value={inviteMail} aria-label="Invite by email" aria-invalid={inviteError === BAD_MAIL || undefined} placeholder="name@company.com" className="td-project-panel-invitefield" onChange={(e) => {
                setInviteMail(e.target.value);
                if (inviteError === BAD_MAIL) setInviteError(null);
              }} onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  // Enter on an address that isn't one says so; the Invite button stays disabled meanwhile (F77)
                  if (inviteMail.trim() && !validMail) setInviteError(BAD_MAIL);
                  else void invite();
                } else if (e.key.length === 1) e.stopPropagation();
              }} />
              <Select aria-label="Invite role" value={inviteRole} options={INVITE_ROLES} onChange={(v) => setInviteRole(v)} placement="bottom-end" tier="detached" width={300} />
              <Button variant="primary" disabled={!validMail || inviting} onClick={() => void invite()}>
                {inviting ? "Inviting…" : "Invite"}
              </Button>
            </div>
          ) : null}
          {isAdmin && onInvite ? <Checkbox className="td-project-panel-invitesend" label="Email the invite" checked={sendInvite} onChange={setSendInvite} /> : null}
          <InlineError message={inviteError} className="td-project-panel-inviteerror" />
          {/* Once the invites are known: whether there is a link decides what the row offers */}
          {isAdmin && onMakeInviteLink && !invitesLoading && !invitesError ? <InviteLinkRow link={invites.find((i) => i.reusable) ?? null} onMake={onMakeInviteLink} onRole={onInviteLinkRole} /> : null}
          {isAdmin && onRevokeInvite && (invitesLoading || invitesError || pendingInvites.length > 0) ? (
            <section aria-label="Pending invites">
              {/* A title of its own, as the dialog's sections have, not a quiet caption */}
              <h4 className="td-project-panel-section-title td-project-panel-subtitle">Pending invites</h4>
              {invitesLoading ? <p className="td-project-panel-caption" role="status">Loading invites…</p> : invitesError ? <><InlineError message={invitesError} /><Button onClick={onRetryInvites}>Retry</Button></> : pendingInvites.map((i) => <InviteRow key={i.code} invite={i} onRevoke={onRevokeInvite} />)}
            </section>
          ) : null}
          {!isAdmin ? <div className="td-project-panel-caption">Only admins can invite people or change roles.</div> : null}
        </>
      ))}
      {sec("defaults", "Defaults", (
        <>
          {row("view", "Default view", "What the Project opens in for people who haven't picked a view", <Select aria-label="Default view" value={project.defaultView} options={VIEW_OPTS} onChange={(v) => onChange({ defaultView: v })} placement="bottom-end" tier="detached" width={180} disabled={!isAdmin} />)}
          {row("linkStatuses", "Status follows List", "An Item created in or moved to a List with a Status role takes that Status", <Switch aria-label="Status follows List" checked={project.linkStatuses} disabled={!isAdmin} onChange={(v) => onChange({ linkStatuses: v })} />)}
          {row("checkedMove", "Checked Items move to Done", "Checking an Item also moves it to the List with the Done role; unchecking sends it back", <Switch aria-label="Checked Items move to Done" checked={project.checkedMove ?? project.linkStatuses} disabled={!isAdmin} onChange={(v) => onChange({ checkedMove: v })} />)}
          {/* The prefix belongs to the group. For its owner the link, and the value beside it, open where it is changed: the
              link is the row's one control and tab stop, the value a pointer target that lights with it.
              Anyone else reads where it is set; only the group's owner may change it. */}
          {project.keyPrefix
            ? project.ownsGroup
              ? row("abbr", <button type="button" className="td-project-panel-linkbtn" onClick={() => onAction("open-group-settings")}>Change the Item ID prefix set at group level</button>, null, <span className="td-project-panel-mono td-project-panel-linkvalue" onClick={() => onAction("open-group-settings")}>{project.keyPrefix}-</span>)
              : row("abbr", "Item ID prefix set at group level", null, <span className="td-project-panel-mono">{project.keyPrefix}-</span>)
            : null}
        </>
      ))}
      {sec("appearance", "Appearance", (
        <>
          {projectIcons ? row("icon", "Icon and color", null, <ProjectIconPicker icon={project.icon} color={project.color} placement="bottom-end" onChange={(v) => onChange({ icon: v.icon, color: v.color })} disabled={!isAdmin} />) : null}
          {row("background", "Background", null, <ProjectBackgroundPicker value={project.background} onChange={(background) => onChange({ background })} disabled={!isAdmin} />)}
          <div className="td-project-panel-field" data-setting="description">
            <div className="td-project-panel-rowtext td-project-panel-fieldlabel">
              <span className="td-project-panel-label">Description</span>
            </div>
            <TextField multiline rows={2} value={desc} aria-label="Description" placeholder="Add a short description…" onChange={(e) => setDesc(e.target.value)} onKeyDown={(e) => {
              if (e.key === "Escape") e.stopPropagation();
              else if (e.key.length === 1) e.stopPropagation();
            }} />
            {desc !== (project.description ?? "") ? (
              <div className="td-project-panel-fieldfoot">
                <Button variant="ghost" onClick={() => setDesc(project.description ?? "")}>
                  Cancel
                </Button>
                <Button variant="primary" onClick={() => onChange({ description: desc })}>
                  Save
                </Button>
              </div>
            ) : null}
          </div>
        </>
      ))}
      {sec("activity", "Activity", <ActivityLog entries={activity} onOpenEntry={onOpenEntry} />)}
      {/* The danger zone ends the dialog: reading the history never scrolls past Delete. */}
      {sec("danger", "Leave and archive", (
        <>
          {isOwner && onTransferOwnership ? <>
            {row("ownership", "Transfer ownership", transferConfirm && chosenOwner ? `${chosenOwner.name} will become the owner. You’ll stay as an admin and can leave afterward.` : eligibleOwners.length ? "Hand the Project to another member. You’ll stay as an admin." : "Invite a member before handing over this Project.", <>
              {transferConfirm ? <><Button variant="ghost" disabled={transferring} onClick={() => setTransferConfirm(false)}>Cancel</Button><Button disabled={!chosenOwner || transferring} onClick={() => void transfer()}>{transferring ? "Transferring…" : "Transfer ownership"}</Button></> : <><Select aria-label="New owner" value={newOwner} options={eligibleOwners.map((m) => ({ value: m.id, label: m.name }))} placeholder="Choose a member" onChange={(v) => setNewOwner(v)} disabled={!eligibleOwners.length} tier="detached" width={180} /><Button disabled={!chosenOwner} onClick={() => { setTransferError(null); setTransferConfirm(true); }}>Transfer…</Button></>}
            </>)}
            <InlineError message={transferError} />
          </> : null}
          {archivedCount != null ? row("archived", "Archived Items", archivedCount ? `${archivedCount} archived item${archivedCount === 1 ? "" : "s"} from this Project, ready to restore.` : "Nothing archived from this Project yet.", <Button icon="archive-restore" disabled={!archivedCount} onClick={() => onAction("open-archive")}>View</Button>) : null}
          {dangerRow("leave", "Leave Project", "You lose access. An admin can invite you back.", "Leave", false, isOwner, "Transfer ownership to another member before leaving.")}
          {isAdmin ? dangerRow("archive", "Archive Project", "Hidden from the sidebar and search. Items stay; an admin can restore it.", "Archive", false) : null}
          {isOwner ? dangerRow("delete", "Delete Project", "Removes every Item and every member's access. Undo from the toast right after.", "Delete", true) : null}
        </>
      ))}
    </div>
  );
}

/** A pending invite's Copy link and Revoke, shared by the settings' Pending invites and the Members menu's (MembersMenu) */
export function useInviteActions(invite: PanelInvite, onRevoke: (invite: PanelInvite) => Promise<unknown>) {
  const [copied, copy] = useCopy(900);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now] = useState(() => Date.now());
  const expired = new Date(invite.expiresAt).getTime() <= now;
  const revoke = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try { await onRevoke(invite); }
    catch (err) { setError(`Couldn't revoke the invite: ${err instanceof Error ? err.message : "try again"}`); }
    finally { setBusy(false); }
  };
  /** "Admin · Expires Jan 2, 2027" */
  const detail = `${roleName(invite.role)} · ${expired ? "Expired" : "Expires"} ${formatDate(invite.expiresAt)}`;
  return { copied, copy: () => void copy(invite.url), busy, revoke: () => void revoke(), expired, detail, error: error ?? (copied === "failed" ? COPY_FAILED : null) };
}

function InviteRow({ invite, onRevoke }: { invite: PanelInvite; onRevoke: (invite: PanelInvite) => Promise<unknown> }) {
  const a = useInviteActions(invite, onRevoke);
  return <div>
    <div className="td-project-panel-row td-project-panel-inviteentry">
      <div className="td-project-panel-rowtext"><span className="td-project-panel-label">{invite.email ?? "Anyone with the link"}</span><span className="td-project-panel-hint">{a.detail}</span></div>
      <div className="td-project-panel-control"><Button icon={copyIcon(a.copied, "copy")} disabled={a.expired} onClick={a.copy}>{a.copied === "copied" ? "Copied" : "Copy link"}</Button><Button disabled={a.busy} onClick={a.revoke}>{a.busy ? "Revoking…" : "Revoke"}</Button></div>
    </div>
    <InlineError message={a.error} />
  </div>;
}

/**
 * Members › Invite link: the Project's one link that several people can join with (a group chat), whose preview names
 * the Project. Without one: pick Editor or Viewer and Create link, which copies it. With one: its role (changed in
 * place), Copy link and Reset, which asks first since the link people already have stops working.
 */
function InviteLinkRow({ link, onMake, onRole }: { link: PanelInvite | null; onMake: (role: InviteLinkRole) => Promise<{ url: string }>; onRole?: (invite: PanelInvite, role: InviteLinkRole) => Promise<unknown> }) {
  const [copied, copy] = useCopy(900);
  const [role, setRole] = useState<InviteLinkRole>("editor");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now] = useState(() => Date.now());
  const expired = !!link && new Date(link.expiresAt).getTime() <= now;
  const full = !!link && (link.uses ?? 0) >= INVITE_LINK_MAX_JOINS;
  const linkRole: InviteLinkRole = link?.role === "viewer" ? "viewer" : link ? "editor" : role;
  const why = (err: unknown) => (err instanceof Error && err.message ? err.message : "try again");
  const make = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const made = await onMake(linkRole);
      setConfirm(false);
      await copy(made.url);
    } catch (err) {
      setError(`Couldn't ${link ? "reset" : "create"} the invite link: ${why(err)}`);
    } finally {
      setBusy(false);
    }
  };
  const changeRole = async (next: InviteLinkRole) => {
    if (!link || !onRole) return setRole(next);
    setError(null);
    try { await onRole(link, next); }
    catch (err) { setError(`Couldn't change the invite link's role: ${why(err)}`); }
  };
  const hint = confirm ? "Reset the link? The one you shared stops working."
    : !link ? "One link several people can join with. Its preview names the Project."
    : full ? `${INVITE_LINK_MAX_JOINS} joined, the most for one link. Reset it to invite more people.`
    : expired ? `Expired ${formatDate(link.expiresAt)}. Reset it to invite more people.`
    : `${link.uses ?? 0} joined · Expires ${formatDate(link.expiresAt)}`;
  return <div>
    <div className="td-project-panel-row td-project-panel-inviteentry" data-setting="invite-link">
      <div className="td-project-panel-rowtext"><span className="td-project-panel-label">Invite link</span><span className="td-project-panel-hint">{hint}</span></div>
      <div className="td-project-panel-control">
        {confirm ? <>
          <Button variant="ghost" onClick={() => setConfirm(false)}>Cancel</Button>
          <Button variant="subtle" disabled={busy} onClick={() => void make()}>{busy ? "Resetting…" : "Reset link"}</Button>
        </> : <>
          <Select aria-label="Invite link role" value={linkRole} options={LINK_ROLES} onChange={(v) => void changeRole(v)} placement="bottom-end" tier="detached" width={260} disabled={!!link && (!onRole || expired)} />
          {link ? <>
            <Button icon={copyIcon(copied, "link")} disabled={expired || full} onClick={() => void copy(link.url)}>{copied === "copied" ? "Copied" : "Copy link"}</Button>
            <Button onClick={() => setConfirm(true)}>Reset</Button>
          </> : <Button icon={copyIcon(copied, "link")} disabled={busy} onClick={() => void make()}>{busy ? "Creating…" : "Create link"}</Button>}
        </>}
      </div>
    </div>
    <InlineError message={error ?? (copied === "failed" ? COPY_FAILED : null)} />
  </div>;
}
