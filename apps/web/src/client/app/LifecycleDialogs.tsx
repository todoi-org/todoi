// The project lifecycle dialogs on real data: ProjectDialog (new project / group) and ProjectPanel
// (settings, members, activity). One instance in the shell; opened through useLifecycle.
import { useQueries } from "@tanstack/react-query";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";

import { projectUrl } from "./links";

import type { MemberRole, ProjectSettingsSection } from "../../shared/enums";
import { api, unwrap, type ProjectDetail, errorMessage, explain, retryAdvice } from "../data/api";
import { newId } from "../data/mutations";
import { useProjectInvites, useProjectMutations } from "../data/projects";
import { projectQuery, useActivity, useGroups, useProject } from "../data/queries";
import type { IconName } from "../design/core/Icon";
import { ConfirmDialog } from "../design/core/Dialog";
import { count, joinAnd } from "../design/core/text";
import { ProjectDialog, type NewGroup, type NewProject } from "../design/project/ProjectDialog";
import { ProjectPanel, type PanelAction, type ProjectPatch } from "../design/project/ProjectPanel";
import { copyText } from "../design/core/clipboard";
import { snapshotUndo } from "./snapshotUndo";
import { copyAndNotify, quote, useFeedback } from "./feedback";
import { useGroupChoices } from "./groupChoices";
import { useDeleteGroup, useLifecycle, useRemoveProject, type DeleteGroup } from "./lifecycle";
import { requestQuickAdd } from "./quickAddRequest";
import { activityView, avatarColorVar } from "./items";
import { useCurrentUser } from "./session";
import { StateDialog } from "./StateDialog";
import { projectQueryRef, rememberSlug, useOpenProject, useProjectNavigate } from "./projectNav";
import { useOpenResult } from "./search";

/** The group a first Project goes into when the account has none (the starter workspace's own name and prefix) */
const DEFAULT_GROUP = { name: "Projects", keyPrefix: "PRO" } as const;

