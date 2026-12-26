// The change feed (docs/adr/0004, 0007). Writes stamp rows with their transaction (`change_xid`, SQL only) and
// feed_commits numbers transactions in commit order; a device keeps the number it last saw (its cursor) and asks
// what changed after it. The feed covers the account's own workspace: its member projects and its Inbox. Projects it
// can only read (public, shared) stay outside, as on the sidebar.
import { and, asc, eq, gt, inArray, lt, or, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

import { db } from "../db";
import { feedCommits, feedDeletions, groups, items, labels, lists, projects } from "../db/schema";
import { RECEIPT_RETENTION_DAYS } from "../sync";
import type { Viewer } from "../auth";
import { withRelations, type ItemWithRelations } from "./items";
import { memberProjectIds } from "./projects";

/** Deletion markers and commit numbers last as long as receipts: a device away longer downloads again. */
export const FEED_RETENTION_DAYS = RECEIPT_RETENTION_DAYS;
/** Transactions per page; a page says when there are more. */
export const FEED_PAGE = 500;

export interface FeedPage {
  /** The number to ask from next time */
  cursor: number;
  /** The device's cursor is older than what the feed still holds (or it had none): download the workspace again */
  reset?: true;
  /** More transactions after this page */
  more: boolean;
  items: ItemWithRelations[];
  lists: Array<typeof lists.$inferSelect>;
  labels: Array<typeof labels.$inferSelect>;
  /** Projects and groups whose own rows changed (names, members, settings): fetch those that matter */
  projects: string[];
  groups: string[];
  deleted: Array<{ kind: string; id: string; projectId: string | null }>;
  /** Projects this account can no longer see: drop everything of theirs */
  lost: string[];
}

const empty = (cursor: number, more = false): FeedPage => ({ cursor, more, items: [], lists: [], labels: [], projects: [], groups: [], deleted: [], lost: [] });
/** One array parameter (a Postgres array literal of numbers), not one parameter per transaction */
const inXids = (column: string, xids: number[]) => sql`${sql.identifier(column)} = any(${`{${xids.join(",")}}`}::bigint[])`;

export async function feedSince(viewer: Viewer, since: number | undefined, limit = FEED_PAGE): Promise<FeedPage> {
  const [bounds] = await db.select({ oldest: sql<number | null>`min(${feedCommits.seq})`, latest: sql<number | null>`max(${feedCommits.seq})` }).from(feedCommits);
  const latest = Number(bounds?.latest ?? 0);
  // No cursor yet, or one from before what the feed still holds: the device starts from a full download.
  // A cursor ahead of the newest number comes from another database (a restored backup): start over too.
  if (since === undefined || since <= 0 || since > latest || bounds?.oldest != null && since < Number(bounds.oldest) - 1) return { ...empty(latest), reset: true };
  // Nothing since the cursor, the usual answer to a poll: no further query.
  if (since === latest) return empty(since);
  const [commits, mine] = await Promise.all([
    db.select({ seq: feedCommits.seq, xid: feedCommits.xid }).from(feedCommits).where(gt(feedCommits.seq, since)).orderBy(asc(feedCommits.seq)).limit(limit),
    memberProjectIds(viewer.userId),
  ]);
  if (!commits.length) return empty(since);
  const xids = commits.map((c) => Number(c.xid));
  const cursor = Number(commits.at(-1)!.seq);
  const more = commits.length === limit;
  const inMine = (column: AnyPgColumn) => (mine.length ? inArray(column, mine) : sql`false`);

  const [itemRows, listRows, labelRows, projectRows, groupRows, deletions] = await Promise.all([
    db.select().from(items).where(and(inXids("change_xid", xids), or(inMine(items.projectId), eq(items.listId, viewer.inboxListId)))),
    db.select().from(lists).where(and(inXids("change_xid", xids), or(inMine(lists.projectId), eq(lists.id, viewer.inboxListId)))),
    db.select().from(labels).where(and(inXids("change_xid", xids), inMine(labels.projectId))),
    db.select({ id: projects.id }).from(projects).where(and(inXids("change_xid", xids), inMine(projects.id))),
    db.select({ id: groups.id }).from(groups).where(and(inXids("change_xid", xids), or(eq(groups.ownerId, viewer.userId), mine.length ? sql`${groups.id} in (select ${projects.groupId} from ${projects} where ${inArray(projects.id, mine)})` : sql`false`))),
    db.select().from(feedDeletions).where(and(inXids("change_xid", xids), or(inMine(feedDeletions.projectId), eq(feedDeletions.userId, viewer.userId), eq(feedDeletions.listId, viewer.inboxListId)))),
  ]);
  const lost = [...new Set(deletions.filter((d) => d.kind === "members" && d.userId === viewer.userId && !mine.includes(d.rowId)).map((d) => d.rowId))];
  return {
    cursor,
    more,
    items: await withRelations(itemRows),
    lists: listRows,
    labels: labelRows,
    projects: projectRows.map((p) => p.id),
    groups: groupRows.map((g) => g.id),
    deleted: deletions.filter((d) => d.kind !== "members").map((d) => ({ kind: d.kind, id: d.rowId, projectId: d.projectId })),
    lost,
  };
}

/** Housekeeping with the receipts: markers and commit numbers older than the retention go. */
export async function pruneFeed() {
  const cutoff = sql`now() - ${FEED_RETENTION_DAYS} * interval '1 day'`;
  try {
    const commits = await db.delete(feedCommits).where(lt(feedCommits.committedAt, cutoff));
    const deletions = await db.delete(feedDeletions).where(lt(feedDeletions.deletedAt, cutoff));
    return (commits.rowCount ?? 0) + (deletions.rowCount ?? 0);
  } catch (error) {
    console.error("Old change feed entries could not be pruned", error);
    return 0;
  }
}
