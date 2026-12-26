// Project and group mutations (create, settle, archive / restore / delete, members) and the archive listing.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { MemberRole } from "../../shared/enums";
import type { ImportProjectInput } from "../../shared/import";
import type { InviteLinkRole, InviteNotEmailed } from "../../shared/inviteLimits";
import type { CreateGroupInput, CreateProjectInput, FirstProjectInput, MoveProjectGroupInput, UpdateGroupInput, UpdateProjectInput } from "../../shared/projects";
import { api, unwrap } from "./api";
import type { Quiet } from "./mutations";
import { keys } from "./queries";
import type { InferResponseType } from "hono/client";

export type ArchiveListing = InferResponseType<typeof api.api.archive.$get, 200>;
export const archiveQueryKey = (projectId?: string) => ["archive", projectId ?? "all"] as const;
export const useArchive = (projectId?: string, enabled = true) => useQuery({ queryKey: archiveQueryKey(projectId), queryFn: ({ signal }) => api.api.archive.$get({ query: projectId ? { projectId } : {} }, { init: { signal } }).then((r) => unwrap<ArchiveListing>(r)), enabled });

export type ProjectInvite = InferResponseType<(typeof api.api.projects)[":id"]["invites"]["$get"], 200>[number];
export const projectInvitesKey = (projectId: string) => ["project-invites", projectId] as const;
export const useProjectInvites = (projectId: string, enabled: boolean) => useQuery({ queryKey: projectInvitesKey(projectId), queryFn: ({ signal }) => api.api.projects[":id"].invites.$get({ param: { id: projectId } }, { init: { signal } }).then((r) => unwrap<ProjectInvite[]>(r)), enabled });

