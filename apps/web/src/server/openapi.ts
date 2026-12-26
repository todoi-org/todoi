// The OpenAPI 3.1 contract of todoi's API v1, served at /api/v1/openapi.json. Built from the
// routes themselves: the operations are apiV1.ts's table, and each one's path, query and body come from the
// Zod schemas its `validate` middleware checks (errors.ts records them), so the document can't drift from
// what the server accepts. What a success returns is spelled out below (REPLIES, with v1Shapes.ts's schemas):
// every operation needs an entry, or the document isn't built.
import { docsUrl } from "../shared/docs";
import type { RouterRoute } from "hono/types";
import { z, type ZodType } from "zod";

import { ERROR_CODES } from "../shared/errors";
import { RELATION_TYPES } from "../shared/enums";
import { V1_OPERATIONS, V1_PREFIX, type V1Operation } from "./apiV1";
import { OPERATION_ID } from "./sync";
import { validationOf } from "./errors";
import { bool, ids, int, listOf, obj, oneOf, orNull, ref, text, V1_SCHEMAS } from "./v1Shapes";

type Schema = Record<string, unknown>;

// ── What each operation returns ──────────────────────────────────────────────

type Reply = { status: "200" | "201"; schema: Schema; replays?: true } | { status: "204" } | { status: "200"; file: true };
const ok = (schema: Schema): Reply => ({ status: "200", schema });
const created = (schema: Schema): Reply => ({ status: "201", schema });
/** 201, or 200 with X-Todoi-Replayed for a retry of a request that already finished */
const attached: Reply = { status: "201", schema: ref("Attached"), replays: true };
const NOTHING: Reply = { status: "204" };
/** The operation's own media type (apiV1.ts › returns) */
const FILE: Reply = { status: "200", file: true };

const changedItem = obj("The Item as it is now", {
  ...(V1_SCHEMAS.Item.properties as Record<string, Schema>),
  occurrence: orNull(obj("A repeating Item's occurrence this completed; the Item moved to its next due date", { from: text("The due date completed"), next: orNull(text("The new due date; null when it ended")), count: int(), ended: bool() })),
}, ["blockedBy"]);

/** By "METHOD path", as apiV1.ts lists the operation */
const REPLIES: Record<string, Reply> = {
  "GET /me": ok(ref("Me")),
  "GET /me/export": FILE,
  "GET /groups": ok(listOf("ProjectGroup")),
  "GET /projects": ok(obj("The Project's id", { id: text(), slug: text() })),
  "GET /projects/:id": ok(ref("Project")),
  "GET /projects/:id/document": ok(obj("The project file and its ids", {
    doc: { type: "object", description: "The project file, as /schema/project-v1.json describes it" },
    fileIds: { type: "object", additionalProperties: { type: "string" }, description: "Row id → id in the file" },
  })),
  "GET /projects/:id/items/:key": ok(obj("The Item's id", { id: text() })),
  "POST /projects": created(ref("NewProject")),
  "PATCH /projects/:id": ok(ref("ProjectRecord")),
  "POST /projects/:id/archive": ok(ref("ProjectRecord")),
  "POST /projects/:id/restore": ok(ref("ProjectRecord")),
  "GET /archive": ok(ref("Archive")),
  "GET /activity": ok(listOf("Activity")),
  "POST /lists": created(ref("List")),
  "PATCH /lists/:id": ok(obj("The List, and how many Items took its new Status role", { list: ref("List"), rewritten: int() })),
  "GET /items": ok(listOf("Item")),
  "GET /items/:id": ok(ref("ItemWithPlace")),
  "GET /items/:id/details": ok(ref("ItemDetails")),
  "POST /items": created(ref("Item")),
  "PATCH /items/:id": ok(changedItem),
  "POST /items/:id/move": ok(obj("The moved Item, its Subitems and what else changed", {
    item: ref("Item"),
    items: { ...listOf("Item"), description: "The Item, then its Subitems" },
    changed: { type: "object", description: "Besides the List: project, status { from, to }, key, labels and people removed" },
  })),
  "DELETE /items/:id": NOTHING,
  "PUT /items/:id/labels": ok(obj("The labels now", { labelIds: ids() })),
  "PUT /items/:id/assignees": ok(obj("The assignees now", { userIds: ids() })),
  "POST /items/:id/relations": created(obj("The relation", { targetId: text(), type: oneOf(RELATION_TYPES) })),
  "DELETE /items/:id/relations": NOTHING,
  "POST /items/:id/comments": created(ref("Comment")),
  "PATCH /comments/:id": ok(ref("Comment")),
  "DELETE /comments/:id": NOTHING,
  "GET /labels": ok(listOf("Label")),
  "POST /labels": created(ref("Label")),
  "PATCH /labels/:id": ok(ref("Label")),
  "GET /search": ok(listOf("SearchHit")),
  "GET /search/full": ok(ref("SearchPage")),
  "POST /items/:id/cover": ok(obj("The Item and its cover", { id: text(), key: orNull(text()), title: text(), cover: { type: "object" } })),
  "POST /items/:id/attachments": attached,
  "GET /items/:id/attachments": ok(listOf("Attachment")),
  "GET /attachments/:id/file": FILE,
};

