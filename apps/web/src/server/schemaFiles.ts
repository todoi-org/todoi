// The published JSON Schemas (/schema/…, from public/schema/): editors and validators fetch them from any site, so
// they answer every origin. Cached for five minutes: a version's schema gains its additions in place (its minor).
import type { Context, MiddlewareHandler } from "hono";

export const SCHEMA_PATHS = "/schema/*";

/** Around the static files: a schema they found answers any origin, as a JSON Schema. */
export const schemaAccess: MiddlewareHandler = async (c, next) => {
  await next();
  if (!c.res.ok || !c.res.headers.get("Content-Type")?.startsWith("application/json")) return;
  c.header("Access-Control-Allow-Origin", "*");
  c.header("Cache-Control", "public, max-age=300");
  c.header("Content-Type", "application/schema+json");
};

/** After the static files: a schema that isn't there is a 404, never the app's page (the deep-link fallback). */
export const schemaMissing = (c: Context) => {
  c.header("Cache-Control", "no-store");
  return c.text("Not found", 404);
};
