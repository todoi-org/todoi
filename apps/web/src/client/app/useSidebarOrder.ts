// The sidebar's arrangement on real data: the account's order (prefs.sidebarOrder) applied to the groups, reordering
// written back to the account, and a project dropped into another group moved for real — its items take new keys
// there — when the viewer may: owner of the project and of the destination group (the API's rule, access.ts).
// One toast with Undo for a group move; reordering inside the sidebar is quiet. Spec: DESIGN.md › Sidebar reordering.
import { useCallback, useMemo } from "react";
import { create } from "zustand";

import type { GroupWithProjects } from "../data/api";
import { useProjectMutations } from "../data/projects";
import { useSyncState } from "../data/sync";
import { moveToGroup } from "../data/syncModel";
import type { IconName } from "../design/core/Icon";
import { quote } from "../design/core/text";
import { moveId, orderBy } from "../design/navigation/sidebarArrangement";
import { notifyFailure, useFeedback } from "./feedback";
import { usePrefs } from "./prefs";
import { projectIconColorVar } from "../design/board/listIcons";
import { projectIconColor } from "../../shared/enums";

// A group move on its way to the server, by project: every arrangement (the sidebar, Settings › Sidebar order, the
// Project groups page) shows it from the drop on, whatever the cached groups say meanwhile. The sync redraws those from
// the device's copy on every queued write (syncModel › moveToGroup keeps a queued move there), and the sidebar order's
// own write is queued a moment before the move's: without this the row would flash back to its old group.
const usePendingMoves = create<Record<string, { groupId: string }>>(() => ({}));
/** `projectId` shows in `groupId` until `send` settles; by then the server's groups have it */
async function whileMoving<T>(projectId: string, groupId: string, send: () => Promise<T>): Promise<T> {
  // A later move of the same project replaces this entry, and is then the one to clear it
  const entry = { groupId };
  usePendingMoves.setState({ [projectId]: entry });
  try {
    return await send();
  } finally {
    if (usePendingMoves.getState()[projectId] === entry) usePendingMoves.setState(({ [projectId]: _settled, ...rest }) => rest, true);
  }
}
// A sign-out never settles a move still waiting to go out (offline): its overlay leaves with the account
useSyncState.subscribe((s, prev) => {
  if (s.ownerId !== prev.ownerId) usePendingMoves.setState({}, true);
});

export function useSidebarOrder(data: GroupWithProjects[] | undefined, userId: string | undefined) {
  const saved = usePrefs((s) => s.sidebarOrder);
  const setPrefs = usePrefs((s) => s.set);
  const pm = useProjectMutations();
  const notify = useFeedback((s) => s.notify);
  const pending = usePendingMoves();
  const groups = useMemo(() => {
    let moved = data ?? [];
    for (const [id, { groupId }] of Object.entries(pending)) moved = moveToGroup(moved, id, groupId);
    return moved.map((g) => ({ ...g, projects: orderBy(g.projects, saved.projects[g.id]) }));
  }, [data, saved.projects, pending]);

  /** Its own group always takes a project; another one only for the owner of the project who also owns that group */
  const canMoveProject = useCallback(
    (projectId: string, groupId: string) => {
      const p = groups.flatMap((g) => g.projects).find((x) => x.id === projectId);
      const g = groups.find((x) => x.id === groupId);
      return !!p && !!g && (p.groupId === groupId || (p.role === "owner" && !!userId && g.ownerId === userId));
    },
    [groups, userId],
  );

  const onReorder = (top: string[]) => setPrefs({ sidebarOrder: { ...saved, top } });

  const onProjectMove = (projectId: string, groupId: string, index: number) => {
    const from = groups.find((g) => g.projects.some((p) => p.id === projectId));
    const to = groups.find((g) => g.id === groupId);
    const project = from?.projects.find((p) => p.id === projectId);
    if (!from || !to || !project) return;
    const ids = (g: { projects: Array<{ id: string }> }) => g.projects.map((p) => p.id);
    if (from.id === groupId) {
      setPrefs({ sidebarOrder: { ...saved, projects: { ...saved.projects, [groupId]: moveId(ids(to), projectId, index) } } });
      return;
    }
    if (!canMoveProject(projectId, groupId)) return;
    /** The sidebar order with the project out of `to` and back in its old place in `from` (the server files it last
     * there); whatever else was rearranged meanwhile stays */
    const home = () => {
      const now = usePrefs.getState().sidebarOrder;
      const rest = (now.projects[from.id] ?? ids(from)).filter((x) => x !== projectId);
      return { ...now, projects: { ...now.projects, [from.id]: moveId(rest, projectId, ids(from).indexOf(projectId)), [groupId]: (now.projects[groupId] ?? []).filter((x) => x !== projectId) } };
    };
    setPrefs({ sidebarOrder: { ...saved, projects: { ...saved.projects, [from.id]: ids(from).filter((x) => x !== projectId), [groupId]: moveId(ids(to), projectId, index) } } });
    // At once on screen, and there while the server reissues the keys
    whileMoving(projectId, groupId, () => pm.moveProjectGroup.mutateAsync({ id: projectId, groupId, quiet: true })).then(
      (r) =>
        notify({
          message: `Moved ${quote(project.name)} to ${to.name}${r.rekeyed ? ` — its Item keys now start with ${to.keyPrefix}` : ""}`,
          history: `Moved ${quote(project.name)} to ${to.name}`,
          icon: "folder-input",
          // Back at once too, in its old place, while the server reissues the old keys
          restore: async () => {
            const moved = usePrefs.getState().sidebarOrder;
            usePrefs.getState().set({ sidebarOrder: home() });
            try {
              await whileMoving(projectId, r.restore.groupId, () => pm.moveProjectGroup.mutateAsync({ id: projectId, groupId: r.restore.groupId, keys: r.restore.keys, quiet: true }));
            } catch (err) {
              usePrefs.getState().set({ sidebarOrder: moved });
              throw err;
            }
          },
        }),
      // The server's groups are back by now (the mutation refetched them); a refused move isn't drawn (syncModel)
      (err: unknown) => {
        setPrefs({ sidebarOrder: home() });
        notifyFailure(err, `Couldn't move ${quote(project.name)}: `);
      },
    );
  };

  /** The groups as the Sidebar and SidebarOrder take them */
  const rail = useMemo(() => groups.map((g) => ({ id: g.id, name: g.name, projects: g.projects.map((p) => ({ id: p.id, name: p.name, icon: (p.icon ?? "kanban") as IconName, color: projectIconColorVar(p.color), iconColor: projectIconColor(p.color), role: p.role })) })), [groups]);

  /** Every project in the order the sidebar shows them (the first is where Back goes without a last project) */
  const projects = useMemo(() => orderBy(rail, saved.top).flatMap((g) => g.projects), [rail, saved.top]);

  return { groups, rail, projects, order: saved.top, onReorder, onProjectMove, canMoveProject };
}