export function useProjectMutations() {
  const qc = useQueryClient();
  const refresh = (projectId?: string) => Promise.all([
    qc.invalidateQueries({ queryKey: keys.groups }),
    qc.invalidateQueries({ queryKey: ["archive"] }),
    qc.invalidateQueries({ queryKey: ["item"] }),
    qc.invalidateQueries({ queryKey: projectId ? keys.project(projectId) : ["project"] }),
    qc.invalidateQueries({ queryKey: projectId ? keys.items({ projectId }) : ["items"] }),
  ]);
  const createProject = useMutation({ mutationFn: ({ quiet: _quiet, ...input }: CreateProjectInput & Quiet) => api.api.projects.$post({ json: input }).then((r) => unwrap<{ project: { id: string; name: string; slug: string }; lists: Array<{ name: string }> }>(r)), onSettled: () => refresh() });
  const importProject = useMutation({ mutationFn: ({ quiet: _quiet, ...input }: ImportProjectInput & Quiet) => api.api.projects.import.$post({ json: input }, { headers: { "X-Todoi-Operation-Id": input.id } }).then((r) => unwrap<{ project: { id: string; name: string; slug: string }; items: number }>(r)), onSettled: () => refresh() });
  const createGroup = useMutation({ mutationFn: ({ quiet: _quiet, ...input }: CreateGroupInput & Quiet) => api.api.groups.$post({ json: input }).then((r) => unwrap<{ id: string; name: string }>(r)), onSettled: () => refresh() });
  const updateProject = useMutation({ mutationFn: (vars: { id: string } & UpdateProjectInput) => api.api.projects[":id"].$patch({ param: { id: vars.id }, json: vars }).then((r) => unwrap(r)), onSettled: (_d, _e, v) => refresh(v.id) });
  /** Another group: its items take new keys there; the reply carries what an Undo hands back */
  const moveProjectGroup = useMutation({ mutationFn: ({ quiet: _quiet, id, ...json }: { id: string } & MoveProjectGroupInput & Quiet) => api.api.projects[":id"].group.$post({ param: { id }, json }).then((r) => unwrap<{ rekeyed: number; restore: { groupId: string; keys: Array<{ itemId: string; keyNumber: number }> } }>(r)), onSettled: (_d, _e, v) => refresh(v.id) });
  const updateGroup = useMutation({ mutationFn: ({ quiet: _quiet, id, ...json }: { id: string } & UpdateGroupInput & Quiet) => api.api.groups[":id"].$patch({ param: { id }, json }).then((r) => unwrap(r)), onSettled: () => refresh() });
  const archiveProject = useMutation({ mutationFn: ({ id }: { id: string } & Quiet) => api.api.projects[":id"].archive.$post({ param: { id } }).then((r) => unwrap(r)), onSettled: (_d, _e, v) => refresh(v.id) });
  const restoreProject = useMutation({ mutationFn: ({ id }: { id: string } & Quiet) => api.api.projects[":id"].restore.$post({ param: { id } }).then((r) => unwrap(r)), onSettled: (_d, _e, v) => refresh(v.id) });
  const deleteProject = useMutation({ mutationFn: ({ id }: { id: string } & Quiet) => api.api.projects[":id"].$delete({ param: { id } }).then((r) => unwrap<void>(r)), onSettled: (_d, _e, v) => refresh(v.id) });
  /** `withProjects`: the group's live projects go to the Trash with it; the reply lists them for Undo (`restoreGroup`) */
  const deleteGroup = useMutation({ mutationFn: ({ id, withProjects }: { id: string; withProjects?: boolean } & Quiet) => api.api.groups[":id"].$delete({ param: { id }, query: withProjects ? { withProjects: "true" } : {} }).then((r) => unwrap<{ projectIds: string[] }>(r)), onSettled: () => refresh() });
  const restoreGroup = useMutation({ mutationFn: ({ id, projectIds }: { id: string; projectIds: string[] } & Quiet) => api.api.groups[":id"].restore.$post({ param: { id }, json: { projectIds } }).then((r) => unwrap<void>(r)), onSettled: () => refresh() });
  const setMember = useMutation({ mutationFn: (vars: { projectId: string; userId: string; role: MemberRole } & Quiet) => api.api.projects[":id"].members[":userId"].$put({ param: { id: vars.projectId, userId: vars.userId }, json: { role: vars.role } }).then((r) => unwrap(r)), onSettled: (_d, _e, v) => refresh(v.projectId) });
  const removeMember = useMutation({ mutationFn: (vars: { projectId: string; userId: string } & Quiet) => api.api.projects[":id"].members[":userId"].$delete({ param: { id: vars.projectId, userId: vars.userId } }).then((r) => unwrap<void>(r)), onSettled: (_d, _e, v) => refresh(v.projectId) });
  const destroyItem = useMutation({ mutationFn: ({ id }: { id: string } & Quiet) => api.api.archive.items[":id"].$delete({ param: { id } }).then((r) => unwrap<void>(r)), onSettled: () => refresh() });
  const createInvite = useMutation({ mutationFn: ({ projectId, email, role, sendEmail }: { projectId: string; email: string; role: Exclude<MemberRole, "owner">; sendEmail: boolean } & Quiet) => api.api.projects[":id"].invites.$post({ param: { id: projectId }, json: { email, role, sendEmail } }).then((r) => unwrap<{ url: string; emailed: boolean; notEmailed: { reason: InviteNotEmailed; message: string } | null }>(r)), onSettled: (_d, _e, v) => qc.invalidateQueries({ queryKey: projectInvitesKey(v.projectId) }) });
  /** The Project's invite link (a reusable invite): made anew, which stops the one before (Reset link) */
  const createInviteLink = useMutation({ mutationFn: ({ projectId, role }: { projectId: string; role: InviteLinkRole } & Quiet) => api.api.projects[":id"].invites.$post({ param: { id: projectId }, json: { role, reusable: true } }).then((r) => unwrap<ProjectInvite>(r)), onSettled: (_d, _e, v) => qc.invalidateQueries({ queryKey: projectInvitesKey(v.projectId) }) });
  const setInviteLinkRole = useMutation({ mutationFn: ({ code, role }: { projectId: string; code: string; role: InviteLinkRole } & Quiet) => api.api.invites[":code"].$patch({ param: { code }, json: { role } }).then((r) => unwrap<ProjectInvite>(r)), onSettled: (_d, _e, v) => qc.invalidateQueries({ queryKey: projectInvitesKey(v.projectId) }) });
  const revokeInvite = useMutation({ mutationFn: ({ code }: { code: string; projectId: string } & Quiet) => api.api.invites[":code"].$delete({ param: { code } }).then((r) => unwrap(r)), onSettled: (_d, _e, v) => qc.invalidateQueries({ queryKey: projectInvitesKey(v.projectId) }) });
  const transferOwnership = useMutation({ mutationFn: ({ projectId, userId }: { projectId: string; userId: string } & Quiet) => api.api.projects[":id"].ownership.$post({ param: { id: projectId }, json: { userId } }).then((r) => unwrap(r)), onSettled: (_d, _e, v) => refresh(v.projectId) });
  const destroyProject = useMutation({ mutationFn: ({ id }: { id: string } & Quiet) => api.api.archive.projects[":id"].$delete({ param: { id } }).then((r) => unwrap<void>(r)), onSettled: () => refresh() });
  /** A List deleted with its Items: back from the Trash with them (its Undo deletes it with them again), or gone for good */
  const restoreList = useMutation({ mutationFn: ({ id }: { id: string; projectId?: string } & Quiet) => api.api.archive.lists[":id"].restore.$post({ param: { id } }).then((r) => unwrap(r)), onSettled: (_d, _e, v) => refresh(v.projectId) });
  const destroyList = useMutation({ mutationFn: ({ id }: { id: string } & Quiet) => api.api.archive.lists[":id"].$delete({ param: { id } }).then((r) => unwrap<void>(r)), onSettled: () => refresh() });
  const trashList = useMutation({ mutationFn: ({ id }: { id: string; projectId?: string } & Quiet) => api.api.lists[":id"].$delete({ param: { id }, query: { withItems: "true" } }).then((r) => unwrap(r)), onSettled: (_d, _e, v) => refresh(v.projectId) });
  /** The welcome's first step: the untouched starter takes one of the PROJECT_TEMPLATES */
  const shapeStarter = useMutation({ mutationFn: (json: FirstProjectInput) => api.api.me["first-project"].$post({ json }).then((r) => unwrap<void>(r)), onSettled: (_d, _e, v) => refresh(v.projectId) });
  return { transferOwnership, revokeInvite, createProject, importProject, createGroup, updateProject, moveProjectGroup, updateGroup, archiveProject, restoreProject, deleteProject, deleteGroup, restoreGroup, setMember, removeMember, createInvite, createInviteLink, setInviteLinkRole, destroyItem, destroyProject, restoreList, destroyList, trashList, shapeStarter, refresh };
}
