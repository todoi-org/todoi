// Project documents in one comparable form: ids on every List and Item, labels and assignees in one order.
import { newEmbridgeId } from "../embridge";
import { canonicalCredit } from "./credit";
import { canonicalAttachment, docSubitem, type DocSubitem, type ProjectDoc } from "./model";

/** Every item and list gets an id (the file's own, or a fresh one); repeats become fresh ids too. */
export function withIds(doc: ProjectDoc, newId: () => string = newEmbridgeId): ProjectDoc {
  /** A fresh id not in `seen`; a source that keeps repeating itself gets a counter suffix instead of a loop. */
  const fresh = (seen: Set<string>) => {
    let id = newId();
    for (let n = 2; seen.has(id); n++) id = n > 5 ? `${newId()}-${n}` : newId();
    seen.add(id);
    return id;
  };
  const keep = (seen: Set<string>, id: string | null) => (id && !seen.has(id) ? (seen.add(id), id) : fresh(seen));
  const itemIds = new Set<string>(), listIds = new Set<string>();
  return {
    ...doc,
    lists: doc.lists.map((l) => ({ ...l, id: keep(listIds, l.id), items: l.items.map((it) => ({ ...it, id: keep(itemIds, it.id), subitems: it.subitems.map((s) => ({ ...s, id: keep(itemIds, s.id) })) })) })),
  };
}

const byText = (a: string, b: string) => a.localeCompare(b, "en", { sensitivity: "base" }) || (a < b ? -1 : a > b ? 1 : 0);
const sortSets = <T extends DocSubitem>(it: T): T => canonicalCredit({ ...docSubitem(it.title), ...it, labels: [...it.labels].sort(byText), assignees: [...it.assignees].sort(byText), attachments: it.attachments.map(canonicalAttachment) });
/** Labels and assignees are sets: one order everywhere, so a reordered tags line is no change. Attachments and credits take their one form. */
export const canonicalDoc = (d: ProjectDoc): ProjectDoc => ({ ...d, lists: d.lists.map((l) => ({ ...l, items: l.items.map((it) => ({ ...sortSets(it), subitems: it.subitems.map(sortSets) })) })) });

/** JSON with object keys sorted, so documents built by different codecs compare by content. */
const stable = (v: unknown): string =>
  JSON.stringify(v, (_k, x: unknown) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x));
/** Whether two values hold the same content, whatever their objects' key order. */
export const same = (a: unknown, b: unknown) => stable(a) === stable(b);