const JSON_SAYS = { "200": "OK", "201": "Created" } as const;

function successOf(o: V1Operation) {
  const reply = REPLIES[`${o.method} ${o.path}`];
  if (!reply) throw new Error(`openapi.ts: say what ${o.method} ${o.path} returns (REPLIES)`);
  if ("file" in reply) {
    if (!o.returns) throw new Error(`openapi.ts: ${o.method} ${o.path} returns JSON, not a file`);
    return { "200": { description: "The file", content: { [o.returns.file]: { schema: { type: "string", contentEncoding: "binary" } } } } };
  }
  if (!("schema" in reply)) return { "204": { description: "Done; no body" } };
  const content = { "application/json": { schema: reply.schema } };
  return {
    [reply.status]: { description: JSON_SAYS[reply.status], content },
    ...(reply.replays ? { "200": { description: "A retry of a request that already finished (X-Todoi-Replayed: true)", content } } : {}),
  };
}

/** Zod → JSON Schema 2020-12 (OpenAPI 3.1's dialect), as a client sends it: defaults make fields optional. */
const jsonSchema = (schema: ZodType): Schema => {
  const { $schema: _dialect, ...rest } = z.toJSONSchema(schema, { target: "draft-2020-12", io: "input", unrepresentable: "any" }) as Schema;
  return rest;
};

/** "/items/:id/comments" → "/items/{id}/comments" */
const openApiPath = (path: string) => path.replace(/:([A-Za-z]+)/g, "{$1}");
/** GET /items/:id/comments → getItemsByIdComments */
const operationId = (o: V1Operation) =>
  o.method.toLowerCase() + o.path.split("/").filter(Boolean).map((seg) => (seg.startsWith(":") ? `By${seg[1]!.toUpperCase()}${seg.slice(2)}` : seg.replace(/(^|-)([a-z])/g, (_m, _d, ch: string) => ch.toUpperCase()))).join("");

/** The schemas a route's validators check, by target (json, query, param…). */
function inputsOf(routes: RouterRoute[], o: V1Operation): Map<string, Schema> {
  const inputs = new Map<string, Schema>();
  for (const r of routes) {
    if (r.method !== o.method || r.path !== `/api${o.path}`) continue;
    // Route modules keep the app's error handler, so Hono registers their handlers unwrapped.
    const v = validationOf(r.handler);
    if (v) inputs.set(v.target, jsonSchema(v.schema));
  }
  return inputs;
}

const parametersOf = (where: "path" | "query", schema: Schema | undefined, pathNames: string[] = []) => {
  const props = (schema?.properties ?? {}) as Record<string, Schema>;
  const required = new Set((schema?.required ?? []) as string[]);
  const names = where === "path" ? pathNames : Object.keys(props);
  return names.map((name) => {
    const { description, ...rest } = props[name] ?? { type: "string" };
    return { name, in: where, required: where === "path" || required.has(name), schema: rest, ...(description ? { description } : {}) };
  });
};