export function LifecycleDialogs() {
  const dialog = useLifecycle((s) => s.dialog);
  const close = useLifecycle((s) => s.close);
  const groups = useGroups();
  // Its default group is read only while New Project is open
  const groupChoices = useGroupChoices(dialog?.kind === "project");
  const m = useProjectMutations();
  const notify = useFeedback((s) => s.notify);
  const openProject = useOpenProject();
  const navigate = useNavigate();
  const projects = (groups.data ?? []).flatMap((g) => g.projects);
  // The dialog stays open with the values until the server has the project; a failure shows in the dialog.
  const createProject = async (p: NewProject) => {
    const id = newId();
    // An account with no Project group yet (one made without the starter workspace) gets "Projects" first, as the
    // starter workspace has, instead of a Create that silently does nothing.
    let groupId = p.groupId;
    let groupName = groups.data?.find((x) => x.id === groupId)?.name;
    if (!groupId) {
      groupId = newId();
      groupName = DEFAULT_GROUP.name;
      await m.createGroup.mutateAsync({ id: groupId, ...DEFAULT_GROUP, quiet: true }).catch(explain);
    }
    const made = await m.createProject.mutateAsync({ id, groupId, name: p.name, icon: p.icon, color: p.color ?? undefined, visibility: p.visibility, defaultView: p.defaultView, lists: p.lists ? p.lists.map(([n, r]) => [n, r ?? null] as [string, typeof r | null]) : undefined, copyFrom: p.copyFrom ?? undefined, quiet: true }).catch(explain);
    rememberSlug(made.project);
    const g = { name: groupName };
    const lists = made.lists.map((l) => l.name);
    close();
    notify({ message: `Created ${quote(p.name)} in ${g?.name ?? "the group"}${lists.length ? ` with ${lists.join(" · ")}` : ""}`, icon: "check" });
    // The new project opens with the cursor in its first list's add row, ready for the first item
    if (lists.length) requestQuickAdd(id);
    openProject(id);
  };
  const createGroup = async (g: NewGroup) => {
    await m.createGroup.mutateAsync({ id: newId(), name: g.name, keyPrefix: g.keyPrefix, quiet: true }).catch(explain);
    close();
    notify({ message: `Created the group ${quote(g.name)} — keys start at ${g.keyPrefix}-1`, icon: "check" });
  };
  const edit = dialog?.kind === "group" ? dialog.edit : undefined;
  /** Only what changed is sent; the toast names the new name and, when it changed, the new prefix */
  const saveGroup = async (g: NewGroup) => {
    if (!edit) return;
    const patch = { ...(g.name !== edit.name ? { name: g.name } : {}), ...(g.keyPrefix !== edit.keyPrefix ? { keyPrefix: g.keyPrefix } : {}) };
    if (Object.keys(patch).length) await m.updateGroup.mutateAsync({ id: edit.id, ...patch, quiet: true }).catch(explain);
    close();
    if (Object.keys(patch).length) notify({ message: patch.keyPrefix ? `Saved ${quote(g.name)} — keys now start with ${g.keyPrefix}-` : `Renamed the group to ${quote(g.name)}`, icon: "check" });
  };
  return (
    <>
      <ProjectDialog
        open={dialog?.kind === "project" || dialog?.kind === "group"}
        kind={dialog?.kind === "group" ? "group" : "project"}
        groups={groupChoices.groups.map((g) => ({ id: g.id, name: g.name }))}
        defaultGroupId={dialog?.kind === "project" ? (groupChoices.groups.some((g) => g.id === dialog.groupId) ? dialog.groupId : groupChoices.defaultGroupId) : undefined}
        defaultTemplate={dialog?.kind === "project" ? dialog.template : undefined}
        projects={projects.map((p) => ({ id: p.id, name: p.name, icon: p.icon as IconName | null, color: p.color }))}
        onCreateProject={createProject}
        onCreateGroup={createGroup}
        editGroup={edit}
        onSaveGroup={saveGroup}
        onOpenProjects={() => {
          close();
          void navigate({ to: "/projects" });
        }}
        onClose={close}
      />
      {dialog?.kind === "deleteGroup" ? <DeleteGroupDialog group={dialog.group} onClose={close} /> : null}
      {dialog?.kind === "settings" ? <SettingsPanel projectId={dialog.projectId} section={dialog.section} onClose={close} /> : null}
    </>
  );
}

/**
 * Delete group asks first. With projects still in it, it names them: they go to the Trash with the
 * group, and the people who share them lose access. One that belongs to someone else stops it, as
 * the server would.
 */
function DeleteGroupDialog({ group, onClose }: { group: DeleteGroup; onClose: () => void }) {
  const deleteGroup = useDeleteGroup();
  const { user } = useCurrentUser();
  const [busy, setBusy] = useState(false);
  const { projects } = group;
  const other = projects.find((p) => p.role !== "owner");
  const names = projects.length > 4 ? [...projects.slice(0, 3).map((p) => quote(p.name)), `${projects.length - 3} more`] : projects.map((p) => quote(p.name));
  // Everyone else in these Projects, once each, by the name they go by here
  const details = useQueries({ queries: other ? [] : projects.map((p) => projectQuery(p.id)) });
  const people = [...new Map(details.flatMap((q) => q.data?.members ?? []).filter((m) => m.userId !== user?.id).map((m) => [m.userId, m.name] as const)).values()];
  const losing = people.length ? ` ${joinAnd(people.length > 3 ? [...people.slice(0, 2), `${people.length - 2} others`] : people)} will lose access.` : "";
  const confirm = () => {
    if (other) return onClose();
    setBusy(true);
    // A refusal is explained by the query client; the dialog closes either way
    void deleteGroup(group).catch(() => undefined).finally(onClose);
  };
  return (
    <ConfirmDialog
      open
      danger={!other}
      title={projects.length && !other ? `Delete ${quote(group.name)} and its ${projects.length === 1 ? "Project" : count(projects.length, "project")}?` : `Delete the Project group ${quote(group.name)}?`}
      body={
        other
          ? `${quote(other.name)} belongs to someone else. Ask its owner to move it to another group or delete it first.`
          : projects.length
            ? `${joinAnd(names)} ${projects.length === 1 ? "goes" : "go"} to the Trash with it.${losing} Undo brings ${projects.length === 1 ? "it" : "them"} back, and so does restoring a Project from the Trash.`
            : "It has no Projects. Undo brings it back."
      }
      confirmLabel={other ? "OK" : projects.length ? `Delete Project group and ${projects.length === 1 ? "Project" : "Projects"}` : "Delete Project group"}
      busy={busy}
      busyLabel="Deleting…"
      onConfirm={confirm}
      onClose={onClose}
    />
  );
}

