// The API v1 contract can't drift: every listed operation is a real route, the document describes each one
// with the inputs its validators check and what it returns, real replies match those schemas, and it is served
// publicly at /api/v1/openapi.json only.
import Ajv2020 from "ajv/dist/2020";
import { nanoid } from "nanoid";
import { describe, expect, it } from "vitest";

import { call, signUp } from "../../tests/integration/accounts";
import { V1_OPERATIONS } from "./apiV1";
import { app } from "./app";

type Content = Record<string, { schema: Record<string, unknown> & { required?: string[]; properties?: Record<string, unknown> } }>;
type Doc = { paths: Record<string, Record<string, { operationId: string; parameters: Array<{ name: string; in: string }>; requestBody?: { content: Content }; responses: Record<string, { content?: Content }> }>>; components: Record<string, Record<string, unknown>> };

describe("API v1 contract", () => {
  it("lists only operations the app really has", () => {
    for (const o of V1_OPERATIONS) expect(app.routes.some((r) => r.method === o.method && r.path === `/api${o.path}`), `${o.method} ${o.path}`).toBe(true);
  });

  it("is served publicly under /api/v1 only, and describes every operation with its inputs", async () => {
    const res = await call("/api/v1/openapi.json");
    expect(res.status).toBe(200);
    expect((await call("/api/openapi.json")).status).toBe(404);
    const doc = (await res.json()) as Doc & { openapi: string; servers: Array<{ url: string }> };
    expect(doc.openapi).toBe("3.1.0");
    expect(doc.servers[0]!.url).toMatch(/\/api\/v1$/);

    const ops = Object.entries(doc.paths).flatMap(([path, byMethod]) => Object.entries(byMethod).map(([method, op]) => ({ path, method, op })));
    // The operations, and GET / (the index)
    expect(ops).toHaveLength(V1_OPERATIONS.length + 1);
    expect(new Set(ops.map((o) => o.op.operationId)).size).toBe(ops.length);
    for (const { path, op } of ops) {
      for (const name of [...path.matchAll(/\{(\w+)\}/g)].map((m) => m[1])) expect(op.parameters.some((p) => p.in === "path" && p.name === name), `${path} ${name}`).toBe(true);
    }
    // Inputs come from the routes' own schemas.
    const upload = doc.paths["/items/{id}/attachments"]!.post!.requestBody!.content["multipart/form-data"]!.schema;
    expect(upload.required).toEqual(["file", "requestId", "expectedKey"]);
    const addItem = doc.paths["/items"]!.post!.requestBody!.content["application/json"]!.schema;
    // Its id is the server's to make when the request leaves it out (errors.ts › validate).
    expect(addItem.required).toContain("title");
    expect(addItem.required).not.toContain("id");
    expect(addItem.properties).toHaveProperty("id");
    expect(addItem.properties).toHaveProperty("dueDate");
    expect(doc.paths["/search"]!.get!.parameters).toContainEqual(expect.objectContaining({ name: "q", in: "query", required: true }));

    // Each says what a success returns: a schema, a file, or explicitly nothing (204).
    for (const { path, method, op } of ops) {
      const success = Object.entries(op.responses).filter(([code]) => code.startsWith("2"));
      expect(success.length, `${method} ${path}`).toBeGreaterThan(0);
      for (const [code, reply] of success) {
        if (code === "204") expect(reply.content, `${method} ${path}`).toBeUndefined();
        else expect(Object.keys(Object.values(reply.content ?? {})[0]?.schema ?? {}).length, `${method} ${path} ${code}`).toBeGreaterThan(0);
      }
    }

    // Every reference resolves.
    for (const ref of JSON.stringify(doc).match(/"#\/components\/[^"]+"/g) ?? []) {
      const [, , section, name] = ref.slice(1, -1).split("/");
      expect(doc.components[section!]?.[name!], ref).toBeDefined();
    }
  });

  it("describes what the operations really return", async () => {
    const doc = (await (await call("/api/v1/openapi.json")).json()) as Doc;
    // The document's references, rewritten to point into one schema that holds all its components
    const local = <T>(schema: T): T => JSON.parse(JSON.stringify(schema).replaceAll('"#/components/schemas/', '"https://example.com/openapi#/$defs/'));
    const ajv = new Ajv2020({ allErrors: true, allowUnionTypes: true, validateFormats: false });
    ajv.addSchema({ $id: "https://example.com/openapi", $defs: local(doc.components.schemas) });

    const robin = await signUp("Robin");
    const groupId = nanoid(), projectId = nanoid();
    expect((await call("/api/groups", { cookie: robin.cookie, json: { id: groupId, name: "Work", keyPrefix: "WRK" } })).status).toBe(201);
    const made = await call("/api/projects", { cookie: robin.cookie, json: { id: projectId, groupId, name: "Launch", lists: [["To do"]] } });
    const listId = ((await made.json()) as { lists: Array<{ id: string }> }).lists[0]!.id;
    const minted = await call("/api/me/tokens", { cookie: robin.cookie, json: { name: "Contract", access: "write" } });
    const secret = ((await minted.json()) as { secret: string }).secret;

    /** Calls API v1 with the token, expects `status`, and checks the reply against the schema the document gives for it. */
    async function v1(method: string, path: string, status: number, json?: unknown) {
      const res = await call(`/api/v1${path}`, { method, json, headers: { authorization: `Bearer ${secret}` } });
      const body = await res.json();
      expect(res.status, `${method} ${path}: ${JSON.stringify(body)}`).toBe(status);
      const documented = Object.keys(doc.paths).find((p) => new RegExp(`^${p.replace(/\{\w+\}/g, "[^/]+")}$`).test(path.split("?")[0] || "/") && doc.paths[p]![method.toLowerCase()]);
      const schema = documented ? doc.paths[documented]![method.toLowerCase()]!.responses[String(status)]?.content?.["application/json"]?.schema : undefined;
      expect(schema, `${method} ${path} documents ${status}`).toBeTruthy();
      const valid = ajv.compile(local(schema!));
      expect(valid(body), `${method} ${path}: ${ajv.errorsText(valid.errors)}`).toBe(true);
      return body as Record<string, unknown>;
    }

    const item = await v1("POST", "/items", 201, { id: nanoid(), title: "Write the launch post", listId, dueDate: "2026-12-24" });
    expect(item.key).toBe("WRK-1");
    const itemId = item.id as string;
    await v1("POST", "/items", 201, { id: nanoid(), title: "Pick the photos", listId, parentItemId: itemId });
    await v1("POST", "/items", 201, { id: nanoid(), title: "An idea for later" });
    const label = await v1("POST", "/labels", 201, { id: nanoid(), projectId, name: "Writing", color: "blue" });
    await v1("PUT", `/items/${itemId}/labels`, 200, { labelIds: [label.id] });
    await v1("POST", `/items/${itemId}/comments`, 201, { id: nanoid(), body: "Draft is in the doc" });
    await v1("PATCH", `/items/${itemId}`, 200, { priority: "HIGH", links: [{ label: "Spec", url: "https://example.com/spec" }] });

    expect((await v1("GET", "", 200)).token).toMatchObject({ access: "write" });
    await v1("GET", "/me", 200);
    expect(await v1("GET", "/groups", 200)).toHaveLength(1);
    await v1("GET", `/projects/${projectId}`, 200);
    expect(await v1("GET", `/items?listId=${listId}`, 200)).toHaveLength(2);
    await v1("GET", "/items", 200);
    expect(await v1("GET", `/items/${itemId}`, 200)).toMatchObject({ state: "live", labelIds: [label.id], links: [{ label: "Spec", url: "https://example.com/spec" }] });
    expect(await v1("GET", "/items/WRK-1", 200)).toMatchObject({ id: itemId });
    const details = await v1("GET", `/items/${itemId}/details`, 200);
    expect([(details.comments as unknown[]).length, (details.subitems as unknown[]).length]).toEqual([1, 1]);
    await v1("GET", `/labels?projectId=${projectId}`, 200);
    expect(await v1("GET", "/search?q=launch", 200)).toHaveLength(1);
    expect(await v1("GET", "/search/full?q=draft", 200)).toMatchObject({ total: 1 });
    await v1("GET", `/activity?projectId=${projectId}&limit=1`, 200);
    await v1("GET", `/items/${itemId}/attachments`, 200);

    // Projects: add, change, archive and restore one; the Archive lists it with an Item in the Trash.
    const side = await v1("POST", "/projects", 201, { groupId, name: "Side project", lists: [["Ideas"]] });
    const sideId = (side.project as { id: string }).id;
    expect((side.lists as Array<{ name: string }>).map((l) => l.name)).toEqual(["Ideas"]);
    expect(await v1("PATCH", `/projects/${sideId}`, 200, { name: "Side quest", description: "Later" })).toMatchObject({ name: "Side quest" });
    expect((await v1("POST", `/projects/${sideId}/archive`, 200)).archivedAt).not.toBeNull();
    const trashed = await v1("POST", "/items", 201, { title: "A false start", listId });
    expect((await call(`/api/v1/items/${trashed.id}`, { method: "DELETE", headers: { authorization: `Bearer ${secret}` } })).status).toBe(204);
    const archive = await v1("GET", "/archive", 200);
    expect((archive.projects as Array<{ id: string }>).map((p) => p.id)).toEqual([sideId]);
    expect((archive.items as Array<{ id: string; key: string }>).map((i) => [i.id, i.key])).toEqual([[trashed.id, trashed.key]]);
    expect((await v1("POST", `/projects/${sideId}/restore`, 200)).archivedAt).toBeNull();
  });
});
