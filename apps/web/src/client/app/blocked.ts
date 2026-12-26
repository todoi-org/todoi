// Which Items are blocked right now, and the hint their glyph carries. The Item window's rule
// (design/overlay/Relations › isBlocked): an Item is blocked while one of the Items it is "blocked by" is open. Read
// here from the view's own rows, so completing, reopening, deleting or restoring the blocker changes the card at once:
// a blocker the rows don't hold (archived, in the Trash) no longer blocks, nor in the window (its details mark it
// `away`). Open blockers outside the Project the server only counts (`blockedElsewhere`), never names. A completed
// Item waits on nothing, so it never shows one.
import { useMemo } from "react";

import type { Item } from "../data/api";
import { count } from "../design/core/text";
import { keyOf } from "./items";

/** The API's blocker fields; a row this device stored before they existed has neither. */
type Blockable = Omit<Item, "blockedBy" | "blockedElsewhere"> & { blockedBy?: readonly string[]; blockedElsewhere?: number };

/** "Blocked by HE-115 · Prepare the helicopter quote" for one open blocker, "Blocked by 2 items" for more; null for none. */
export function blockedHint(open: ReadonlyArray<Pick<Item, "title" | "keyNumber">>, elsewhere: number, prefix: string): string | null {
  const n = open.length + elsewhere;
  const [only] = open;
  if (n === 1 && only) {
    const key = keyOf(only, prefix);
    return `Blocked by ${key ? `${key} · ${only.title}` : `“${only.title}”`}`;
  }
  return n ? `Blocked by ${count(n, "item")}` : null;
}

/** The blocked Items among `items` (a Project's or the Inbox's live rows) with their hints, by id. */
export function blockedItems(items: ReadonlyArray<Item>, prefix: string): Map<string, string> {
  const out = new Map<string, string>();
  const rows: ReadonlyArray<Blockable> = items;
  if (!rows.some((it) => it.blockedBy?.length || it.blockedElsewhere)) return out;
  const byId = new Map(rows.map((it) => [it.id, it]));
  for (const it of rows) {
    if (it.done || !(it.blockedBy?.length || it.blockedElsewhere)) continue;
    const open = (it.blockedBy ?? []).map((id) => byId.get(id)).filter((b): b is Blockable => !!b && !b.done);
    const hint = blockedHint(open, it.blockedElsewhere ?? 0, prefix);
    if (hint) out.set(it.id, hint);
  }
  return out;
}

/**
 * blockedItems for a view. It stays the same Map until a hint changes, so what depends on it (the filters' context,
 * and through it the sort and every memoised card) is not rebuilt by an unrelated edit.
 */
export function useBlockedItems(items: ReadonlyArray<Item> | undefined, prefix: string): ReadonlyMap<string, string> {
  const signature = useMemo(() => JSON.stringify([...blockedItems(items ?? [], prefix)]), [items, prefix]);
  return useMemo(() => new Map(JSON.parse(signature) as Array<[string, string]>), [signature]);
}
