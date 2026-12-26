import { previewType } from "../../shared/uploads";

/**
 * How long a browser may show a thumbnail it already fetched without asking again:
 * a board's covers, the overlay's cover, its tiles and the Cover picker share one download. Only the device that
 * fetched it keeps it, only this long; then it asks again, through the access check, and a 304 answers when it is
 * unchanged. The copy is kept for the cookies it was fetched with (Vary: Cookie), so after signing out or into
 * another account the browser asks again: the next person on a shared device is never shown it from the cache.
 * (Not Clear-Site-Data on sign-out: Chrome holds that response while it empties the cache, which with a large
 * cache left Log out doing nothing for many seconds.)
 */
export const THUMB_CACHE_SECONDS = 300;

const cachedThumbnail = (etag: string) => ({ "Cache-Control": `private, max-age=${THUMB_CACHE_SECONDS}`, ETag: etag, Vary: "Cookie" });

/** The headers of a thumbnail's 304: the browser keeps the others (type, policy) from the response it cached. */
export const unchangedThumbnail = (etag: string): Record<string, string> => ({ ...cachedThumbnail(etag), "X-Content-Type-Options": "nosniff" });

/**
 * `head` is the file's first bytes (16 suffice to recognize a preview type); `size` the whole length. `etag` marks
 * a stored thumbnail, which may be cached briefly (THUMB_CACHE_SECONDS); everything else is fetched every time.
 */
export function attachmentHeaders(head: Uint8Array, size: number, name: string, download: boolean, etag?: string): Record<string, string> {
  const mime = previewType(head);
  return {
    "Content-Type": mime ?? "application/octet-stream",
    "Content-Length": String(size),
    // A file passes current authorization on every retrieval, including after membership revocation; a thumbnail
    // does whenever its few minutes are up.
    ...(etag ? cachedThumbnail(etag) : { "Cache-Control": "private, no-store" }),
    "Content-Disposition": `${mime && !download ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(name).replace(/'/g, "%27")}`,
    "X-Content-Type-Options": "nosniff",
    // Signatures are not full image validation. Constrain even malformed/polyglot responses
    // to an opaque origin with no script, navigation, forms, or external resource privileges.
    "Content-Security-Policy": "sandbox; default-src 'none'; frame-ancestors 'none'",
  };
}
