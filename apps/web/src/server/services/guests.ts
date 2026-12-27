// Guests use the same workspace model as registered users. Linking an account moves ownership,
// retaining every content id; Better Auth then removes the anonymous user and its old sessions.
import { and, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { nanoid } from "nanoid";

import { newListRole } from "../../shared/item-status";
import { PROJECT_TEMPLATES, type ProjectTemplateId } from "../../shared/projects";
import { db, type Tx } from "../db";
import { nextPosition } from "../db/position";
import { activity, attachments, comments, groups, invites, items, lists, members, projects, savedViews, sessions, users } from "../db/schema";
import { ApiFailure } from "../errors";
import { deleteAccount } from "./accountDeletion";
import { lockForRemoval } from "./lifecycle";
import { createProject } from "./projects";

/** What every visitor is given: an empty "Project" with one "To do" list, in a "Projects" group */
const STARTER = { group: "Projects", project: "Project", list: "To do" } as const;
/** The starter's name before 2026-12-11: a guest made before then still has an untouched "New project" */
const LEGACY_STARTER_PROJECT = "New project";

export async function createGuestWorkspace(userId: string) {
  await db.transaction(async (tx) => {
    const groupId = nanoid();
    await tx.insert(groups).values({ id: groupId, ownerId: userId, name: STARTER.group, keyPrefix: "PRO" });
    await createProject({ id: nanoid(), groupId, name: STARTER.project, lists: [[STARTER.list, "TODO"]] }, userId, tx);
  });
}

/**
 * The owner's starter Projects still exactly as they were given: named "Project" (or "New project" before 2026-12-11),
 * their one "To do" list, no items, nobody else in them, no invites, or saved views.
 */
async function untouchedStarters(tx: Tx, ownerId: string, projectId?: string): Promise<string[]> {
  const { rows } = await tx.execute<{ id: string }>(sql`
    select p.id from ${projects} p join ${groups} g on g.id = p.group_id
    where g.owner_id = ${ownerId} and p.name in (${STARTER.project}, ${LEGACY_STARTER_PROJECT}) and p.deleted_at is null and p.archived_at is null
      ${projectId ? sql`and p.id = ${projectId}` : sql``}
      and not exists (select 1 from ${items} i where i.project_id = p.id)
      and not exists (select 1 from ${members} m where m.project_id = p.id and m.user_id <> ${ownerId})
      and not exists (select 1 from ${invites} v where v.project_id = p.id)
      and not exists (select 1 from ${savedViews} s where s.project_id = p.id)
      and (select count(*) from ${lists} l where l.project_id = p.id) = 1
      and exists (select 1 from ${lists} l where l.project_id = p.id and l.name = ${STARTER.list})`);
  return rows.map((r) => r.id);
}

/**
 * The guest's untouched starter goes; then any guest group left with no projects. Logging in to an account that already
 * works in a Project would otherwise add a stray empty starter for every visit (two after
 * one visit and the tour). Anything the guest made or changed is not touched.
 */
async function dropUntouchedStarter(tx: Tx, guestId: string) {
  const ids = await untouchedStarters(tx, guestId);
  if (ids.length) await tx.delete(projects).where(inArray(projects.id, ids));
  await tx.execute(sql`delete from ${groups} g where g.owner_id = ${guestId} and not exists (select 1 from ${projects} p where p.group_id = g.id)`);
}

/**
 * The welcome's first step (DESIGN.md › Welcome): the person's starter, while still untouched, takes the template they
 * picked, its Lists and the view it opens in. False when it has been used or changed since.
 */
export async function shapeStarter(userId: string, projectId: string, templateId: ProjectTemplateId): Promise<boolean> {
  const template = PROJECT_TEMPLATES.find((t) => t.id === templateId)!;
  return db.transaction(async (tx) => {
    // The List before the Project, as a save that adds an Item takes them (lockForRemoval's order)
    const [list] = await tx.select({ id: lists.id }).from(lists).where(eq(lists.projectId, projectId)).for("update");
    if (!list || !(await untouchedStarters(tx, userId, projectId)).length) return false;
    await tx.update(projects).set({ defaultView: "view" in template ? template.view : "list" }).where(eq(projects.id, projectId));
    const [first, firstRole] = template.lists[0]!;
    await tx.update(lists).set({ name: first, ...newListRole(first, firstRole) }).where(eq(lists.id, list.id));
    const rest = template.lists.slice(1);
    if (rest.length) await tx.insert(lists).values(rest.map(([name, role], i) => ({ id: nanoid(), projectId, name, ...newListRole(name, role), position: i + 1 })));
    return true;
  });
}

export async function transferGuestWorkspace(guestId: string, userId: string) {
  await db.transaction(async (tx) => {
    // First the Lists and Items this moves, merges or removes: both Inboxes, the guest's Projects and what the guest
    // made. A save the guest's page is still sending holds one of them and then asks for the Project and the guest,
    // which this takes next (lifecycle.ts › lockForRemoval); the starter is judged untouched only after that save.
    const guestProjects = sql`(select p.id from ${projects} p join ${groups} g on g.id = p.group_id where g.owner_id = ${guestId})`;
    await lockForRemoval(tx, {
      lists: sql`${lists.userId} in (${guestId}, ${userId}) or ${lists.projectId} in ${guestProjects}`,
      items: sql`${items.listId} in (select l.id from ${lists} l where l.user_id = ${guestId}) or ${items.projectId} in ${guestProjects} or ${items.createdBy} = ${guestId}`,
    });
    // Serialize account linking and Inbox creation for these identities.
    const locked = await tx.select({ id: users.id, isAnonymous: users.isAnonymous }).from(users).where(inArray(users.id, [guestId, userId])).orderBy(users.id).for("update");
    if (!locked.find((u) => u.id === guestId)?.isAnonymous || !locked.find((u) => u.id === userId)) return;
    // A log-in must never fail on the account caps (todoi_caps_off in drizzle/): the guest's work comes along even when it takes the
    // account past its limit of Projects or Items, and the account then adds nothing more until it is back under them.
    await tx.execute(sql`set local todoi.account_caps = 'off'`);
    // Logging in to an account that already works in a Project leaves the untouched starter behind; signing up (an
    // account with nothing yet) keeps it, as its first project.
    const [works] = await tx.select({ projectId: members.projectId }).from(members).where(eq(members.userId, userId)).limit(1);
    if (works) await dropUntouchedStarter(tx, guestId);

    const inboxes = await tx.select({ id: lists.id, userId: lists.userId }).from(lists).where(and(eq(lists.kind, "inbox"), inArray(lists.userId, [guestId, userId])));
    const guestInbox = inboxes.find((l) => l.userId === guestId);
    const userInbox = inboxes.find((l) => l.userId === userId);
    if (guestInbox && userInbox) {
      const inboxEnd = await nextPosition(tx, items, eq(items.listId, userInbox.id));
      await tx.update(items).set({ position: sql`${items.position} + ${inboxEnd}` }).where(and(eq(items.listId, guestInbox.id), isNull(items.parentItemId)));
      await tx.update(items).set({ listId: userInbox.id }).where(eq(items.listId, guestInbox.id));
      await tx.delete(lists).where(eq(lists.id, guestInbox.id));
    }
    await tx.update(lists).set({ userId }).where(eq(lists.userId, guestId));
    const groupsEnd = await nextPosition(tx, groups, eq(groups.ownerId, userId));
    await tx.update(groups).set({ ownerId: userId, position: sql`${groups.position} + ${groupsEnd}` }).where(eq(groups.ownerId, guestId));

    // Unique person/content pairs merge without dropping either person's existing references.
    await tx.execute(sql`insert into members (project_id, user_id, role)
      select project_id, ${userId}, role from members where user_id = ${guestId}
      on conflict (project_id, user_id) do update set role = case
        when members.role = 'owner' or excluded.role = 'owner' then 'owner'::member_role
        when members.role = 'editor' or excluded.role = 'editor' then 'editor'::member_role
        else 'viewer'::member_role end`);
    await tx.execute(sql`delete from members where user_id = ${guestId}`);
    for (const table of ["item_assignees", "item_watchers"] as const) {
      await tx.execute(sql`insert into ${sql.identifier(table)} (item_id, user_id)
        select item_id, ${userId} from ${sql.identifier(table)} where user_id = ${guestId} on conflict do nothing`);
      await tx.execute(sql`delete from ${sql.identifier(table)} where user_id = ${guestId}`);
    }
    await tx.execute(sql`insert into comment_reactions (comment_id, user_id, emoji)
      select comment_id, ${userId}, emoji from comment_reactions where user_id = ${guestId} on conflict do nothing`);
    await tx.execute(sql`delete from comment_reactions where user_id = ${guestId}`);
    await tx.update(items).set({ createdBy: userId }).where(eq(items.createdBy, guestId));
    await tx.update(items).set({ creator: sql`jsonb_set(${items.creator}, '{userId}', to_jsonb(${userId}::text))` }).where(sql`${items.creator}->>'userId' = ${guestId}`);
    // Whoever answers for an agent, wherever they stand in its chain (creator.for), which keeps its order.
    await tx
      .update(items)
      .set({ creator: sql`jsonb_set(${items.creator}, '{for}', (select jsonb_agg(case when r->>'userId' = ${guestId} then jsonb_build_object('userId', ${userId}::text) else r end order by n) from jsonb_array_elements(${items.creator}->'for') with ordinality as chain(r, n)))` })
      .where(sql`${items.creator}->'for' @> jsonb_build_array(jsonb_build_object('userId', ${guestId}::text))`);
    await tx.update(items).set({ creator: sql`jsonb_set(${items.creator}, '{edit,by}', to_jsonb(${userId}::text))` }).where(sql`${items.creator}->'edit'->>'by' = ${guestId}`);
    await tx.update(items).set({ notification: sql`jsonb_set(${items.notification}, '{fromUserId}', to_jsonb(${userId}::text))` }).where(sql`${items.notification}->>'fromUserId' = ${guestId}`);
    await tx.update(comments).set({ authorId: userId }).where(eq(comments.authorId, guestId));
    await tx.update(attachments).set({ uploadedBy: userId }).where(eq(attachments.uploadedBy, guestId));
    await tx.update(activity).set({ actorId: userId }).where(eq(activity.actorId, guestId));
    await tx.update(savedViews).set({ ownerId: userId }).where(eq(savedViews.ownerId, guestId));
    await tx.update(invites).set({ invitedBy: userId }).where(eq(invites.invitedBy, guestId));
    await tx.update(invites).set({ acceptedBy: userId }).where(eq(invites.acceptedBy, guestId));
    // The guest's look (Appearance, shared/prefs.ts) comes along, unless the account already has one of its own.
    await tx.execute(sql`update ${users} set prefs = ${users.prefs} || jsonb_build_object('appearance', g.prefs -> 'appearance')
      from ${users} g where ${users.id} = ${userId} and g.id = ${guestId}
        and jsonb_typeof(g.prefs -> 'appearance') = 'object' and coalesce(jsonb_typeof(${users.prefs} -> 'appearance'), 'null') = 'null'`);
  });
}

/** A guest workspace nobody has opened for this long is removed: a day after its session lapsed (seven days unused), since guests have no way back in. */
export const GUEST_IDLE_DAYS = 8;

/**
 * Every visitor makes a guest and a workspace; this removes the ones nobody came back to, with their
 * projects, Inbox and files (services/accountDeletion.ts). A guest whose project other people work in is
 * kept. At most `limit` per run, oldest first; the trash-purge job runs it every six hours.
 */
export async function purgeIdleGuests(days = GUEST_IDLE_DAYS, limit = 5_000): Promise<{ removed: number; kept: number }> {
  const cutoff = new Date(Date.now() - days * 86_400_000);
  const idle = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.isAnonymous, true), lt(users.createdAt, cutoff), sql`not exists (select 1 from ${sessions} where ${sessions.userId} = ${users.id} and ${sessions.updatedAt} >= ${cutoff})`))
    .orderBy(users.createdAt)
    .limit(limit);
  let removed = 0;
  let kept = 0;
  for (const guest of idle) {
    try {
      await deleteAccount(guest.id);
      removed++;
    } catch (e) {
      if (!(e instanceof ApiFailure && e.status === 409)) throw e;
      kept++;
    }
  }
  return { removed, kept };
}
