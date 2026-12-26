// todoi's versioned public API. /api/v1/… is a stable, documented subset of the app's own
// routes: the same handlers, permissions and errors, reached through a second prefix — routing sees
// /api/v1/items as /api/items (`routePath`, the Hono `getPath` of app.ts and index.ts). Only the operations
// listed here answer under /api/v1, and API tokens work there only, so a token never reaches account
// management (tokens, sign-in, deletion), invites, members or anything the app may still change. The
// unversioned /api is the app's own and may change with it. openapi.ts documents this table.
import type { Context, MiddlewareHandler } from "hono";
import { PatternRouter } from "hono/router/pattern-router";
import { getPath } from "hono/utils/url";

import { API_V1_PATH } from "../shared/apiTokens";
import { fail } from "./errors";

export const V1_PREFIX = API_V1_PATH;
/** The OpenAPI document of this surface (openapi.ts), public */
export const V1_CONTRACT = "/openapi.json";

export type V1Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
export interface V1Operation {
  method: V1Method;
  /** The app route under /api, in Hono's pattern syntax */
  path: string;
  tag: "Account" | "Projects" | "Lists" | "Items" | "Comments" | "Labels" | "Search" | "Attachments";
  summary: string;
  /** What a success carries, when it isn't JSON: a file download (its own media type) */
  returns?: { file: string };
  /** The only keys its JSON body may hold under /api/v1, when the app's route takes more (v1Gate, openapi.ts) */
  fields?: string[];
}

const op = (method: V1Method, path: string, tag: V1Operation["tag"], summary: string, returns?: V1Operation["returns"], fields?: string[]): V1Operation => ({ method, path, tag, summary, ...(returns ? { returns } : {}), ...(fields ? { fields } : {}) });

export const V1_OPERATIONS: V1Operation[] = [
  op("GET", "/me", "Account", "The person the token acts for, with their preferences and Inbox List id"),
  op("GET", "/me/export", "Account", "Everything the person can see, as a .zip Todoi archive (not for a token limited to some Projects)", { file: "application/zip" }),
  op("GET", "/groups", "Projects", "Project groups with their Projects (a limited token sees only its Projects)"),
  op("GET", "/projects", "Projects", "The Project behind a link's short id (?slug=, the path of its link)"),
  op("GET", "/projects/:id", "Projects", "A Project with its Lists and members"),
  op("GET", "/projects/:id/document", "Projects", "A whole Project as its project file holds it (Lists, Items, Subitems, Comments): what the Export menu writes"),
  op("GET", "/projects/:id/items/:key", "Items", "The id of the Item with this key (MP-102) in a Project"),
  op("POST", "/projects", "Projects", "Add a Project to one of your Project groups (not for a token limited to some Projects)"),
  // A token never changes who can see a Project (visibility) or its settings: those stay in the app
  op("PATCH", "/projects/:id", "Projects", "Rename a Project or change its description, icon, color or background (its owner and admins)", undefined, ["name", "description", "icon", "color", "background"]),
  op("POST", "/projects/:id/archive", "Projects", "Archive a Project (its owner and admins)"),
  op("POST", "/projects/:id/restore", "Projects", "Bring a Project back from the Archive or the Trash (its owner and admins)"),
  op("GET", "/archive", "Projects", "Archived Projects and Items, and what is in the Trash (?projectId= for one Project's Items and Lists)"),
  op("GET", "/activity", "Projects", "A Project's recent activity"),
  op("POST", "/lists", "Lists", "Add a List to a Project"),
  op("PATCH", "/lists/:id", "Lists", "Rename, reorder or restyle a List"),
  op("GET", "/items", "Items", "Items in a Project (?projectId=) or List (?listId=); with neither, the Inbox"),
  op("GET", "/items/:id", "Items", "One item"),
  op("GET", "/items/:id/details", "Items", "An Item's labels, assignees, watchers, Comments, relations, Subitems and attachments"),
  op("POST", "/items", "Items", "Add an Item; without listId it goes to the Inbox"),
  op("PATCH", "/items/:id", "Items", "Change an Item's fields; { \"done\": true } completes it"),
  op("POST", "/items/:id/move", "Items", "Move an Item to another List or position"),
  op("DELETE", "/items/:id", "Items", "Move an Item to the Trash"),
  op("PUT", "/items/:id/labels", "Items", "Set an Item's labels"),
  op("PUT", "/items/:id/assignees", "Items", "Set an Item's assignees"),
  op("POST", "/items/:id/relations", "Items", "Relate an Item to another"),
  op("DELETE", "/items/:id/relations", "Items", "Remove a relation"),
  op("POST", "/items/:id/comments", "Comments", "Comment on an Item"),
  op("PATCH", "/comments/:id", "Comments", "Edit your Comment"),
  op("DELETE", "/comments/:id", "Comments", "Delete your Comment"),
  op("GET", "/labels", "Labels", "A Project's labels"),
  op("POST", "/labels", "Labels", "Add a label to a Project"),
  op("PATCH", "/labels/:id", "Labels", "Rename or recolor a label"),
  op("GET", "/search", "Search", "Find Items by title or key"),
  op("GET", "/search/full", "Search", "Search titles, descriptions and Comments, with filters and paging"),
  op("POST", "/items/:id/cover", "Attachments", "Use an existing image on this Item as its cover"),
  op("POST", "/items/:id/attachments", "Attachments", "Upload one file and optionally make it the Item’s cover"),
  op("GET", "/items/:id/attachments", "Attachments", "An Item's attachments"),
  op("GET", "/attachments/:id/file", "Attachments", "Download an attachment", { file: "application/octet-stream" }),
];

