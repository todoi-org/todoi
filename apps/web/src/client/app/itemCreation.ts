// The Item window's "added" row: who created the Item, when, and what a correction offers. What people say (items.creator) shows over what todoi recorded: the "added …" Log entry, else the account on the Item.
import { activityCredit } from "../../shared/activityCredit";
import { toISO } from "../../shared/dates";
import { keepAgentFacts, namesSomeone, sameWho, type CreatorWho } from "../../shared/creator";
import type { CreatorValue } from "../design/overlay/CreatorPicker";
import type { ActivityEntry, Item, ItemDetails } from "../data/api";
import type { ActivitySource } from "../design/core/ActivityActor";
import { formatDate } from "../design/core/dates";
import type { Person } from "./items";

type Creation = ItemDetails["creation"];
type Added = NonNullable<Creation["added"]>;
export type CreationPerson = Pick<Person, "id" | "name" | "nickname" | "image" | "avatarColor">;

/** People offered by default, after the agents the Project has seen. */
const COMMON_AGENTS = ["Claude", "Codex", "Cursor", "Copilot"];
const MAX_AGENTS = 8;
/** A person without an account here is picked by name. */
const NAMED = "name:";

/** What Todoi recorded: the account that added it. */
function recordOf(item: Pick<Item, "createdBy">, added: Added | null): CreatorWho {
  const userId = added ? added.actorId : item.createdBy;
  return userId ? { userId } : {};
}

export interface ItemCreation {
  /** The Log entry it stands for, if any */
  entryId: string | null;
  author: string;
  source: ReturnType<typeof creditOf>["source"];
  person: CreationPerson | undefined;
  at: string;
  text: string;
  edited?: string;
  value: CreatorValue;
  /** Whoever the row can name who isn't a member */
  others: CreationPerson[];
  /** What to save for a pick: null when it is what todoi recorded */
  toSave: (value: CreatorValue) => CreatorWho | null;
}

type PersonOf = (id: string | null | undefined) => CreationPerson | undefined;
/** The agent's AI, and who answers for it by name: the Item's row says both. */
function agentFacts(who: CreatorWho, personOf: PersonOf): Pick<ActivitySource, "model" | "answersTo"> {
  if (who.agent === undefined) return {};
  const answersTo = (who.for ?? []).map((r) => ("agent" in r ? { name: r.agent, agent: true, ...(r.model ? { model: r.model } : {}) } : { name: "userId" in r ? (personOf(r.userId)?.name ?? "Someone") : r.name }));
  return { ...(who.model ? { model: who.model } : {}), ...(answersTo.length ? { answersTo } : {}) };
}
function creditOf(who: CreatorWho, personOf: PersonOf, channel?: "API") {
  if (!who.userId && !who.name && who.agent === undefined) return { actor: "Someone", source: { unknown: true } };
  const { actor, ...source } = activityCredit(who.userId ? (personOf(who.userId)?.name ?? "Someone") : who.name, { agent: who.agent, channel });
  return { actor, source: { ...source, ...agentFacts(who, personOf), unknown: false } };
}

/**
 * `creation` is the Item's details (`undefined` while they load, when the Project's loaded activity may already hold
 * the entry); null when there is nothing to say yet.
 */
export function itemCreation(item: Pick<Item, "id" | "createdBy" | "createdAt" | "creator">, creation: Creation | undefined, feed: readonly ActivityEntry[], members: readonly CreationPerson[]): ItemCreation | null {
  const fromFeed = feed.findLast((a) => a.itemId === item.id && a.type === "item" && a.text.startsWith("added “"));
  const added: Added | null = creation?.added ?? (fromFeed ? { ...fromFeed } : null);
  if (!creation && !added) return null;
  const actors = [...(creation?.people ?? []), ...(fromFeed?.actor ? [fromFeed.actor] : [])];
  const personOf: PersonOf = (id) => (id ? (members.find((m) => m.id === id) ?? actors.find((p) => p.id === id)) : undefined);
  const record = recordOf(item, added);
  const said = item.creator;
  const who: CreatorWho = namesSomeone(said) ? said : record;
  const person = personOf(who.userId);
  // The channel is how the recorded account did it: it stays only beside that account.
  const channel = added?.via?.channel;
  const credit = creditOf(who, personOf, who.userId && who.userId === added?.actorId ? channel : undefined);
  const recorded = creditOf(record, personOf);
  const was = recorded.source.unknown ? "Todoi had no record of who added it." : `Todoi recorded ${recorded.actor}.`;
  const by = personOf(said?.edit?.by)?.name;
  const idOf = (w: CreatorWho) => w.userId ?? (w.name ? NAMED + w.name : null);
  const outside = [who, record].flatMap((w): CreationPerson[] => {
    const id = idOf(w);
    if (!id || members.some((m) => m.id === id)) return [];
    return [personOf(id) ?? { id, name: w.name ?? "Someone", nickname: null, image: null, avatarColor: null }];
  });
  return {
    entryId: added?.id ?? null,
    author: credit.actor,
    source: credit.source,
    person,
    at: String(added?.createdAt ?? item.createdAt),
    text: added?.text ?? "added this Item",
    ...(namesSomeone(said) && said.edit ? { edited: `${by ? `${by} changed this` : "Changed"} on ${formatDate(toISO(new Date(said.edit.at)))}. ${was}` } : {}),
    value: { person: idOf(who), agent: who.agent ?? null },
    others: outside.filter((p, i) => outside.findIndex((x) => x.id === p.id) === i),
    toSave: ({ person: id, agent }) => {
      // The picker names the person and the agent; what is known of that agent stays with it (the server keeps it too).
      const next = keepAgentFacts<CreatorWho>({ ...(id?.startsWith(NAMED) ? { name: id.slice(NAMED.length) } : id ? { userId: id } : {}), ...(agent !== null ? { agent } : {}) }, who);
      if (sameWho(next, record)) return null;
      const { model: _model, for: _for, ai: _ai, ...sent } = next;
      return sent;
    },
  };
}

/** The agents to offer: those this Project's Items name, then the common ones. */
export function agentsToOffer(items: ReadonlyArray<Pick<Item, "creator">>): string[] {
  const out = new Map<string, string>();
  for (const name of [...items.map((it) => it.creator?.agent), ...COMMON_AGENTS]) if (name && !out.has(name.toLowerCase())) out.set(name.toLowerCase(), name);
  const all = [...out.values()];
  const seen = all.filter((a) => !COMMON_AGENTS.includes(a));
  return [...seen.slice(0, MAX_AGENTS - COMMON_AGENTS.length), ...COMMON_AGENTS];
}
