// The path this server runs under (shared/basePath.ts). Requests arrive with it: a proxy in front passes the path on
// as it is. Routing takes it off once, in `appPath`, so every route, gate and log line sees the app's own paths. A
// request without it is answered too: the image's health check asks for /api/health.
import { getPath } from "hono/utils/url";

import { basePathOf, withoutBase } from "../shared/basePath";

// Read here rather than from env.ts, so what only routes needs no other setting; env.ts refuses an address that isn't one.
const appUrl = process.env.APP_URL ?? "";
export const BASE_PATH = URL.canParse(appUrl) ? basePathOf(appUrl) : "";
/** Cookies stay with this app, away from whatever else the site serves. */
export const COOKIE_PATH = BASE_PATH || "/";
export const appPath = (request: Request): string => withoutBase(getPath(request), BASE_PATH);