function operationOf(routes: RouterRoute[], o: V1Operation) {
  const inputs = inputsOf(routes, o);
  const pathNames = [...o.path.matchAll(/:([A-Za-z]+)/g)].map((m) => m[1]!);
  const writes = o.method !== "GET";
  const route = inputs.get("json");
  // An operation that takes fewer keys under v1 than its app route (V1Operation.fields) documents only those
  const taken = route && o.fields ? { ...route, properties: Object.fromEntries(Object.entries((route.properties ?? {}) as Record<string, Schema>).filter(([k]) => o.fields!.includes(k))), ...(Array.isArray(route.required) ? { required: (route.required as string[]).filter((k) => o.fields!.includes(k)) } : {}) } : route;
  // A POST without an `id` gets one (errors.ts › validate), so the document doesn't ask for it.
  const required = taken && Array.isArray(taken.required) ? (taken.required as string[]) : [];
  const body = taken && o.method === "POST" && required.includes("id") ? { ...taken, required: required.filter((k) => k !== "id") } : taken;
  return {
    operationId: operationId(o),
    tags: [o.tag],
    summary: o.summary,
    ...(writes ? { description: "Needs a token with Read and write access." } : {}),
    parameters: [...parametersOf("path", inputs.get("param"), pathNames), ...parametersOf("query", inputs.get("query"))],
    ...(o.method === "POST" && o.path === "/items/:id/attachments" ? {
      requestBody: { required: true, content: { "multipart/form-data": { schema: {
        type: "object", required: ["file", "requestId", "expectedKey"], additionalProperties: false,
        properties: {
          file: { type: "string", format: "binary" }, requestId: { type: "string", pattern: OPERATION_ID.source },
          expectedKey: { type: "string", description: "Item key, empty for Inbox" }, cover: { type: "boolean", default: false },
          expectedCover: { type: "string", description: "Required for cover=true. Current cover as JSON, including null." },
        },
      } } } },
    } : {}),
    ...(body ? { requestBody: { required: true, content: { "application/json": { schema: body } } } } : {}),
    responses: {
      ...successOf(o),
      "400": { $ref: "#/components/responses/Invalid" },
      "401": { $ref: "#/components/responses/Unauthorized" },
      "403": { $ref: "#/components/responses/Forbidden" },
      "404": { $ref: "#/components/responses/NotFound" },
      "429": { $ref: "#/components/responses/TooMany" },
    },
  };
}

const errorResponse = (description: string) => ({ description, content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } });

export function openApiDocument(routes: RouterRoute[], appUrl: string) {
  const listed = new Set(V1_OPERATIONS.map((o) => `${o.method} ${o.path}`));
  const stale = Object.keys(REPLIES).filter((k) => !listed.has(k));
  if (stale.length) throw new Error(`openapi.ts: REPLIES names operations apiV1.ts doesn't list: ${stale.join(", ")}`);
  const paths: Record<string, Record<string, unknown>> = {
    // GET /api/v1 itself (v1Layer.ts › v1Index); it answers without a token too
    "/": { get: { operationId: "getIndex", tags: ["Account"], summary: "What the API is, where its docs are, and who the token acts for", security: [{}, { token: [] }], responses: { "200": { description: "OK", content: { "application/json": { schema: ref("Index") } } } } } },
  };
  for (const o of V1_OPERATIONS) (paths[openApiPath(o.path)] ??= {})[o.method.toLowerCase()] = operationOf(routes, o);
  return {
    openapi: "3.1.0",
    info: {
      title: "Todoi API",
      version: "1",
      description: "Read and change Todoi on someone's behalf with their personal API token. A token is read only or read and write, and reaches every Project and the Inbox or only the Projects picked when it was made. Guide: " + docsUrl("api"),
    },
    servers: [{ url: `${appUrl}${V1_PREFIX}` }],
    security: [{ token: [] }],
    tags: [...new Set(V1_OPERATIONS.map((o) => o.tag))].map((name) => ({ name })),
    paths,
    components: {
      securitySchemes: { token: { type: "http", scheme: "bearer", description: "A personal API token (tdi_…) from Account › API tokens" } },
      schemas: {
        ...V1_SCHEMAS,
        Error: {
          type: "object",
          required: ["error", "code", "requestId"],
          properties: {
            error: { type: "string", description: "A plain sentence to show the person" },
            code: { type: "string", enum: [...ERROR_CODES] },
            requestId: { type: "string" },
            fields: { type: "object", additionalProperties: { type: "string" }, description: "Each invalid field's problem" },
          },
        },
      },
      responses: {
        Invalid: errorResponse("The request isn't valid; `fields` says which field and why"),
        Unauthorized: errorResponse("No token, or one that is unknown, expired or revoked"),
        Forbidden: errorResponse("The token can only read, can't reach that Project, or its owner can't do this"),
        NotFound: errorResponse("Not found, or not part of API v1"),
        TooMany: errorResponse("Too many requests; wait for Retry-After seconds"),
      },
    },
  };
}
