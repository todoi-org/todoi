// Every API failure leaves as the shared `ErrorBody` (src/shared/errors.ts): routes return `fail(...)`,
// access checks and validators throw, and `onError` turns anything thrown into that shape, mapping
// known database refusals to useful messages. One structured log line per server-side failure carries
// the request id the client shows, and never the request body, query string, or SQL parameters.
import { zValidator } from "@hono/zod-validator";
import type { Context, ErrorHandler, NotFoundHandler, ValidationTargets } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { getPath } from "hono/utils/url";
import { nanoid } from "nanoid";
import { z, type ZodType } from "zod";

import type { AccountTier } from "../shared/enums";
import { ACCOUNT_LIMIT, accountLimitMessage, type AccountLimitKind } from "../shared/accountLimits";
import { codeForStatus, type ErrorBody, type ErrorCode } from "../shared/errors";
import { idSchema } from "../shared/items";
import { maskKeys } from "./requestLog";
import { objectKeys, sentenceOf, unknownFieldsMessage } from "./validationText";

const requestIdOf = (c: Context): string => (c.get("requestId") as string | undefined) ?? "";

/** The error response for a refusal a route decides on itself (`return fail(c, 404, "Not found")`). */
export function fail<S extends ContentfulStatusCode>(c: Context, status: S, message: string, extra: { code?: ErrorCode; fields?: Record<string, string> } = {}) {
  const body: ErrorBody = { error: message, code: extra.code ?? codeForStatus(status), requestId: requestIdOf(c), ...(extra.fields ? { fields: extra.fields } : {}) };
  return c.json(body, status);
}

/** Thrown where returning is awkward (middleware, services); `onError` sends it as `fail` would. */
export class ApiFailure extends HTTPException {
  constructor(
    status: ContentfulStatusCode,
    message: string,
    public readonly fields?: Record<string, string>,
  ) {
    super(status, { message });
  }
}

/** What each `validate` middleware checks, so the OpenAPI document (openapi.ts) reads a route's inputs from the route itself. */
const validated = new WeakMap<object, { target: keyof ValidationTargets; schema: ZodType }>();
export const validationOf = (handler: object) => validated.get(handler);

/** Whether the request came in under /api/v1 (apiV1.ts has the same test; kept here to avoid an import cycle). */
const underV1 = (c: Context) => getPath(c.req.raw).startsWith("/api/v1/");

/**
 * API v1 is stricter and kinder than the app's own routes (apiV1.ts): a field the request doesn't take is refused by
 * name instead of dropped, and a create without an `id` gets one picked by the server (the app's clients pick their
 * own, so a device can make records offline). Runs before the schema; changes the body the schema then reads.
 */
async function v1Input(c: Context, target: keyof ValidationTargets, schema: ZodType): Promise<void> {
  if ((target !== "json" && target !== "query") || !underV1(c)) return;
  const known = objectKeys(schema);
  if (!known) return;
  let given: Record<string, unknown>;
  if (target === "query") given = c.req.query();
  else {
    const raw = await c.req.text().catch(() => "");
    try { given = raw ? JSON.parse(raw) : {}; } catch { return; /* the validator reports malformed JSON */ }
    if (!given || typeof given !== "object" || Array.isArray(given)) return;
  }
  const unknown = Object.keys(given).filter((k) => !known.includes(k));
  if (unknown.length) throw new ApiFailure(400, unknownFieldsMessage(unknown, known), Object.fromEntries(unknown.map((k) => [k, "Not a field of this request"])));
  if (target === "json" && c.req.method === "POST" && known.includes("id") && given.id === undefined) {
    // The schema reads the body through Hono's cache: replace the cached text with the body and its new id.
    const body = JSON.stringify({ id: nanoid(), ...given });
    const cache = (c.req as unknown as { bodyCache: Record<string, unknown> }).bodyCache;
    for (const k of Object.keys(cache)) delete cache[k];
    cache.text = Promise.resolve(body);
  }
}

/** `zValidator` whose refusal is the shared shape: the first problem as a sentence (validationText.ts), every field's problem in `fields`. */
export const validate = <Target extends keyof ValidationTargets, T extends ZodType>(target: Target, schema: T) => {
  const zod = zValidator(target, schema, (result) => {
    if (result.success) return;
    const fields: Record<string, string> = {};
    for (const issue of result.error.issues) fields[issue.path.join(".") || target] ??= sentenceOf(issue, result.data);
    const first = result.error.issues[0];
    throw new ApiFailure(400, first ? sentenceOf(first, result.data) : "That request isn't valid", fields);
  });
  const middleware = (async (c, next) => {
    await v1Input(c, target, schema);
    return zod(c, next);
  }) as typeof zod;
  validated.set(middleware, { target, schema });
  return middleware;
};

/** The `:id` path parameter of a route that addresses one record. */
export const idParam = validate("param", z.object({ id: idSchema }));

interface DbError {
  code?: string;
  constraint?: string;
  detail?: string;
}

/** The PostgreSQL error inside a driver/ORM wrapper (Drizzle's message embeds SQL parameters, so it is never used). */
function dbErrorOf(err: unknown): DbError | null {
  for (let e: unknown = err, depth = 0; e && depth < 4; e = (e as { cause?: unknown }).cause, depth++) {
    const code = (e as DbError).code;
    if (typeof code === "string" && (/^[0-9A-Z]{5}$/.test(code) || /^E[A-Z]+$/.test(code))) return e as DbError;
  }
  return null;
}

