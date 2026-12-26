import { describe, expect, it } from "vitest";

import type { ActivityEntry, Item } from "../data/api";
import { agentsToOffer, itemCreation } from "./itemCreation";

const robin = { id: "u1", name: "Robin", nickname: "robin", image: null, avatarColor: "blue" };
const gone = { id: "u9", name: "Left Already", nickname: null, image: null, avatarColor: null };
const item = (over: Partial<Item> = {}) => ({ id: "i1", createdBy: "u1", createdAt: "2026-12-17T10:00:00.000Z", creator: null, ...over }) as Item;
const entry = (over: object = {}) => ({ id: "a1", actorId: "u1", via: null, text: "added “Post” to Doing", createdAt: "2026-12-17T10:00:00.000Z", ...over });
const say = (c: ReturnType<typeof itemCreation>) => [c!.author, c!.source, c!.text];

describe("the Item's added row", () => {
  it("says what the Log recorded", () => {
    const c = itemCreation(item(), { added: entry({ via: { channel: "API" } }), people: [robin] }, [], [robin]);
    expect(say(c)).toEqual(["Robin", { agent: undefined, agentOnly: false, channel: "API", unknown: false }, "added “Post” to Doing"]);
    expect(c).toMatchObject({ entryId: "a1", value: { person: "u1", agent: null }, others: [] });
    expect(c!.edited).toBeUndefined();
  });

  it("waits for the details unless the feed holds the entry", () => {
    expect(itemCreation(item(), undefined, [], [robin])).toBeNull();
    const feed = [{ ...entry(), itemId: "i1", type: "item", projectId: "p", itemKey: "1", actor: gone }] as unknown as ActivityEntry[];
    expect(itemCreation(item(), undefined, feed, [])?.entryId).toBe("a1");
  });

  it("falls back to the account, then to nobody, when the Log has no line", () => {
    expect(say(itemCreation(item({ createdBy: "u9" }), { added: null, people: [gone] }, [], [robin]))).toEqual(["Left Already", expect.objectContaining({ agentOnly: false }), "added this Item"]);
    expect(say(itemCreation(item({ createdBy: null }), { added: null, people: [] }, [], [robin]))).toEqual(["Someone", { unknown: true }, "added this Item"]);
  });

  it("shows a correction over the record, and says so", () => {
    const c = itemCreation(item({ creator: { agent: "Claude", edit: { by: "u1", at: "2026-12-22T12:00:00.000Z" } } }), { added: entry({ via: { channel: "API" } }), people: [robin] }, [], [robin])!;
    expect(c.author).toBe("Claude");
    // The API is how Robin's account did it, so it doesn't stay beside someone else.
    expect(c.source).toMatchObject({ agentOnly: true, channel: undefined });
    expect(c.edited).toBe("Robin changed this on Dec 22, 2026. Todoi recorded Robin.");
    expect(c.toSave({ person: "u1", agent: null })).toBeNull();
    expect(c.toSave({ person: "u1", agent: "Claude" })).toEqual({ userId: "u1", agent: "Claude" });
  });

  it("keeps a creator who isn't a member pickable by name", () => {
    const c = itemCreation(item({ createdBy: null, creator: { name: "Martin", edit: { by: "u1", at: "2026-12-22T12:00:00.000Z" } } }), { added: null, people: [] }, [], [robin])!;
    expect(c.author).toBe("Martin");
    expect(c.others).toMatchObject([{ id: c.value.person, name: "Martin" }]);
    expect(c.toSave({ person: c.value.person, agent: "Claude" })).toEqual({ name: "Martin", agent: "Claude" });
  });
});

it("offers the Project's agents before the common ones, each once", () => {
  const items = [{ creator: { agent: "claude" } }, { creator: { agent: "Hermes" } }, { creator: null }] as Item[];
  expect(agentsToOffer(items)).toEqual(["claude", "Hermes", "Claude", "Codex", "Cursor", "Copilot"]);
});
