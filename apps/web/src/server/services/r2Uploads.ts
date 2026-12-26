import { createHash } from "node:crypto";

import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client, S3ServiceException } from "@aws-sdk/client-s3";

import { MAX_ATTACHMENT_BYTES, SNIFF_BYTES } from "../../shared/uploads";
import type { R2Class } from "../../shared/r2Budget";
import type { R2Budgeting } from "./r2Guard";
import type { UploadStore } from "./uploadStore";

interface Settings {
  R2_BUCKET: string;
  R2_REGION: string;
  R2_ENDPOINT: string;
  R2_ACCESS_KEY_ID: string;
  R2_SECRET_ACCESS_KEY: string;
}

function missing(error: unknown) {
  if (error instanceof S3ServiceException && (error.name === "NoSuchKey" || error.name === "NotFound") && error.$metadata.httpStatusCode === 404) return null;
  throw error;
}

function sizeOf(size?: number) {
  if (size === undefined || !Number.isSafeInteger(size) || size < 0) throw new Error("Missing or invalid R2 object length");
  return size;
}

/** Attempts at one request, each counted by the guard on its own */
const ATTEMPTS = 3;
const SLOW_MS = 2_000;

export function r2Uploads(settings: Settings, guard: R2Budgeting): UploadStore {
  const client = new S3Client({
    endpoint: settings.R2_ENDPOINT,
    region: settings.R2_REGION,
    credentials: { accessKeyId: settings.R2_ACCESS_KEY_ID, secretAccessKey: settings.R2_SECRET_ACCESS_KEY },
    forcePathStyle: true,
    // One: a retry inside the SDK would reach R2 without being counted. `send` retries instead.
    maxAttempts: 1,
    requestChecksumCalculation: "WHEN_REQUIRED",
    requestHandler: { connectionTimeout: 5000, socketTimeout: 30000 },
  });
  const object = (Key: string) => ({ Bucket: settings.R2_BUCKET, Key });

  /**
   * One request to R2, tried again after a fault on R2's side or on the way. Every attempt asks the guard first; a
   * deletion is free and doesn't. `uncertain` tells the caller an earlier attempt may have arrived all the same.
   */
  async function send<T extends { $metadata: { requestId?: string } }>(operation: string, cls: R2Class | null, run: () => Promise<T>, put?: { key: string; bytes: number }): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      if (cls) await guard.reserve(cls, put);
      const started = performance.now();
      const log = (status: number | undefined, requestId: string | undefined, error?: string) =>
        console.warn(JSON.stringify({ level: "warn", msg: "R2 request", operation, attempt, ms: Math.round(performance.now() - started), status, requestId, error }));
      try {
        const response = await run();
        if (performance.now() - started > SLOW_MS) log(200, response.$metadata.requestId);
        return response;
      } catch (error) {
        const { httpStatusCode: status, requestId } = error instanceof S3ServiceException ? error.$metadata : {};
        const fault = !status || status >= 500 || status === 429;
        if (fault || status === 401 || status === 403) log(status, requestId, error instanceof Error ? error.name : "Error");
        if (attempt > 1 && status === 412) throw new Uncertain(error);
        if (!fault || attempt === ATTEMPTS) throw error;
        await new Promise((resolve) => setTimeout(resolve, 100 * 4 ** (attempt - 1)));
      }
    }
  }

  async function get(key: string, range?: string) {
    const response = await send("GetObject", "B", () => client.send(new GetObjectCommand({ ...object(key), Range: range }))).catch(missing);
    if (!response) return null;
    if (!response.Body) throw new Error("Missing R2 response body");
    const stream = response.Body.transformToWebStream();
    try {
      return { size: sizeOf(response.ContentLength), stream };
    } catch (error) {
      await stream.cancel();
      throw error;
    }
  }

  async function read(key: string, length?: number) {
    const limit = length ?? MAX_ATTACHMENT_BYTES;
    const result = await get(key, length === undefined ? undefined : `bytes=0-${length - 1}`);
    if (!result) return null;
    if (result.size > limit) {
      await result.stream.cancel();
      throw new Error("R2 object exceeds the read limit");
    }
    const bytes = Buffer.from(await new Response(result.stream).arrayBuffer());
    if (bytes.length !== result.size) throw new Error("Incomplete R2 response");
    return bytes;
  }
  const size = (key: string) => send("HeadObject", "B", () => client.send(new HeadObjectCommand(object(key)))).then((r) => sizeOf(r.ContentLength)).catch(missing);
  return {
    async put(key, bytes, replace) {
      try {
        await send("PutObject", "A", () => client.send(new PutObjectCommand({ ...object(key), Body: bytes, IfNoneMatch: replace ? undefined : "*" })), { key, bytes: bytes.byteLength });
      } catch (error) {
        if (!(error instanceof Uncertain)) throw error;
        // A retry found the key taken. If these bytes hold it, the first attempt had arrived and only its answer was
        // lost. The ETag of a single PUT is its MD5.
        const stored = await send("HeadObject", "B", () => client.send(new HeadObjectCommand(object(key))));
        if (stored.ETag?.replaceAll('"', "") !== createHash("md5").update(bytes).digest("hex")) throw error.cause;
      }
    },
    read,
    imageInput: read,
    async open(key) {
      const result = await get(key);
      if (!result) return null;
      // Sniff and serve the same GET. Replay the first chunks before reading more,
      // preserving backpressure and forwarding browser cancellation to R2.
      const reader = result.stream.getReader();
      const head = new Uint8Array(Math.min(SNIFF_BYTES, result.size));
      const prefix: Uint8Array[] = [];
      let offset = 0;
      while (offset < head.length) {
        const chunk = await reader.read();
        if (chunk.done) throw new Error("Incomplete R2 response");
        prefix.push(chunk.value);
        head.set(chunk.value.subarray(0, head.length - offset), offset);
        offset += chunk.value.length;
      }
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          for (const chunk of prefix) controller.enqueue(chunk);
          prefix.length = 0;
        },
        async pull(controller) {
          const chunk = await reader.read();
          if (chunk.done) controller.close();
          else controller.enqueue(chunk.value);
        },
        cancel: (reason) => reader.cancel(reason),
      });
      return { size: result.size, head, stream };
    },
    async head(key, length) {
      if (length === 0) return (await size(key)) === null ? null : Buffer.alloc(0);
      try {
        return await read(key, length);
      } catch (error) {
        // An empty object has no satisfiable byte range.
        if (error instanceof S3ServiceException && error.$metadata.httpStatusCode === 416 && (await size(key)) === 0) return Buffer.alloc(0);
        throw error;
      }
    },
    size,
    async remove(key) {
      await send("DeleteObject", null, () => client.send(new DeleteObjectCommand(object(key))));
      await guard.released(key);
    },
    async *list() {
      let ContinuationToken: string | undefined;
      do {
        const page = await send("ListObjectsV2", "A", () => client.send(new ListObjectsV2Command({ Bucket: settings.R2_BUCKET, ContinuationToken })));
        for (const { Key, Size } of page.Contents ?? []) yield { key: Key!, size: sizeOf(Size) };
        ContinuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
      } while (ContinuationToken);
    },
  };
}

/** A retried upload found its key taken: by its own earlier attempt, or by something else. */
class Uncertain extends Error {
  constructor(cause: unknown) {
    super("The key is taken after an uncertain attempt", { cause });
  }
}
