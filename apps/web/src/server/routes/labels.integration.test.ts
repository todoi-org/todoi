// A label's delete and merge can be undone: each answers with what it took, and POST /api/labels/restore
// puts the label back with its id on the Items it was on; after a merge, the target comes off the Items that only had
// it from the merge. Only the Project's editors may, and only with that Project's labels and Items; a label made meanwhile
// with the same name holds the name (409), and a label can't be merged into itself.
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { beforeAll, describe, expect, it } from "vitest";

import { call, signUp, type Person } from "../../../tests/integration/accounts";
import type { DeletedLabel } from "../../shared/content";
import { LABEL_COLORS } from "../../shared/enums";
import { db } from "../db";
import { itemLabels, labels } from "../db/schema";

let owner: Person, other: Person, groupId: string;
beforeAll(async () => {
  [owner, other] = await Promise.all([signUp("Label owner"), signUp("Someone else")]);
  groupId = nanoid();
  expect((await call("/api/groups", { cookie: owner.cookie, json: { id: groupId, name: "Labels", keyPrefix: "LB" } })).status).toBe(201);
});

async function project() {
  const res = await call("/api/projects", { cookie: owner.cookie, json: { id: nanoid(), groupId, name: "Label undo", lists: [["To do", "TODO"]] } });
  expect(res.status).toBe(201);
  const body = (await res.json()) as { project: { id: string }; lists: Array<{ id: string }> };
  return { projectId: body.project.id, listId: body.lists[0]!.id };
}
async function label(projectId: string, name: string) {
  const id = nanoid();
  expect((await call("/api/labels", { cookie: owner.cookie, json: { id, projectId, name, color: "teal" } })).status).toBe(201);
  return id;
}
async function item(listId: string, labelIds: string[]) {
  const id = nanoid();
  expect((await call("/api/items", { cookie: owner.cookie, json: { id, title: "Labelled", listId } })).status).toBe(201);
  expect((await call(`/api/items/${id}/labels`, { method: "PUT", cookie: owner.cookie, json: { labelIds } })).status).toBe(200);
  return id;
}
const on = async (labelId: string) => (await db.select({ itemId: itemLabels.itemId }).from(itemLabels).where(eq(itemLabels.labelId, labelId))).map((r) => r.itemId).sort();
const exists = async (id: string) => (await db.select({ id: labels.id }).from(labels).where(eq(labels.id, id))).length > 0;

it("a label takes every label color; an avatar only the bright ones", async () => {
  const { projectId } = await project();
  for (const color of LABEL_COLORS) expect((await call("/api/labels", { cookie: owner.cookie, json: { id: nanoid(), projectId, name: color, color } })).status, color).toBe(201);
  expect((await call("/api/labels", { cookie: owner.cookie, json: { id: nanoid(), projectId, name: "other", color: "beige" } })).status).toBe(400);
  expect((await call("/api/me", { method: "PATCH", cookie: owner.cookie, json: { avatarColor: "purple" } })).status).toBe(400);
});

