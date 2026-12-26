// The Inbox as an item scope for the shared actions: its items, the move/delete/done actions with
// their undo toasts, and filing onto a project (the same move as "Move to project…"). Used by the
// Inbox screen and by the shell for drops on a sidebar project. Spec: DESIGN.md › Notifications.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";

import { api, unwrap, type Item, type Label } from "../data/api";
import { INBOX_SCOPE } from "../data/mutations";
import { keys, listItemsQuery } from "../data/queries";
import { notifyFailure, quote, useFeedback } from "./feedback";
import { inboxContainer, useCurrentUser } from "./session";
import { useProjectActions } from "./useProjectActions";
import { useProjectPicker } from "./useProjectPicker";

export { INBOX_SCOPE } from "../data/mutations";
/** Inbox items carry no labels: labels belong to a project. */
export const NO_LABELS: Label[] = [];

const countUnread = (items: Item[]) => items.filter((it) => it.unread && !it.done).length;
/** Unread Inbox Items, for the sidebar's Inbox row. The Inbox's Items stay loaded for it; the change
 * feed keeps them current like any shown query. */
export function useInboxUnread(enabled: boolean) {
  return useQuery({ ...listItemsQuery(), enabled, select: countUnread }).data ?? 0;
}

export function useInbox(enabled = true) {
  const items = useQuery({ ...listItemsQuery(), enabled });
  const { user } = useCurrentUser();
  const container = useMemo(() => inboxContainer(user), [user]);
  const actions = useProjectActions(null, container, items.data ?? [], NO_LABELS);
  const picker = useProjectPicker("");
  const notify = useFeedback((s) => s.notify);
  /** A drop on a sidebar project: file into its first list, with the usual move toast and Undo. */
  const fileTo = async (itemId: string, projectId: string) => {
    const project = picker.projects.find((p) => p.id === projectId);
    if (!project) return;
    try {
      const [list] = await picker.loadLists(projectId);
      if (!list) notify({ message: `${quote(project.name)} has no Lists yet — add one there first`, icon: "circle-alert" });
      else await actions.transfer([itemId], project, list, false);
    } catch (err) {
      notifyFailure(err);
    }
  };
  const qc = useQueryClient();
  /** "Mark all read": the Inbox button, shift+R there, and the command palette */
  const markAllRead = useMutation({
    mutationFn: () => api.api.inbox["mark-all-read"].$post().then((r) => unwrap<{ marked: number }>(r)),
    // Read at once: the dots fade on the press, not a round trip later; a failure refetches the truth
    onMutate: async () => {
      await qc.cancelQueries({ queryKey: keys.items(INBOX_SCOPE) });
      qc.setQueryData<Item[]>(keys.items(INBOX_SCOPE), (old) => old?.map((it) => (it.unread ? { ...it, unread: false } : it)));
    },
    onError: (err) => notifyFailure(err),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: keys.items(INBOX_SCOPE) });
    },
  });
  return { items, container, actions, picker, fileTo, markAllRead };
}
