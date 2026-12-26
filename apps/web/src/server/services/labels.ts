// A label's delete and merge, and their Undo: what a label takes with it is read before it goes, and
// the same shape puts it back, with its id and place, on the Items of its Project it was on.
import { and, eq, inArray, ne } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";

import type { DeletedLabel, RestoreLabelInput } from "../../shared/content";
import type { LabelColor } from "../../shared/enums";
import { db, type Tx } from "../db";
import { itemLabels, items, labels } from "../db/schema";
import { itemsWithLabel, takeItems } from "./lifecycle";

const invalid = () => new HTTPException(400, { message: "Content must belong to the same Project or Inbox" });

/** The label as it is and the Items it is on, taken and read before a delete or merge removes it (null when there is none) */
export async function takeLabel(tx: Tx, id: string): Promise<DeletedLabel | null> {
  await takeItems(tx, itemsWithLabel(id));
  const [row] = await tx.select().from(labels).where(eq(labels.id, id));
  if (!row) return null;
  const on = await tx.select({ itemId: itemLabels.itemId }).from(itemLabels).where(eq(itemLabels.labelId, id));
  return { label: { id: row.id, name: row.name, color: row.color as LabelColor, position: row.position, version: row.version }, itemIds: on.map((r) => r.itemId) };
}

/**
 * Undo of a delete or merge: the label again, its version counting on (left as it is when it is back already), on those
 * of its Items still in the Project; after a merge, the target off the Items that only had it from the merge.
 */
export async function restoreLabel({ projectId, label, itemIds, unlabel }: RestoreLabelInput) {
  await db.transaction(async (tx) => {
    await takeItems(tx, and(eq(items.projectId, projectId), inArray(items.id, [...itemIds, ...(unlabel?.itemIds ?? [])])));
    // A label made since with the same name holds the name: say so, so the person can rename one and retry Undo
    const [clash] = await tx.select({ id: labels.id }).from(labels).where(and(eq(labels.projectId, projectId), eq(labels.name, label.name), ne(labels.id, label.id)));
    if (clash) throw new HTTPException(409, { message: `A label named “${label.name}” exists now. Rename it, then undo again.` });
    await tx.insert(labels).values({ ...label, projectId }).onConflictDoNothing({ target: labels.id });
    const [back] = await tx.select({ projectId: labels.projectId }).from(labels).where(eq(labels.id, label.id));
    if (back?.projectId !== projectId) throw invalid();
    const inProject = async (ids: string[]) => (ids.length ? (await tx.select({ id: items.id }).from(items).where(and(inArray(items.id, ids), eq(items.projectId, projectId)))).map((r) => r.id) : []);
    const on = await inProject(itemIds);
    if (on.length) await tx.insert(itemLabels).values(on.map((itemId) => ({ itemId, labelId: label.id }))).onConflictDoNothing();
    if (unlabel?.itemIds.length) {
      const [target] = await tx.select({ projectId: labels.projectId }).from(labels).where(eq(labels.id, unlabel.labelId));
      if (target?.projectId !== projectId) throw invalid();
      const off = await inProject(unlabel.itemIds);
      if (off.length) await tx.delete(itemLabels).where(and(eq(itemLabels.labelId, unlabel.labelId), inArray(itemLabels.itemId, off)));
    }
  });
}
