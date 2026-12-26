// Which lifecycle dialog is open (New project / New or Edit group / Delete group / Project settings), app-wide, so the
// sidebar, the sidebar's Create menu, the Projects and Groups pages and the SubNavbar can all open them.
import type { ProjectSettingsSection } from "../../shared/enums";
import { useNavigate } from "@tanstack/react-router";
import { create } from "zustand";

import { useProjectMutations } from "../data/projects";
import { quote, useFeedback } from "./feedback";

export interface EditGroup {
  id: string;
  name: string;
  keyPrefix: string;
}

/** A group to delete, with the projects in it that would go to the Trash too */
export interface DeleteGroup {
  id: string;
  name: string;
  projects: Array<{ id: string; name: string; role: string }>;
}

interface LifecycleStore {
  /** `edit`: the group being renamed or given another Item ID prefix; without it the dialog creates one */
  dialog: { kind: "project"; groupId?: string; template?: string } | { kind: "group"; edit?: EditGroup } | { kind: "deleteGroup"; group: DeleteGroup } | { kind: "settings"; projectId: string; section?: ProjectSettingsSection } | null;
  /** `template`: Start from preselected (the first-run choices on an empty account) */
  openNewProject: (groupId?: string, template?: string) => void;
  openNewGroup: () => void;
  openEditGroup: (group: EditGroup) => void;
  /** Asks first, naming the projects that go to the Trash with the group */
  openDeleteGroup: (group: DeleteGroup) => void;
  openSettings: (projectId: string, section?: ProjectSettingsSection) => void;
  close: () => void;
}

export const useLifecycle = create<LifecycleStore>()((set) => ({
  dialog: null,
  openNewProject: (groupId, template) => set({ dialog: { kind: "project", groupId, template } }),
  openNewGroup: () => set({ dialog: { kind: "group" } }),
  openEditGroup: (edit) => set({ dialog: { kind: "group", edit } }),
  openDeleteGroup: (group) => set({ dialog: { kind: "deleteGroup", group } }),
  openSettings: (projectId, section) => set({ dialog: { kind: "settings", projectId, section } }),
  close: () => set({ dialog: null }),
}));

/**
 * "Show Archive" for an archive toast: where the archived thing went — the Project's Archive for an Item of one, else
 * the account's (archived Projects and Inbox Items).
 */
export function useShowArchive() {
  const navigate = useNavigate();
  return (projectId?: string | null) => ({ label: "Show Archive", onClick: () => void navigate({ to: "/archive", search: projectId ? { project: projectId } : {} }) });
}

/**
 * Archive a project or move it to the Trash, and say so (with Undo, and for an archive "Show Archive") only once the
 * server has done it; a refusal is explained by the query client instead. `then` runs after success (leave the
 * project's page): the toast keeps its Undo through that move (`carry`).
 */
export function useRemoveProject() {
  const m = useProjectMutations();
  const showArchive = useShowArchive();
  return (p: { id: string; name: string }, how: "archive" | "delete", then?: () => void) =>
    (how === "archive" ? m.archiveProject : m.deleteProject).mutate(
      { id: p.id },
      {
        onSuccess: () => {
          useFeedback.getState().notify({
            message: `${how === "archive" ? "Archived" : "Deleted"} ${quote(p.name)}`,
            icon: how === "archive" ? "archive" : "trash-2",
            restore: () => m.restoreProject.mutateAsync({ id: p.id, quiet: true }),
            link: how === "archive" ? showArchive() : undefined,
            carry: !!then,
          });
          then?.();
        },
      },
    );
}

/**
 * Delete a project group, and the projects still in it, once the server has done it (the confirmation asks first):
 * the projects go to the Trash with the group, and Undo brings both back. A refusal is explained by the query client.
 */
export function useDeleteGroup() {
  const m = useProjectMutations();
  return (g: DeleteGroup) =>
    m.deleteGroup.mutateAsync({ id: g.id, withProjects: g.projects.length > 0 }).then(({ projectIds }) =>
      useFeedback.getState().notify({
        message: projectIds.length ? `Deleted the group ${quote(g.name)} and ${projectIds.length === 1 ? "its Project" : `its ${projectIds.length} projects`}` : `Deleted the group ${quote(g.name)}`,
        icon: "trash-2",
        restore: () => m.restoreGroup.mutateAsync({ id: g.id, projectIds, quiet: true }),
      }),
    );
}
