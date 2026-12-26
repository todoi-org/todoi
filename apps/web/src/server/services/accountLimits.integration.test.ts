// The account caps (shared/accountLimits.ts, the database's functions): the database's numbers match the code's,
// and each way in that adds Projects or Items is refused past the limit with the API's one shape, leaving nothing behind.
// Accounts are filled by SQL to just under a limit, then the API takes them over it.
import { eq, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { beforeAll, describe, expect, it } from "vitest";

import { call, signUp, type Person } from "../../../tests/integration/accounts";
import { queued } from "../../../tests/integration/overlap";
import { ACCOUNT_LIMIT, ACCOUNT_LIMITS } from "../../shared/accountLimits";
import { db } from "../db";
import { comments, invites, items, members, operationReceipts, projects, users } from "../db/schema";
import { pruneOperationReceipts, RECEIPT_BYTES_PER_PERSON } from "../sync";
import { accountUsage, compactTextUsage } from "./accountLimits";

interface Place { projectId: string; listId: string }

async function newProject(person: Person, name = "Capped"): Promise<Place> {
  const groupId = nanoid();
  expect((await call("/api/groups", { cookie: person.cookie, json: { id: groupId, name: `${name} group`, keyPrefix: "CP" } })).status).toBe(201);
  const res = await call("/api/projects", { cookie: person.cookie, json: { id: nanoid(), groupId, name, lists: [["To-do", null]] } });
  expect(res.status).toBe(201);
  const body = (await res.json()) as { project: { id: string }; lists: Array<{ id: string }> };
  return { projectId: body.project.id, listId: body.lists[0]!.id };
}
/** Add `n` Items to a place straight in the database (one statement, as an import would). */
const fill = (place: Place, n: number) =>
  db.execute(sql`insert into items (id, project_id, list_id, title) select substr(md5(random()::text), 1, 21), ${place.projectId}, ${place.listId}, 'Filler' from generate_series(1, ${n})`);
/** Fill the person's Items to exactly `upTo` in a place of theirs. */
async function fillTo(person: Person, place: Place, upTo: number) {
  const used = (await accountUsage(person.id))!.items.used;
  if (upTo > used) await fill(place, upTo - used);
  expect((await accountUsage(person.id))!.items.used).toBe(upTo);
}
/** Make the person a member of `n` more Projects straight in the database (owned by `owner`). */
async function joinProjects(person: Person, owner: Person, n: number) {
  const groupId = nanoid();
  await db.execute(sql`insert into groups (id, name, key_prefix, owner_id) values (${groupId}, 'Bulk', 'BK', ${owner.id})`);
  await db.execute(sql`insert into projects (id, group_id, name) select ${groupId} || '-' || g, ${groupId}, 'Bulk ' || g from generate_series(1, ${n}) g`);
  await db.execute(sql`insert into members (project_id, user_id, role) select ${groupId} || '-' || g, ${person.id}, 'viewer' from generate_series(1, ${n}) g`);
}
async function projectsTo(person: Person, owner: Person, upTo: number) {
  const used = (await accountUsage(person.id))!.projects.used;
  if (upTo > used) await joinProjects(person, owner, upTo - used);
  expect((await accountUsage(person.id))!.projects.used).toBe(upTo);
}
const addItem = (person: Person, listId: string, id = nanoid()) => call("/api/items", { cookie: person.cookie, json: { id, title: "One more", listId } });
async function refusal(res: Response) {
  expect(res.status).toBe(403);
  return (await res.json()) as { error: string; code: string; fields: Record<string, string> };
}
const LIMIT = ACCOUNT_LIMITS.account;

describe("the database's numbers", () => {
  it("are the code's numbers", async () => {
    for (const tier of ["guest", "account"] as const)
      for (const kind of ["projects", "items", "text"] as const) {
        const { rows } = await db.execute<{ n: number }>(sql`select todoi_account_limit(${tier}, ${kind}) as n`);
        expect(rows[0]!.n, `${tier} ${kind}`).toBe(ACCOUNT_LIMITS[tier][kind]);
      }
  });
});

describe("the Items cap", () => {
  let owner: Person, editor: Person, place: Place;
  beforeAll(async () => {
    [owner, editor] = await Promise.all([signUp("Item owner"), signUp("Item editor")]);
    place = await newProject(owner);
    await db.insert(members).values({ projectId: place.projectId, userId: editor.id, role: "editor" });
  });

  it("takes the last Item and refuses the next, keeping nothing of it", async () => {
    await fillTo(owner, place, LIMIT.items - 1);
    expect((await addItem(owner, place.listId)).status).toBe(201);
    const id = nanoid();
    const body = await refusal(await addItem(owner, place.listId, id));
    expect(body).toMatchObject({ code: "forbidden", error: "You have 100,000 items, the most an account can have. Delete some to add more.", fields: { accountLimit: ACCOUNT_LIMIT, kind: "items", limit: "100000", tier: "account" } });
    expect(await db.select().from(items).where(eq(items.id, id))).toEqual([]);
    expect((await accountUsage(owner.id))!.items.used).toBe(LIMIT.items);
  });

  it("says it is the owner's limit to someone adding to their Project", async () => {
    const body = await refusal(await addItem(editor, place.listId));
    expect(body.error).toBe("This Project's owner has 100,000 items, the most an account can have.");
  });

  it("counts a Subitem, and an Item back from the Trash", async () => {
    const [parent] = await db.select({ id: items.id }).from(items).where(eq(items.listId, place.listId)).limit(1);
    expect((await call("/api/items", { cookie: owner.cookie, json: { id: nanoid(), title: "Sub", listId: place.listId, parentItemId: parent!.id } })).status).toBe(403);
    // To the Trash: room for one, taken by a new Item; then the trashed one can't come back.
    expect((await call(`/api/items/${parent!.id}`, { method: "DELETE", cookie: owner.cookie })).status).toBe(204);
    expect((await addItem(owner, place.listId)).status).toBe(201);
    const body = await refusal(await call(`/api/items/${parent!.id}`, { method: "PATCH", cookie: owner.cookie, json: { deleted: false } }));
    expect(body.fields.kind).toBe("items");
    expect((await db.select({ deletedAt: items.deletedAt }).from(items).where(eq(items.id, parent!.id)))[0]!.deletedAt).not.toBeNull();
  });

  it("lets an account at its limit move, edit and delete", async () => {
    const other = await newProject(owner, "Second");
    const [one] = await db.select({ id: items.id }).from(items).where(eq(items.listId, place.listId)).limit(1);
    expect((await call(`/api/items/${one!.id}/move`, { cookie: owner.cookie, json: { listId: other.listId } })).status).toBe(200);
    expect((await call(`/api/items/${one!.id}`, { method: "PATCH", cookie: owner.cookie, json: { title: "Renamed" } })).status).toBe(200);
    expect((await call(`/api/items/${one!.id}`, { method: "DELETE", cookie: owner.cookie })).status).toBe(204);
  });

  it("refuses moving an Item into a full owner's Project, and a duplicate", async () => {
    await fillTo(owner, place, LIMIT.items);
    const mine = await newProject(editor, "Editor's own");
    const made = await addItem(editor, mine.listId);
    const { id } = (await made.json()) as { id: string };
    expect((await refusal(await call(`/api/items/${id}/move`, { cookie: editor.cookie, json: { listId: place.listId } }))).error).toBe("This Project's owner has 100,000 items, the most an account can have.");
    expect((await db.select({ projectId: items.projectId }).from(items).where(eq(items.id, id)))[0]!.projectId).toBe(mine.projectId);
    const [one] = await db.select({ id: items.id }).from(items).where(eq(items.listId, place.listId)).limit(1);
    expect((await call(`/api/items/${one!.id}/duplicate`, { cookie: owner.cookie, json: { id: nanoid(), listId: place.listId } })).status).toBe(403);
  });

  it("holds less in a guest workspace", async () => {
    await db.update(users).set({ isAnonymous: true }).where(eq(users.id, owner.id));
    const body = await refusal(await addItem(editor, place.listId));
    expect(body.fields).toMatchObject({ kind: "items", limit: String(ACCOUNT_LIMITS.guest.items), tier: "guest" });
    await db.update(users).set({ isAnonymous: false }).where(eq(users.id, owner.id));
  });

  it("counts the Inbox, but not notifications", async () => {
    const person = await signUp("Inbox filler");
    const [inbox] = (await db.execute<{ id: string }>(sql`select id from lists where user_id = ${person.id} and kind = 'inbox'`)).rows;
    const home = await newProject(person, "Home");
    await fillTo(person, home, LIMIT.items);
    expect((await refusal(await call("/api/items", { cookie: person.cookie, json: { id: nanoid(), title: "Inbox" } }))).fields.kind).toBe("items");
    if (inbox) {
      await db.insert(items).values({ id: nanoid(), listId: inbox.id, title: "Notified", notification: { kind: "assigned" } });
      expect((await accountUsage(person.id))!.items.used).toBe(LIMIT.items);
    }
  });

  it("checks a whole import once, when it commits", async () => {
    const person = await signUp("Importer");
    const home = await newProject(person, "Import home");
    await fillTo(person, home, LIMIT.items - 3);
    // Five in one transaction, two of them removed again before it ends: three stay, which fit.
    await db.transaction(async (tx) => {
      await tx.execute(sql`insert into items (id, project_id, list_id, title) select 'tx-' || ${person.id} || '-' || g, ${home.projectId}, ${home.listId}, 'Batch' from generate_series(1, 5) g`);
      await tx.execute(sql`delete from items where id in (${"tx-" + person.id + "-1"}, ${"tx-" + person.id + "-2"})`);
    });
    expect((await accountUsage(person.id))!.items.used).toBe(LIMIT.items);
    await expect(db.transaction((tx) => tx.execute(sql`insert into items (id, project_id, list_id, title) values (${nanoid()}, ${home.projectId}, ${home.listId}, 'Over')`))).rejects.toMatchObject({ cause: { code: "TDLIM" } });
  });
});

describe("two commits at the same moment, one Item under the cap", () => {
  let ann: Person, ben: Person, anns: Place, bens: Place;
  /** The change feed's lock, which every commit asks for: held until both have (the baseline's todoi_check_account_cap) */
  const bothCommit = <A, B>(first: () => Promise<A>, second: () => Promise<B>) => queued((tx) => tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('todoi.feed', 0))`), first, second);
  beforeAll(async () => {
    [ann, ben] = await Promise.all([signUp("Ann"), signUp("Ben")]);
    [anns, bens] = [await newProject(ann, "Ann's"), await newProject(ben, "Ben's")];
    await fillTo(ann, anns, LIMIT.items - 1);
    await fillTo(ben, bens, LIMIT.items - 1);
  });

  it("only one gets in, when each adds to the same two owners in opposite order", async () => {
    const addTo = (...places: Place[]) => () => db.insert(items).values(places.map((p) => ({ id: nanoid(), projectId: p.projectId, listId: p.listId, title: "For both" }))).then(() => "in", (error: { cause?: { code?: string } }) => error.cause?.code);
    expect((await bothCommit(addTo(anns, bens), addTo(bens, anns))).toSorted()).toEqual(["TDLIM", "in"]);
    for (const person of [ann, ben]) expect((await accountUsage(person.id))!.items.used).toBe(LIMIT.items);
  });

  it("only one gets in, when one account adds to a Project and to its Inbox", async () => {
    await db.delete(items).where(eq(items.title, "For both"));
    const add = (listId?: string) => async () => (await call("/api/items", { cookie: ann.cookie, json: { id: nanoid(), title: "One more", listId } })).status;
    expect((await bothCommit(add(anns.listId), add())).toSorted()).toEqual([201, 403]);
    expect((await accountUsage(ann.id))!.items.used).toBe(LIMIT.items);
  });
});

describe("the Projects cap", () => {
  let person: Person, owner: Person;
  beforeAll(async () => {
    [person, owner] = await Promise.all([signUp("Project collector"), signUp("Project owner")]);
  });

  it("refuses a new Project past the limit", async () => {
    await projectsTo(person, owner, LIMIT.projects - 1);
    await newProject(person, "Thousandth");
    const groupId = nanoid();
    expect((await call("/api/groups", { cookie: person.cookie, json: { id: groupId, name: "More", keyPrefix: "MO" } })).status).toBe(201);
    const id = nanoid();
    const body = await refusal(await call("/api/projects", { cookie: person.cookie, json: { id, groupId, name: "One too many" } }));
    expect(body).toMatchObject({ error: "You're in 1,000 projects, the most an account can have. Leave or delete a Project to add another.", fields: { accountLimit: ACCOUNT_LIMIT, kind: "projects", limit: "1000", tier: "account" } });
    expect(await db.select().from(projects).where(eq(projects.id, id))).toEqual([]);
  });

  it("says so on an invite before it is accepted, and refuses accepting it", async () => {
    const theirs = await newProject(owner, "Invited to");
    const code = nanoid(12);
    await db.insert(invites).values({ id: nanoid(), code, projectId: theirs.projectId, role: "editor", invitedBy: owner.id, expiresAt: new Date(Date.now() + 86_400_000) });
    const page = (await (await call(`/api/invites/${code}`, { cookie: person.cookie })).json()) as { state: string; full: string | null };
    expect(page).toMatchObject({ state: "open", full: "You're in 1,000 projects, the most an account can have. Leave or delete a Project first." });
    expect((await refusal(await call(`/api/invites/${code}/accept`, { method: "POST", cookie: person.cookie }))).fields.kind).toBe("projects");
    expect(await db.select().from(members).where(eq(members.userId, person.id)).then((rows) => rows.some((m) => m.projectId === theirs.projectId))).toBe(false);
    const [invite] = await db.select({ acceptedAt: invites.acceptedAt }).from(invites).where(eq(invites.code, code));
    expect(invite!.acceptedAt).toBeNull();
    // Someone with room sees no warning.
    const page2 = (await (await call(`/api/invites/${code}`, { cookie: owner.cookie })).json()) as { full: string | null };
    expect(page2.full).toBeNull();
  });

  it("refuses restoring a Project from the Trash past the limit", async () => {
    const mine = await db.select({ projectId: members.projectId }).from(members).where(eq(members.userId, person.id)).then((rows) => rows.map((r) => r.projectId));
    const [owned] = await db.select({ projectId: members.projectId }).from(members).where(sql`${members.userId} = ${person.id} and ${members.role} = 'owner'`).limit(1);
    expect((await call(`/api/projects/${owned!.projectId}`, { method: "DELETE", cookie: person.cookie })).status).toBe(204);
    await joinProjects(person, owner, 1);
    expect(mine.length).toBe(LIMIT.projects);
    expect((await refusal(await call(`/api/projects/${owned!.projectId}/restore`, { method: "POST", cookie: person.cookie }))).fields.kind).toBe("projects");
    expect((await db.select({ deletedAt: projects.deletedAt }).from(projects).where(eq(projects.id, owned!.projectId)))[0]!.deletedAt).not.toBeNull();
  });

  it("refuses adding a member who is full, naming them", async () => {
    const theirs = await newProject(owner, "Adding to");
    const body = await refusal(await call(`/api/projects/${theirs.projectId}/members/${person.id}`, { method: "PUT", cookie: owner.cookie, json: { role: "viewer" } }));
    expect(body.error).toBe("Project collector is in 1,000 projects, the most an account can have.");
  });
});

describe("handing a Project over", () => {
  it("refuses a new owner the Items would take past their limit", async () => {
    const [from, to] = await Promise.all([signUp("Old owner"), signUp("Full new owner")]);
    const theirs = await newProject(to, "Full");
    await fillTo(to, theirs, LIMIT.items);
    const handed = await newProject(from, "Handed over");
    await fill(handed, 1);
    await db.insert(members).values({ projectId: handed.projectId, userId: to.id, role: "editor" });
    const body = await refusal(await call(`/api/projects/${handed.projectId}/ownership`, { cookie: from.cookie, json: { userId: to.id } }));
    expect(body.error).toBe("Full new owner can't own this Project: it would take them past 100,000 items, the most an account can have.");
    const roles = await db.select({ userId: members.userId, role: members.role }).from(members).where(eq(members.projectId, handed.projectId));
    expect(roles.find((r) => r.userId === from.id)?.role).toBe("owner");
  });
});

describe("the text cap", () => {
  const textOf = async (id: string) => (await accountUsage(id))!.text.used;
  /** What the rows hold, counted afresh: what the kept count must always say */
  const counted = async (id: string) =>
    Number((await db.execute<{ n: string }>(sql`
      with places as (select project_id as place from members where user_id = ${id} and role = 'owner' union all select id from lists where user_id = ${id} and kind = 'inbox')
      select coalesce(sum(size), 0) as n from (
        select todoi_text_place(project_id, list_id, notification) as place, todoi_text_size(title, description, sync_extra::text) as size from items
        union all select todoi_text_place(i.project_id, i.list_id, i.notification), todoi_text_size(c.body, c.file_origin::text) from comments c join items i on i.id = c.item_id
        union all select id, todoi_text_size(name, description) from projects
        union all select project_id, todoi_text_size(name, definition::text) from saved_views
      ) a where place in (select place from places)`)).rows[0]!.n);
  /** Straight in the database: Items with long descriptions, until `room` bytes are left */
  async function fillText(person: Person, place: Place, room: number) {
    const missing = LIMIT.text - room - (await textOf(person.id));
    const n = Math.floor(missing / 100_000);
    await db.execute(sql`insert into items (id, project_id, list_id, title, description) select substr(md5(random()::text), 1, 21), ${place.projectId}, ${place.listId}, '', repeat('x', 100000) from generate_series(1, ${n})`);
    const rest = LIMIT.text - room - (await textOf(person.id));
    await db.insert(items).values({ id: nanoid(), projectId: place.projectId, listId: place.listId, title: "", description: "x".repeat(rest) });
    expect(await textOf(person.id)).toBe(LIMIT.text - room);
  }
  const patch = (person: Person, id: string, json: unknown) => call(`/api/items/${id}`, { method: "PATCH", cookie: person.cookie, json });

  it("is counted right through every change, and when the lines are folded", async () => {
    const [person, other] = [await signUp("Writer"), await signUp("Taker")];
    const a = await newProject(person), b = await newProject(person, "Second");
    const same = async () => expect(await textOf(person.id)).toBe(await counted(person.id));
    const id = nanoid(), sub = nanoid(), comment = nanoid();
    expect((await addItem(person, a.listId, id)).status).toBe(201);
    expect((await call("/api/items", { cookie: person.cookie, json: { id: sub, title: "Sub", listId: a.listId, parentItemId: id } })).status).toBe(201);
    expect((await patch(person, id, { description: "é".repeat(3000), links: [{ label: "Plan", url: "https://example.com/plan" }] })).status).toBe(200);
    expect((await call(`/api/items/${id}/comments`, { cookie: person.cookie, json: { id: comment, body: "c".repeat(5000) } })).status).toBe(201);
    await same();
    expect(await textOf(person.id)).toBeGreaterThan(11_000);
    // With its Comments and Subitems to another Project, to the Inbox and back
    expect((await call(`/api/items/${id}/move`, { cookie: person.cookie, json: { listId: b.listId } })).status).toBe(200);
    await same();
    await compactTextUsage();
    await same();
    expect((await db.execute(sql`select place from text_usage where place in (${a.projectId}, ${b.projectId}) group by place having count(*) > 1`)).rows).toEqual([]);
    await db.update(comments).set({ body: "short" }).where(eq(comments.id, comment));
    expect((await call(`/api/projects/${b.projectId}`, { method: "PATCH", cookie: person.cookie, json: { description: "d".repeat(4000) } })).status).toBe(200);
    await same();
    // Someone else owns it now: theirs, not this person's
    await db.update(members).set({ userId: other.id }).where(eq(members.projectId, b.projectId));
    await same();
    expect(await textOf(other.id)).toBe(await counted(other.id));
    // For good, Comments and Subitems with it
    await db.delete(items).where(eq(items.id, id));
    expect(await textOf(other.id)).toBe(await counted(other.id));
    await db.delete(projects).where(eq(projects.id, a.projectId));
    await same();
  });

  it("refuses what goes past it, in every kind of text, and says what to do", async () => {
    const person = await signUp("Long writer");
    const place = await newProject(person);
    const id = nanoid();
    expect((await addItem(person, place.listId, id)).status).toBe(201);
    await fillText(person, place, 300);
    const body = await refusal(await patch(person, id, { description: "y".repeat(1000) }));
    expect(body).toMatchObject({ code: "forbidden", error: "Your text takes up 100 MB, the most an account can have. Delete Items and clear them from the Trash to add more.", fields: { accountLimit: ACCOUNT_LIMIT, kind: "text", limit: String(LIMIT.text), tier: "account" } });
    expect((await db.select({ description: items.description }).from(items).where(eq(items.id, id)))[0]!.description).toBeNull();
    expect((await refusal(await call(`/api/items/${id}/comments`, { cookie: person.cookie, json: { id: nanoid(), body: "z".repeat(1000) } }))).fields.kind).toBe("text");
    expect((await refusal(await call(`/api/projects/${place.projectId}`, { method: "PATCH", cookie: person.cookie, json: { description: "d".repeat(1000) } }))).fields.kind).toBe("text");
    // 200 at least each: the first small Comment fits, the second doesn't.
    const small = () => call(`/api/items/${id}/comments`, { cookie: person.cookie, json: { id: nanoid(), body: "k" } });
    expect((await small()).status).toBe(201);
    expect((await refusal(await small())).fields.kind).toBe("text");
    // The Trash keeps its room; clearing it gives it back.
    const [big] = await db.select({ id: items.id }).from(items).where(sql`${items.listId} = ${place.listId} and length(${items.description}) = 100000`).limit(1);
    const full = await textOf(person.id);
    expect((await call(`/api/items/${big!.id}`, { method: "DELETE", cookie: person.cookie })).status).toBe(204);
    expect(await textOf(person.id)).toBe(full);
    expect((await call(`/api/archive/items/${big!.id}`, { method: "DELETE", cookie: person.cookie })).status).toBeLessThan(300);
    expect(await textOf(person.id)).toBe(full - 100_000);
    expect((await patch(person, id, { description: "y".repeat(1000) })).status).toBe(200);
  });

  it("lets an account past it shorten, move and check off, and says whose limit it is", async () => {
    const [owner, editor] = [await signUp("Full owner"), await signUp("Text editor")];
    const place = await newProject(owner), other = await newProject(owner, "Other");
    await db.insert(members).values({ projectId: place.projectId, userId: editor.id, role: "editor" });
    await db.transaction(async (tx) => {
      await tx.execute(sql`set local todoi.account_caps = 'off'`);
      await tx.execute(sql`insert into items (id, project_id, list_id, title, description) select substr(md5(random()::text), 1, 21), ${place.projectId}, ${place.listId}, 'Big', repeat('x', 100000) from generate_series(1, 1050)`);
    });
    const [one] = await db.select({ id: items.id }).from(items).where(eq(items.listId, place.listId)).limit(1);
    expect((await patch(owner, one!.id, { description: "x".repeat(50_000) })).status).toBe(200);
    expect((await patch(owner, one!.id, { done: true })).status).toBe(200);
    expect((await call(`/api/items/${one!.id}/move`, { cookie: owner.cookie, json: { listId: other.listId } })).status).toBe(200);
    expect((await refusal(await addItem(editor, place.listId))).error).toBe("The text of this Project's owner takes up 100 MB, the most an account can have.");
  });

  it("holds when saves race", async () => {
    const person = await signUp("Racer");
    const place = await newProject(person);
    await fillText(person, place, 1000);
    const results = await Promise.all(Array.from({ length: 6 }, () => call("/api/items", { cookie: person.cookie, json: { id: nanoid(), title: "Race", description: "r".repeat(700), listId: place.listId } })));
    expect(results.map((r) => r.status).sort()).toEqual([201, 403, 403, 403, 403, 403]);
    expect(await textOf(person.id)).toBeLessThanOrEqual(LIMIT.text);
  });

  it("isn't got around by saving one long description over and over: a person's saved replies have their own room", async () => {
    const person = await signUp("Repeater");
    const place = await newProject(person);
    const id = nanoid();
    expect((await addItem(person, place.listId, id)).status).toBe(201);
    const row = (n: number) => ({ actorId: person.id, operationId: `earlier-${n}`, fingerprint: "f", status: 200, body: "b".repeat(1_000_000), headers: {}, scopes: [], createdAt: new Date(Date.now() - n * 1000) });
    await db.insert(operationReceipts).values(Array.from({ length: 8 }, (_, i) => row(i + 1)));
    const held = async () => Number((await db.execute<{ n: string }>(sql`select coalesce(sum(octet_length(body)), 0) as n from operation_receipts where actor_id = ${person.id}`)).rows[0]!.n);
    const headers = { "X-Todoi-Operation-Id": nanoid() };
    const save = () => call(`/api/items/${id}`, { method: "PATCH", cookie: person.cookie, json: { description: "w".repeat(90_000) }, headers });
    expect((await save()).status).toBe(200);
    expect(await held()).toBeLessThanOrEqual(RECEIPT_BYTES_PER_PERSON + 100_000);
    // The newest is kept, so a copy sent again is still answered from it.
    expect((await save()).headers.get("X-Todoi-Replayed")).toBe("true");
    await db.insert(operationReceipts).values([row(20), row(21)]);
    await pruneOperationReceipts();
    expect(await held()).toBeLessThanOrEqual(RECEIPT_BYTES_PER_PERSON);
  });
});