/** The SQLSTATE the account caps refuse with (todoi_check_account_cap in drizzle/), with what they refused as JSON in DETAIL. */
export const ACCOUNT_LIMIT_SQLSTATE = "TDLIM";
export interface AccountLimitRefusal {
  kind: AccountLimitKind;
  /** The account whose limit it is */
  userId: string;
  limit: number;
  tier: AccountTier;
}
/** What the account caps refused, when that is what `err` is (or wraps); null for anything else. */
export function accountLimitRefusal(err: unknown): AccountLimitRefusal | null {
  const db = dbErrorOf(err);
  if (db?.code !== ACCOUNT_LIMIT_SQLSTATE || !db.detail) return null;
  try {
    return JSON.parse(db.detail) as AccountLimitRefusal;
  } catch {
    return null;
  }
}
/**
 * The API's refusal for it (403, like the upload quota): the message says whose limit it is, the person's (`viewerId`)
 * or their Project owner's, and `fields` let the client tell it from a lost access (shared/accountLimits.ts).
 * `message` replaces the default where the caller knows better what was being done.
 */
export function accountLimitFailure(refusal: AccountLimitRefusal, viewerId: string | undefined, message?: string): ApiFailure {
  return new ApiFailure(403, message ?? accountLimitMessage(refusal, refusal.userId === viewerId), { accountLimit: ACCOUNT_LIMIT, kind: refusal.kind, limit: String(refusal.limit), tier: refusal.tier });
}

/** Unique constraints whose refusal means something specific to the person. */
const UNIQUE_MESSAGES: Record<string, string> = {
  labels_name_per_project_idx: "A label with that name already exists in this Project",
  members_pk_idx: "That person is already a member of this Project",
  users_email_unique: "An account with that email already exists",
};

function databaseFailure(db: DbError): { status: ContentfulStatusCode; message: string } | null {
  switch (db.code) {
    case "23505":
      return { status: 409, message: (db.constraint && UNIQUE_MESSAGES[db.constraint]) || "That already exists" };
    case "23503":
      return { status: 409, message: "Something this change refers to no longer exists. Refresh and try again." };
    case "22P02":
    case "22007":
    case "22008":
    case "23502":
    case "23514":
      return { status: 400, message: "One of the values in that change isn't valid" };
    case "40001":
    case "40P01":
    case "55P03":
      return { status: 409, message: "Someone else changed this at the same moment. Try again." };
    case "ECONNREFUSED":
    case "ECONNRESET":
    case "ETIMEDOUT":
    case "57P01":
    case "57P03":
    case "53300":
      return { status: 503, message: "Todoi can't reach its database right now. Try again in a moment." };
    default:
      return null;
  }
}

/** One structured log line about this request (method, path, status, user, request id), never its body. */
export function logRequest(level: "warn" | "error", c: Context, status: number, detail: Record<string, unknown>) {
  const viewer = c.get("viewer") as { userId?: string } | null | undefined;
  console[level](JSON.stringify({ level, at: new Date().toISOString(), requestId: requestIdOf(c), method: c.req.method, path: maskKeys(c.req.path), status, user: viewer?.userId, ...detail }));
}

function log(level: "warn" | "error", c: Context, status: number, err: unknown, db: DbError | null) {
  const e = err instanceof Error ? err : new Error(String(err));
  logRequest(level, c, status, {
    error: db ? { name: e.name, db: db.code, constraint: db.constraint } : { name: e.name, message: e.message, stack: e.stack?.split("\n").slice(1, 6).join("\n") },
  });
  // Faults are grouped for the operator console; database ones by their code (Drizzle's message embeds parameters).
  // The tracker is loaded on first fault, so tools that reuse only `validate` never open the database.
  if (level === "error") {
    const viewer = c.get("viewer") as { userId?: string } | null | undefined;
    void import("./services/errorTracking").then(({ recordError }) => recordError({ source: "server", kind: e.name, message: db ? `Database error ${db.code}${db.constraint ? ` on ${db.constraint}` : ""}` : e.message, where: `${c.req.method} ${c.req.routePath}`, requestId: requestIdOf(c), userId: viewer?.userId, stack: db ? null : e.stack }));
  }
}

export const onError: ErrorHandler = (err, c) => {
  if (err instanceof HTTPException) {
    // Better Auth and other libraries may attach a ready response; keep it.
    if (!(err instanceof ApiFailure) && err.res) return err.res;
    const status = err.status as ContentfulStatusCode;
    if (status >= 500) log("error", c, status, err, null);
    return fail(c, status, err.message || defaultMessage(status), { fields: err instanceof ApiFailure ? err.fields : undefined });
  }
  const refusal = accountLimitRefusal(err);
  if (refusal) {
    const failure = accountLimitFailure(refusal, (c.get("viewer") as { userId?: string } | null | undefined)?.userId);
    logRequest("warn", c, 403, { error: { name: "AccountLimit", kind: refusal.kind, tier: refusal.tier } });
    return fail(c, 403, failure.message, { fields: failure.fields });
  }
  const db = dbErrorOf(err);
  const known = db && databaseFailure(db);
  if (known) {
    log(known.status >= 500 ? "error" : "warn", c, known.status, err, db);
    return fail(c, known.status, known.message);
  }
  log("error", c, 500, err, db);
  return fail(c, 500, defaultMessage(500));
};

export const notFound: NotFoundHandler = (c) => fail(c, 404, "Not found");

function defaultMessage(status: number): string {
  if (status === 401) return "Log in to continue";
  if (status === 403) return "You don't have access to this content";
  if (status === 404) return "Not found";
  if (status >= 500) return "Something went wrong on Todoi's side. Try again in a moment.";
  return "That request isn't valid";
}
