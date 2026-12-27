// The path this build runs under (shared/basePath.ts), as Vite built it in. Paths inside the app go without it.
import { withoutBase } from "../shared/basePath";

// A built Storybook has a relative one ("./"): no path.
const BASE_PATH = import.meta.env.BASE_URL.startsWith("/") ? import.meta.env.BASE_URL.replace(/\/+$/, "") : "";

/** The router's `basepath`, and the path of the cookies the client writes */
export const ROOT_PATH = BASE_PATH || "/";
/** An app path ("/login") as this site serves it: for a page load, a file or a link. Another address stays as it is. */
export const atBase = (path: string): string => (path.startsWith("/") ? `${BASE_PATH}${path}` : path);
/** The open page as an app path with its query, for a `next` */
export const currentPath = (): string => withoutBase(location.pathname, BASE_PATH) + location.search;
/** `fetch` for an app path. The sync layer keeps and compares paths without the base, so it goes on here only. */
export const apiFetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => fetch(typeof input === "string" ? atBase(input) : input, init);
