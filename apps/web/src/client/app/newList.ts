// "Add list" (the Board's and List view's button, the command palette, the shortcut): a list named "List N" whose
// header opens in rename mode, so the person names it straight away. The id of that list waits here
// until its header has mounted; ProjectScreen hands it to the one column or section and then clears it.
import { useEffect } from "react";
import { create } from "zustand";

import { newId } from "../data/mutations";

interface NewListState {
  /** The list Add list just made, until its header has opened its name field */
  renameId: string | null;
  clear: () => void;
}

export const useNewList = create<NewListState>()((set) => ({
  renameId: null,
  clear: () => set({ renameId: null }),
}));

/** Makes "List N" (N = the project's list count + 1) through `make`, and asks its header to open the name field. */
export function addNewList(make: (vars: { id: string; name: string }) => void, listCount: number) {
  const id = newId();
  useNewList.setState({ renameId: id });
  make({ id, name: `List ${listCount + 1}` });
}

/** The list among `lists` whose header should mount with its name field open: the one Add list just made, once it is
 * there. Cleared after that render; the header keeps its field open on its own state. */
export function useListToRename(lists: ReadonlyArray<{ id: string }>): string | null {
  const id = useNewList((s) => s.renameId);
  const shown = id !== null && lists.some((l) => l.id === id);
  useEffect(() => {
    if (shown) useNewList.getState().clear();
  }, [shown]);
  return shown ? id : null;
}
