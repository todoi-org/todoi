// The project activity log is written wherever the API mutates a project (DESIGN.md › Project lifecycle › Log).
import { AsyncLocalStorage } from "node:async_hooks";
import { desc, eq } from "drizzle-orm";
import { nanoid } from "nanoid";

import type { ActivityVia } from "../../shared/activityCredit";
import type { ActivityType } from "../../shared/enums";
import { db, type Tx } from "../db";
import { activity } from "../db/schema";

/** How the request being served came in, when that isn't the app: with an API token. */
export const activityChannel = new AsyncLocalStorage<NonNullable<ActivityVia["channel"]>>();

export interface LogEntry {
  projectId: string | null | undefined;
  actorId: string | null;
  type: ActivityType;
  /** The sentence after the actor: 'moved “Pricing page” from To-do to Doing' */
  text: string;
  itemId?: string | null;
  itemKey?: string | null;
}

/** Append one row; Inbox changes (no project) are not logged. */
export async function logActivity(tx: Tx | typeof db, e: LogEntry) {
  if (!e.projectId) return;
  const channel = e.actorId && activityChannel.getStore();
  await tx.insert(activity).values({ id: nanoid(), projectId: e.projectId, itemId: e.itemId ?? null, actorId: e.actorId, type: e.type, text: e.text, itemKey: e.itemKey ?? null, via: channel ? { channel } : null });
}

/** How long a person's next edit of the same kind folds into their entry before it (renames, descriptions). */
export const EDIT_FOLD_MS = 5 * 60_000;

/**
 * A rename or a description edit. When the Item's newest entry is the same person's same kind of edit (`kind`) from the
 * last EDIT_FOLD_MS, `fold` turns its text into the merged one ("renamed “A” to “C”", not two rows) and the entry
 * moves to now; `fold` returns null when the edits cancel out (renamed back), which drops the entry.
 */
export async function logItemEdit(tx: Tx | typeof db, e: LogEntry & { itemId: string }, kind: (text: string) => boolean, fold: (previous: string) => string | null) {
  if (!e.projectId) return;
  const [last] = await tx.select({ id: activity.id, via: activity.via, text: activity.text, actorId: activity.actorId, createdAt: activity.createdAt }).from(activity).where(eq(activity.itemId, e.itemId)).orderBy(desc(activity.createdAt)).limit(1);
  if (last && last.actorId === e.actorId && last.via?.channel === activityChannel.getStore() && kind(last.text) && Date.now() - last.createdAt.getTime() < EDIT_FOLD_MS) {
    const text = fold(last.text);
    if (text == null) await tx.delete(activity).where(eq(activity.id, last.id));
    else await tx.update(activity).set({ text, createdAt: new Date() }).where(eq(activity.id, last.id));
    return;
  }
  await logActivity(tx, e);
}

/** An entry as a reader who isn't a member sees it: an invite says "invited someone", not the address it went to. */
export const withoutAddresses = (text: string) => text.replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "someone");

/** “Pricing page: do we show…” — titles in sentences are quoted and clipped. */
export const quote = (title: string, max = 40) => "“" + (title.length > max ? title.slice(0, max - 1).trimEnd() + "…" : title) + "”";
