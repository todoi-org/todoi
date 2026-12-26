import { mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { nanoid } from "nanoid";

import { SNIFF_BYTES } from "../../shared/uploads";
import type { UploadStore } from "./uploadStore";

function missing(error: NodeJS.ErrnoException) {
  if (error.code === "ENOENT") return null;
  throw error;
}

export function localUploads(directory: string): UploadStore {
  const path = (key: string) => join(directory, key);
  const handleOf = (key: string) => open(path(key)).catch(missing);
  return {
    async put(key, bytes, replace) {
      await mkdir(directory, { recursive: true });
      if (!replace) return writeFile(path(key), bytes, { flag: "wx" });
      // Publish a finished thumbnail or drawing atomically.
      const temp = path(`${key}.${nanoid(8)}.tmp`);
      try {
        await writeFile(temp, bytes);
        await rename(temp, path(key));
      } catch (error) {
        await rm(temp, { force: true });
        throw error;
      }
    },
    read: (key) => readFile(path(key)).catch(missing),
    imageInput: async (key) => path(key),
    async open(key) {
      const handle = await handleOf(key);
      if (!handle) return null;
      try {
        const { size } = await handle.stat();
        const head = new Uint8Array(Math.min(size, SNIFF_BYTES));
        await handle.read(head, 0, head.length, 0);
        // The stream owns the handle until the response ends or is aborted.
        return { size, head, stream: Readable.toWeb(handle.createReadStream({ start: 0 })) as ReadableStream<Uint8Array> };
      } catch (error) {
        await handle.close();
        throw error;
      }
    },
    async head(key, length) {
      const handle = await handleOf(key);
      if (!handle) return null;
      try {
        const { buffer, bytesRead } = await handle.read(new Uint8Array(length), 0, length, 0);
        return buffer.subarray(0, bytesRead);
      } finally {
        await handle.close();
      }
    },
    size: (key) => stat(path(key)).then((s) => s.size).catch(missing),
    remove: (key) => rm(path(key), { force: true }),
    async *list() {
      for (const entry of (await readdir(directory, { withFileTypes: true }).catch(missing)) ?? []) {
        // A thumbnail renamed or a file deleted since the directory was read is simply not listed.
        const found = entry.isFile() ? await stat(path(entry.name)).catch(missing) : null;
        if (found) yield { key: entry.name, size: found.size };
      }
    },
  };
}
