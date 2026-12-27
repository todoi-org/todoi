// Correcting who created an Item (shared/creator.ts). What is said lives in items.creator and in the Item's `author`
// and `author-agent` fields, which a project file carries; the two always change together. items.created_by and the Log stay as recorded.
import { and, asc, eq, inArray, like } from "drizzle-orm";

import { keepAgentFacts, readCredit, writeCredit, type CreatorWho, type ItemCreator } from "../../shared/creator";
import { creditOf, storedCredit, whoOf, withCredit } from "../../shared/projectDoc/credit";
import { db, type Tx } from "../db";
import { activity, members, users, type Item } from "../db/schema";
import { ApiFailure } from "../errors";

const nameKey = (s: string) => s.trim().replace(/^@/, "").toLowerCase();

/** The columns that make `who` the Item's creator; null goes back to what todoi recorded. `syncExtra` is the Item's own, with any change this edit already makes to it. */
export async function creatorChange(tx: Tx, item: Item, who: CreatorWho | null, actorId: string, syncExtra: Item["syncExtra"]): Promise<Pick<Item, "creator" | "syncExtra">> {
  if (!item.projectId) throw new ApiFailure(400, "An Item in the Inbox has no creator to change", { creator: "An Item in the Inbox has no creator to change" });
  const now = creditOf(storedCredit(syncExtra?.fields ?? {}, item.creator?.ai));
  const withFields = (fields: Record<string, string>): Item["syncExtra"] => {
    const { fields: _fields, ...rest } = syncExtra ?? {};
    const next = { ...rest, ...(Object.keys(fields).length ? { fields } : {}) };
    return Object.keys(next).length ? next : null;
  };
  if (!who) return { creator: null, syncExtra: withFields(now.rest) };

  const people = await tx.select({ id: users.id, name: users.name, nickname: users.nickname }).from(members).innerJoin(users, eq(users.id, members.userId)).where(eq(members.projectId, item.projectId));
  let person: string | null = who.name ?? null;
  if (who.userId) {
    // Someone who left the Project stays pickable on the Items they made.
    const known = people.find((p) => p.id === who.userId) ?? (who.userId === item.createdBy || who.userId === item.creator?.userId ? (await tx.select({ id: users.id, name: users.name, nickname: users.nickname }).from(users).where(eq(users.id, who.userId)))[0] : undefined);
    if (!known) throw new ApiFailure(400, "Pick someone in this Project", { creator: "Pick someone in this Project" });
    person = known.nickname || known.name;
  }
  // What was said about the agent's AI and who answers for it stays while the correction still names that agent, on its own or beside a person: changing Robin to Sam keeps Scout, Claude and Martin.
  const memberOf = (name: string) => people.find((p) => nameKey(p.name) === nameKey(name) || (p.nickname && nameKey(p.nickname) === nameKey(name)))?.id;
  const read = whoOf(now.credit, memberOf);
  let next = who, was: ItemCreator | null = item.creator;
  if (read && !was?.edit) {
    // An Item read before todoi knew `author-agent` shows the AI as the agent: leaving that alone keeps the real one.
    if (read.agent !== undefined && who.agent !== undefined && who.agent.toLowerCase() === was?.agent?.toLowerCase()) next = { ...who, agent: read.agent };
    was = { ...read, ...(was?.for ? { for: was.for } : {}) };
  }
  const said = keepAgentFacts(next, was);
  const answers = said.for ? readCredit(now.credit, memberOf).answers : "";
  // An agent the file names apart from any AI (`author-agent`) stays apart.
  const apart = !!now.credit.agent && said.agent?.toLowerCase() === readCredit(now.credit, memberOf).who?.agent?.toLowerCase();
  const { fields } = withCredit({ ...writeCredit(said, person, answers, apart), ai: said.ai ?? null }, now.rest);
  return { creator: { ...said, edit: { by: actorId, at: new Date().toISOString() } }, syncExtra: withFields(fields) };
}

/** What todoi recorded when the Item was added to its Project (its "added …" Log entry), and the accounts its creator may name. */
export async function creationOf(item: Item) {
  const [added] = item.projectId
    ? await db.select().from(activity).where(and(eq(activity.itemId, item.id), eq(activity.projectId, item.projectId), eq(activity.type, "item"), like(activity.text, "added “%"))).orderBy(asc(activity.createdAt)).limit(1)
    : [];
  // The person at the end of a chain of agents is named too (creator.for).
  const answering = (item.creator?.for ?? []).map((r) => ("userId" in r ? r.userId : null));
  const ids = [...new Set([item.createdBy, added?.actorId, item.creator?.userId, item.creator?.edit?.by, ...answering].filter((id): id is string => !!id))];
  const people = item.projectId && ids.length ? await db.select({ id: users.id, name: users.name, nickname: users.nickname, avatarColor: users.avatarColor, image: users.image }).from(users).where(inArray(users.id, ids)) : [];
  return { added: added ? { id: added.id, actorId: added.actorId, via: added.via, text: added.text, createdAt: added.createdAt } : null, people };
}
