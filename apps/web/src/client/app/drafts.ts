// Unsent comment and unsaved description drafts, per item, for this tab: closing the overlay or opening
// another item keeps them, reopening the item brings them back, and only a confirmed save or an
// explicit discard (Cancel, an emptied composer) removes them. Spec: DESIGN.md › Item overlay.
import { useMemo } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { useShallow } from "zustand/react/shallow";

import type { OverlayDrafts as ItemDrafts } from "../design/overlay/ItemOverlay";

const empty = (d: ItemDrafts) => !d.comment?.trim() && d.description == null;

export const useDrafts = create<{ byItem: Record<string, ItemDrafts>; set: (itemId: string, drafts: ItemDrafts) => void }>()(
  persist(
    (set) => ({
      byItem: {},
      set: (itemId, drafts) =>
        set(({ byItem }) => {
          if (!empty(drafts)) return { byItem: { ...byItem, [itemId]: drafts } };
          const { [itemId]: _previous, ...rest } = byItem;
          return { byItem: rest };
        }),
    }),
    { name: "td-drafts", storage: createJSONStorage(() => sessionStorage), partialize: (s) => ({ byItem: s.byItem }) },
  ),
);

/** Rows only need membership. Updating an existing draft preserves key order and the same Set. */
export function useDraftItemIds() {
  const ids = useDrafts(useShallow((s) => Object.keys(s.byItem)));
  return useMemo(() => new Set(ids), [ids]);
}