describe("label Undo", () => {
  it("only removes an unchanged, unused label when undoing creation", async () => {
    const { projectId, listId } = await project();
    const empty = await label(projectId, "empty");
    const used = await label(projectId, "used");
    const edited = await label(projectId, "edited");
    const attached = await item(listId, [used]);
    await db.update(labels).set({ name: "renamed" }).where(eq(labels.id, edited));
    const remove = (id: string) => call(`/api/labels/${id}?unusedAtVersion=1`, { method: "DELETE", cookie: owner.cookie });
    expect((await remove(empty)).status).toBe(200);
    expect((await remove(used)).status).toBe(409);
    expect((await remove(edited)).status).toBe(409);
    expect(await on(used)).toEqual([attached]);
    expect(await exists(edited)).toBe(true);
  });

  it("brings a deleted label back with its id, on its Items", async () => {
    const { projectId, listId } = await project();
    const spring = await label(projectId, "spring");
    const items = [await item(listId, [spring]), await item(listId, [spring])].sort();
    const res = await call(`/api/labels/${spring}`, { method: "DELETE", cookie: owner.cookie });
    expect(res.status).toBe(200);
    const taken = (await res.json()) as DeletedLabel;
    expect(taken).toMatchObject({ label: { id: spring, name: "spring", color: "teal" } });
    expect(taken.itemIds.sort()).toEqual(items);
    expect(await exists(spring)).toBe(false);
    expect((await call("/api/labels/restore", { cookie: owner.cookie, json: { projectId, ...taken } })).status).toBe(204);
    expect(await exists(spring)).toBe(true);
    expect(await on(spring)).toEqual(items);
  });

  it("counts on from its version, so a browser that remembers it sees it and can rename it (delete and merge)", async () => {
    const { projectId } = await project();
    const [spring, into] = [await label(projectId, "spring"), await label(projectId, "season")];
    const rename = (name: string, version: number) => call(`/api/labels/${spring}`, { method: "PATCH", cookie: owner.cookie, json: { name }, headers: { "X-Todoi-Base-Version": String(version) } });
    expect((await rename("summer", 1)).status).toBe(200);
    expect((await rename("autumn", 2)).status).toBe(200);
    const taken = (await (await call(`/api/labels/${spring}`, { method: "DELETE", cookie: owner.cookie })).json()) as DeletedLabel;
    expect((await call("/api/labels/restore", { cookie: owner.cookie, json: { projectId, ...taken } })).status).toBe(204);
    expect((await rename("winter", 3)).status).toBe(200);
    const merged = (await (await call(`/api/labels/${spring}/merge`, { cookie: owner.cookie, json: { intoLabelId: into } })).json()) as { deleted: DeletedLabel; added: string[] };
    expect((await call("/api/labels/restore", { cookie: owner.cookie, json: { projectId, ...merged.deleted, unlabel: { labelId: into, itemIds: merged.added } } })).status).toBe(204);
    expect((await rename("spring", 4)).status).toBe(200);
    // An Undo offered by a page from before versions were handed back still works
    const { version: _version, ...older } = ((await (await call(`/api/labels/${spring}`, { method: "DELETE", cookie: owner.cookie })).json()) as DeletedLabel).label;
    expect((await call("/api/labels/restore", { cookie: owner.cookie, json: { projectId, label: older, itemIds: [] } })).status).toBe(204);
    expect(await exists(spring)).toBe(true);
  });

  it("undoes a merge: the source back on its Items, the target only where it was before", async () => {
    const { projectId, listId } = await project();
    const [from, into] = [await label(projectId, "bug"), await label(projectId, "defect")];
    const both = await item(listId, [from, into]);
    const onlyFrom = await item(listId, [from]);
    const onlyInto = await item(listId, [into]);
    const res = await call(`/api/labels/${from}/merge`, { cookie: owner.cookie, json: { intoLabelId: into } });
    const merged = (await res.json()) as { moved: number; deleted: DeletedLabel; added: string[] };
    expect(merged).toMatchObject({ moved: 2, added: [onlyFrom] });
    expect(await on(into)).toEqual([both, onlyFrom, onlyInto].sort());
    const undo = { projectId, ...merged.deleted, unlabel: { labelId: into, itemIds: merged.added } };
    expect((await call("/api/labels/restore", { cookie: owner.cookie, json: undo })).status).toBe(204);
    expect(await on(from)).toEqual([both, onlyFrom].sort());
    expect(await on(into)).toEqual([both, onlyInto].sort());
  });

  it("is refused to someone outside the Project, and for another Project's Items", async () => {
    const { projectId, listId } = await project();
    const theirs = await project();
    const tag = await label(projectId, "tag");
    const mine = await item(listId, [tag]);
    const elsewhere = await item(theirs.listId, []);
    const taken = (await (await call(`/api/labels/${tag}`, { method: "DELETE", cookie: owner.cookie })).json()) as DeletedLabel;
    expect((await call("/api/labels/restore", { cookie: other.cookie, json: { projectId, ...taken } })).status).toBe(403);
    expect(await exists(tag)).toBe(false);
    // Items of another Project are left alone; the label comes back on its own
    expect((await call("/api/labels/restore", { cookie: owner.cookie, json: { projectId, ...taken, itemIds: [mine, elsewhere] } })).status).toBe(204);
    expect(await on(tag)).toEqual([mine]);
  });

  it("says so when a label of the same name was made meanwhile, and refuses a merge into itself", async () => {
    const { projectId, listId } = await project();
    const spring = await label(projectId, "spring");
    await item(listId, [spring]);
    const taken = (await (await call(`/api/labels/${spring}`, { method: "DELETE", cookie: owner.cookie })).json()) as DeletedLabel;
    const again = await label(projectId, "spring");
    const res = await call("/api/labels/restore", { cookie: owner.cookie, json: { projectId, ...taken } });
    expect(res.status).toBe(409);
    expect(await res.text()).toContain("A label named “spring” exists now");
    expect(await exists(spring)).toBe(false);
    // Renamed, the old one comes back
    expect((await call(`/api/labels/${again}`, { method: "PATCH", cookie: owner.cookie, json: { name: "spring 2" } })).status).toBe(200);
    expect((await call("/api/labels/restore", { cookie: owner.cookie, json: { projectId, ...taken } })).status).toBe(204);
    expect(await exists(spring)).toBe(true);
    expect((await call(`/api/labels/${spring}/merge`, { cookie: owner.cookie, json: { intoLabelId: spring } })).status).toBe(400);
    expect(await exists(spring)).toBe(true);
  });
});
