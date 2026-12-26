// The request log: a line as each request comes in and one as it leaves, in Hono's logger's format,
// showing only what a log may hold of the address. A query string is never written: it carries the tokens of
// emailed links (/reset?token=…), log-in codes and search terms. A link that is its own key keeps its path,
// with the key masked. The error log (errors.ts) writes paths the same way.
import type { MiddlewareHandler } from "hono";
import { getColorEnabled } from "hono/utils/color";
import { getPath } from "hono/utils/url";

/** Links whose next path segment is the key itself: whoever has the link can use it. */
const KEYED_LINKS: { under: string; key: string }[] = [
  // The calendar feed apps poll without a session (routes/account.ts › feedsRoute)
  { under: "/api/feeds/calendar/", key: ":token" },
  // An invite: opening, accepting, asking for a new one (routes/account.ts › invitesRoute), and its page
  { under: "/api/invites/", key: ":code" },
  { under: "/i/", key: ":code" },
  // Better Auth's emailed reset link, which then lands on /reset?token=…
  { under: "/api/auth/reset-password/", key: ":token" },
];

// /api/v1 answers only its listed operations (apiV1.ts), but a request there is logged before it is refused.
const MASKS = KEYED_LINKS.map(({ under, key }) => ({ pattern: new RegExp(`^(${under.replace(/^\/api\//, "/api/(?:v1/)?")})[^/]+`), key }));

/** A path with every key in it masked: /api/invites/9fK…/accept → /api/invites/:code/accept */
export function maskKeys(path: string): string {
  for (const { pattern, key } of MASKS) if (pattern.test(path)) return path.replace(pattern, `$1${key}`);
  return path;
}

/**
 * What the log shows of a request's address: the path as Hono routes on it, decoded, so /api/%66eeds/… can't
 * carry a key past the mask; keys masked, then URI-encoded again so a line stays one line. Never the query string.
 */
export function loggedPath(request: Request): string {
  return encodeURI(maskKeys(getPath(request)));
}

const COLORS: Record<number, string> = { 2: "32", 3: "36", 4: "33", 5: "31" };

/** Replaces hono/logger, which writes the whole URL. `print` is for tests. */
export function requestLog(print: (line: string) => void = (line) => console.log(line)): MiddlewareHandler {
  const color = getColorEnabled();
  const status = (code: number) => {
    const ansi = color && COLORS[Math.floor(code / 100)];
    return ansi ? `\x1b[${ansi}m${code}\x1b[0m` : String(code);
  };
  return async (c, next) => {
    const line = `${c.req.method} ${loggedPath(c.req.raw)}`;
    print(`<-- ${line}`);
    const start = Date.now();
    await next();
    const ms = Date.now() - start;
    print(`--> ${line} ${status(c.res.status)} ${ms < 1000 ? `${ms}ms` : `${Math.round(ms / 1000)}s`}`);
  };
}
