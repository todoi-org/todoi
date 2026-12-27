// The path Todoi runs under, from APP_URL: "" at the root of a site, "/todoi" for https://example.com/todoi.
// The built client carries it (vite.config.ts › base) and the server reads it (server/basePath.ts). Inside the app a
// path never has it: the router, the sync layer and the server's routes all see /inbox and /api/items. It goes on
// where an address leaves the app (a request, a link, a page load) and comes off where one arrives.

/** The path in an APP_URL, without a slash at its end */
export const basePathOf = (appUrl: string): string => new URL(appUrl).pathname.replace(/\/+$/, "");

/** A path as the app knows it: `base` taken off. One outside it stays as it is. */
export function withoutBase(path: string, base: string): string {
  if (!base || !path.startsWith(base)) return path;
  const rest = path.slice(base.length);
  if (!rest) return "/";
  return rest.startsWith("/") ? rest : /^[?#]/.test(rest) ? `/${rest}` : path;
}