function SettingsPanel({ projectId, section, onClose }: { projectId: string; section?: ProjectSettingsSection; onClose: () => void }) {
  const project = useProject(projectId);
  const activity = useActivity(projectId);
  const m = useProjectMutations();
  const removeProject = useRemoveProject();
  const notify = useFeedback((s) => s.notify);
  const navigate = useNavigate();
  const router = useRouter();
  const goToProject = useProjectNavigate();
  const openResult = useOpenResult();
  const [open, setOpen] = useState(true);
  const { user } = useCurrentUser();
  const groups = useGroups();
  const p = project.data;
  const admin = p?.members.some((x) => x.userId === user?.id && (x.role === "owner" || x.role === "admin")) ?? false;
  const invites = useProjectInvites(projectId, admin);
  if (project.isError) return <StateDialog title="Couldn't load the Project settings" body={`${errorMessage(project.error)} ${retryAdvice(project.error)}`} action={{ label: "Retry", onClick: () => void project.refetch() }} onClose={onClose} />;
  if (!p || !user) return <StateDialog title="Opening the Project settings…" body="pending" onClose={onClose} />;
  const me = p.members.find((x) => x.userId === user.id);
  const role: MemberRole = me?.role ?? "viewer";
  // Only the group's owner may change its Item ID prefix (server: access.ts); a group the account can't list isn't theirs
  const ownsGroup = !!groups.data?.some((g) => g.id === p.groupId && g.ownerId === user.id);
  // A refused change is explained by the query client; the panel puts the field back (ProjectPanel).
  const patch = (c: ProjectPatch) => m.updateProject.mutateAsync({ id: p.id, ...c });
  const finish = () => {
    setOpen(false);
    onClose();
  };
  const leaveTo = () => {
    finish();
    void navigate({ to: "/projects" });
  };
  const act = (a: PanelAction) => {
    if (a === "archive" || a === "delete") removeProject(p, a, leaveTo);
    else if (a === "leave") {
      m.removeMember.mutate({ projectId: p.id, userId: user.id }, { onSuccess: () => {
        notify({ message: `Left ${quote(p.name)}`, icon: "log-out" });
        leaveTo();
      } });
    } else if (a === "open-archive") {
      finish();
      void navigate({ to: "/archive", search: { project: projectQueryRef(p.id, p.slug) } });
    } else if (a === "open-group-settings") {
      // The Project groups page, on this Project's group, where its Item ID prefix is changed. Stamped (`groupLanding`), as
      // the same address alone is no navigation to the router, so the link followed again from that page lands again;
      // from that page it replaces the entry, so Back doesn't step through the page twice.
      finish();
      void navigate({ to: "/groups", search: { group: p.groupId }, state: { groupLanding: Date.now() }, replace: router.state.location.pathname === "/groups" });
    }
  };
  return (
    <ProjectPanel
      open={open}
      project={{ id: p.id, name: p.name, icon: p.icon as IconName | null, color: p.color, background: p.background, description: p.description, visibility: p.visibility, defaultView: p.defaultView, linkStatuses: p.linkStatuses, checkedMove: p.checkedMove, groupId: p.groupId, groupName: p.groupName, keyPrefix: p.keyPrefix, ownsGroup, url: projectUrl(p), role }}
      members={p.members.map((x) => ({ id: x.userId, name: x.name, email: x.email, role: x.role, image: x.image, isAnonymous: x.isAnonymous, color: avatarColorVar(x.avatarColor) }))}
      invites={invites.data}
      invitesLoading={invites.isPending}
      invitesError={invites.isError ? `Couldn't load invites: ${errorMessage(invites.error)}` : undefined}
      onRetryInvites={() => void invites.refetch()}
      onRevokeInvite={(invite) => m.revokeInvite.mutateAsync({ projectId, code: invite.code, quiet: true })}
      onMakeInviteLink={(r) => m.createInviteLink.mutateAsync({ projectId, role: r, quiet: true })}
      onInviteLinkRole={(invite, r) => m.setInviteLinkRole.mutateAsync({ projectId, code: invite.code, role: r, quiet: true })}
      onTransferOwnership={async (member) => {
        await m.transferOwnership.mutateAsync({ projectId, userId: member.id, quiet: true });
        notify({ message: `Transferred ${quote(p.name)} to ${member.name}. You’re now an admin.`, icon: "check" });
      }}
      activity={(activity.data ?? []).map((a) => activityView(a, p.keyPrefix, a.actor))}
      archivedCount={p.archivedCount}
      currentUserId={user.id}
      section={section}
      onChange={patch}
      onAction={act}
      onChangeRole={(mem, r) => m.setMember.mutate({ projectId: p.id, userId: mem.id, role: r })}
      onRemoveMember={(mem) => m.removeMember.mutate({ projectId: p.id, userId: mem.id }, { onSuccess: () => notify({ message: `Removed ${mem.name} from ${quote(p.name)}`, icon: "user-x", restore: snapshotUndo([{ id: mem.id, before: { role: mem.role }, after: { role: null }, restore: () => m.setMember.mutateAsync({ projectId: p.id, userId: mem.id, role: mem.role, quiet: true }) }], async (id) => { const fresh = await api.api.projects[":id"].$get({ param: { id: p.id } }).then((r) => unwrap<ProjectDetail>(r)); return { role: fresh.members.find((member) => member.userId === id)?.role ?? null }; }) }) })}
      // The server emails the invite unless the admin unticked Email the invite, the address belongs to an account
      // that turned invite emails off, or a limit on invite emails is reached; then the link is copied for the admin to send themselves.
      onInvite={async (email, r, sendEmail) => {
        const invite = await m.createInvite.mutateAsync({ projectId: p.id, email, role: r, sendEmail, quiet: true }).catch(explain);
        const copyLink = { undo: () => void copyAndNotify(invite.url, "Copied the invite link"), actionLabel: "Copy link", standalone: true };
        if (invite.emailed) return notify({ message: `Emailed an invite to ${email}`, icon: "check", ...copyLink });
        const copied = await copyText(invite.url);
        // Past a limit on invite emails (shared/inviteLimits.ts) the server says which; the link goes the same way
        const message = invite.notEmailed
          ? `${invite.notEmailed.message} ${copied ? "Copied the invite link. Send it to them yourself." : "Copy the link to send it yourself."}`
          : copied ? `Copied an invite link for ${email}. Send it to them yourself.` : `Created an invite for ${email}. Copy the link to send it yourself.`;
        // A limit's longer message stays until dismissed, so there's time to read it
        notify({ message, icon: "mail", ...(copied ? {} : copyLink), ...(invite.notEmailed ? { sticky: true } : {}) });
      }}
      // The key opens its Item over the Project (an Item deleted since says so there)
      onOpenEntry={(entry) => {
        finish();
        if (entry.itemId) openResult.item({ id: entry.itemId, projectId: p.id });
        else void goToProject(p.id);
      }}
      onClose={finish}
    />
  );
}