/** Requests API v1 sends itself (an Item key resolved to its id, v1Layer.ts): the rate limits counted the caller's own. */
export const relayed = new WeakSet<Request>();

/** Routing sees /api/v1/… as /api/…: v1 is the same handlers behind the gate below. */
export function routePath(request: Request): string {
  const path = getPath(request);
  if (path === V1_PREFIX || path === `${V1_PREFIX}/`) return "/api";
  return path.startsWith(`${V1_PREFIX}/`) ? `/api${path.slice(V1_PREFIX.length)}` : path;
}

/** Whether the request came in under /api/v1 (c.req.path is already the routed /api path). */
export const viaV1 = (c: Context) => { const path = getPath(c.req.raw); return path === V1_PREFIX || path.startsWith(`${V1_PREFIX}/`); };
/** GET /api/v1 itself (v1Layer.ts › v1Index): what the API is, and who a token acts for */
export const viaV1Index = (c: Context) => viaV1(c) && c.req.path === "/api";

const operations = new PatternRouter<V1Operation>();
for (const o of V1_OPERATIONS) operations.add(o.method, `/api${o.path}`, o);
/** The v1 operation this request is, if any. */
export const v1OperationOf = (method: string, routedPath: string): V1Operation | undefined => operations.match(method === "HEAD" ? "GET" : method, routedPath)[0][0]?.[0];

/**
 * Under /api/v1, only the listed operations answer; everything else is 404, as if it weren't there. An operation with
 * `fields` refuses a body that holds any other key (the body is read once and stays cached for the route's validator).
 */
export const v1Gate: MiddlewareHandler = async (c, next) => {
  if (!viaV1(c) || c.req.path === `/api${V1_CONTRACT}` || (viaV1Index(c) && c.req.method === "GET")) return next();
  const o = v1OperationOf(c.req.method, c.req.path);
  if (!o) return fail(c, 404, `That isn't part of Todoi's API v1. ${V1_PREFIX}${V1_CONTRACT} lists what is.`);
  if (o.fields) {
    const body: unknown = await c.req.json().catch(() => null);
    const extra = body && typeof body === "object" && !Array.isArray(body) ? Object.keys(body).filter((k) => !o.fields!.includes(k)) : [];
    if (extra.length) return fail(c, 400, `API v1 can't change ${extra.join(", ")} here, only ${o.fields.join(", ")}. Change the rest in Todoi.`);
  }
  return next();
};
