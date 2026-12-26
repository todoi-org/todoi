import { Hono } from "hono";
import { nanoid } from "nanoid";
import { describe, expect, it, vi } from "vitest";

import type { Viewer } from "./auth";
import { db } from "./db";
import { groups, items, lists, members, projects, users } from "./db/schema";
import { onError } from "./errors";
import { eventsRoute, nudgeAfterWrite } from "./events";
import { itemsRoute } from "./routes/items";
import { workspaceMutations } from "./sync";
import { DEVICE_COOKIE } from "../shared/device";

vi.mock("./auth", () => ({
  inboxFor: (id: string) => Promise.resolve(viewers.get(id)!.inboxListId),
  viewerOf: (c: { get: (name: string) => unknown }) => c.get("viewer"),
  maybeViewer: (c: { get: (name: string) => unknown }) => c.get("viewer"),
}));
const viewers = new Map<string, Viewer>();
const app = new Hono<{ Variables: { viewer: Viewer | undefined } }>()
  .use("*", async (c, next) => { c.set("viewer", viewers.get(c.req.header("X-Test-Actor")!)); await next(); })
  .use("*", nudgeAfterWrite)
  .use("*", workspaceMutations)
  .route("/api/events", eventsRoute)
  .route("/api/items", itemsRoute)
  .onError(onError);

async function fixture() {
  const [writer, member, outsider] = [nanoid(), nanoid(), nanoid()];
  const group = nanoid(), project = nanoid(), list = nanoid(), item = nanoid();
  await db.insert(users).values([writer, member, outsider].map((id) => ({ id, name: id, email: `${id}@example.test` })));
  const inboxes = [writer, member, outsider].map((userId) => ({ id: nanoid(), kind: "inbox" as const, userId, name: "Inbox" }));
  await db.insert(groups).values({ id: group, name: "Nudges", keyPrefix: "NDG", ownerId: writer });
  await db.insert(projects).values({ id: project, groupId: group, name: "Nudges" });
  await db.insert(lists).values([{ id: list, projectId: project, name: "To do" }, ...inboxes]);
  await db.insert(members).values([{ projectId: project, userId: writer, role: "owner" }, { projectId: project, userId: member, role: "editor" }]);
  await db.insert(items).values({ id: item, projectId: project, listId: list, title: "Original", createdBy: writer });
  [writer, member, outsider].forEach((userId, i) => viewers.set(userId, { userId, inboxListId: inboxes[i]!.id, name: userId, email: `${userId}@example.test`, isAnonymous: false }));
  return { writer, member, outsider, item };
}

/** Open a user's stream and collect the event names it receives. */
async function follow(userId: string, device = nanoid()) {
  const controller = new AbortController();
  const response = await app.request("/api/events", { headers: { "X-Test-Actor": userId, cookie: `${DEVICE_COOKIE}=${device}` }, signal: controller.signal });
  expect(response.headers.get("content-type")).toContain("text/event-stream");
  const reader = response.body!.getReader();
  const events: string[] = [];
  let text = "";
  const reading = (async () => {
    for (;;) {
      const { value, done } = await reader.read().catch(() => ({ value: undefined, done: true }));
      if (done) return;
      text += new TextDecoder().decode(value);
      for (const match of text.matchAll(/^event: (\w+)$/gm)) events.push(match[1]!);
      text = text.slice(text.lastIndexOf("\n\n") + 2);
    }
  })();
  await vi.waitFor(() => expect(events).toContain("ready"));
  return { events, close: async () => { controller.abort(); await reader.cancel().catch(() => undefined); await reading; } };
}

const edit = (actor: string, item: string, title: string, device = nanoid()) => app.request(`/api/items/${item}`, {
  method: "PATCH", headers: { "content-type": "application/json", "X-Test-Actor": actor, "X-Todoi-Operation-Id": nanoid(), cookie: `${DEVICE_COOKIE}=${device}` }, body: JSON.stringify({ title }),
});

describe("push nudges", () => {
  it("nudges the project's members and the writer's other devices, not the browser it came from or anyone else", async () => {
    const f = await fixture();
    const [laptop, phone, member, outsider] = await Promise.all([follow(f.writer, "laptop"), follow(f.writer, "phone"), follow(f.member), follow(f.outsider)]);
    try {
      expect((await edit(f.writer, f.item, "Renamed", "laptop")).status).toBe(200);
      await vi.waitFor(() => {
        expect(member.events).toContain("change");
        expect(phone.events).toContain("change");
      });
      // Give a wrong nudge time to arrive before saying it didn't.
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(outsider.events).not.toContain("change");
      // The laptop's own tabs refresh after their write and tell each other.
      expect(laptop.events).not.toContain("change");
    } finally {
      await Promise.all([laptop.close(), phone.close(), member.close(), outsider.close()]);
    }
  });

  it("does not nudge for a refused write", async () => {
    const f = await fixture();
    const member = await follow(f.member);
    try {
      expect([403, 404]).toContain((await edit(f.outsider, f.item, "Not allowed")).status);
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(member.events).not.toContain("change");
    } finally {
      await member.close();
    }
  });
});
