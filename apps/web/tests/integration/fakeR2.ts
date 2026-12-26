// A bucket on loopback that speaks enough S3 for r2Uploads.ts, and counts what really arrives.
import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { buffer } from "node:stream/consumers";

export async function fakeR2() {
  const files = new Map<string, Buffer>(), requests: string[] = [];
  /** Answers instead of the bucket when set: a fault, or a lost answer (`after`: the bucket has done its work). */
  const faults: Array<{ method: string; after?: boolean; status?: number }> = [];
  const etag = (bytes: Buffer) => `"${createHash("md5").update(bytes).digest("hex")}"`;
  function fail(res: ServerResponse, code: number, name: string) {
    res.writeHead(code, { "Content-Type": "application/xml" });
    res.end(`<Error><Code>${name}</Code></Error>`);
  }
  async function serve(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url!, "http://r2.test"), key = decodeURIComponent(url.pathname.replace(/^\/uploads\/?/, ""));
    const body = req.method === "PUT" ? await buffer(req) : undefined;
    requests.push(`${req.method} ${key || "list"}`);
    const at = faults.findIndex((f) => f.method === req.method), fault = at < 0 ? undefined : faults.splice(at, 1)[0];
    if (fault && !fault.after) return fault.status ? fail(res, fault.status, "InternalError") : req.socket.destroy();
    if (!req.headers.authorization || !url.pathname.startsWith("/uploads") || key === "denied") return fail(res, 403, "AccessDenied");
    if (body) {
      if (files.has(key) && req.headers["if-none-match"] === "*") return fail(res, 412, "PreconditionFailed");
      files.set(key, body);
      if (fault) return req.socket.destroy();
      res.writeHead(200, { ETag: etag(body) });
      return res.end();
    }
    if (req.method === "DELETE") {
      files.delete(key);
      return res.writeHead(204).end();
    }
    if (!key) {
      // Two to a page, so listing has to follow the pages
      const all = [...files].sort(([a], [b]) => (a < b ? -1 : 1)), from = Number(url.searchParams.get("continuation-token") ?? 0), more = from + 2 < all.length;
      res.writeHead(200, { "Content-Type": "application/xml" });
      return res.end(`<ListBucketResult><IsTruncated>${more}</IsTruncated>${more ? `<NextContinuationToken>${from + 2}</NextContinuationToken>` : ""}${all.slice(from, from + 2).map(([k, b]) => `<Contents><Key>${k}</Key><Size>${b.length}</Size></Contents>`).join("")}</ListBucketResult>`);
    }
    const bytes = files.get(key);
    if (!bytes) return fail(res, 404, "NoSuchKey");
    const range = req.headers.range;
    if (range && !bytes.length) return fail(res, 416, "InvalidRange");
    const part = range ? bytes.subarray(0, Number(range.split("-")[1]) + 1) : bytes;
    res.writeHead(range ? 206 : 200, { "Content-Length": part.length, ETag: etag(bytes) });
    res.end(req.method === "HEAD" ? undefined : part);
  }
  const server = createServer((req, res) => void serve(req, res));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing test server address");
  return {
    files, requests, faults,
    settings: { R2_ENDPOINT: `http://127.0.0.1:${address.port}`, R2_REGION: "auto", R2_BUCKET: "uploads", R2_ACCESS_KEY_ID: "test", R2_SECRET_ACCESS_KEY: "test" },
    close: () => void (server.close(), server.closeAllConnections()),
  };
}
