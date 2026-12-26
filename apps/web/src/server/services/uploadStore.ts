import { nanoid } from "nanoid";

export interface OpenUpload {
  size: number;
  head: Uint8Array;
  stream: ReadableStream<Uint8Array>;
}

export interface UploadStore {
  put(key: string, bytes: Uint8Array, replace: boolean): Promise<void>;
  read(key: string): Promise<Buffer | null>;
  open(key: string): Promise<OpenUpload | null>;
  head(key: string, length: number): Promise<Uint8Array | null>;
  size(key: string): Promise<number | null>;
  remove(key: string): Promise<void>;
  /** Everything in the store, the marker (storeIdentity.ts) and leftovers included. */
  list(): AsyncIterable<{ key: string; size: number }>;
  // Sharp can read a local file directly, or bounded bytes from an object store.
  imageInput(key: string): Promise<string | Uint8Array | null>;
}

export const thumbKeyOf = (key: string) => `${key}.thumb.webp`;
export const viewKeyOf = (key: string) => `${key}.view.webp`;
const companions = (key: string) => [thumbKeyOf(key), viewKeyOf(key)];

function checked(key: string) {
  if (!/^[\w-]+(?:\.(?:thumb|view)\.webp)?$/.test(key)) throw new Error("Invalid upload key");
  return key;
}

/** `writable` throws while files may not change (storeIdentity.ts): during a migration's last comparison, or after it. */
export function uploads(store: UploadStore, writable: () => Promise<void> = async () => {}) {
  return {
    async checkUploadStore() {
      const key = `probe-${nanoid()}`;
      const bytes = Buffer.from(key);
      await store.put(key, bytes, false);
      try {
        if (!(await store.read(key))?.equals(bytes)) throw new Error("Upload store failed read-back");
      } finally {
        await store.remove(key);
      }
    },
    async saveUpload(bytes: Uint8Array, key = nanoid()) {
      await writable();
      await store.put(checked(key), bytes, false);
      return key;
    },
    async saveDerived(bytes: Uint8Array, key: string) {
      await writable();
      await store.put(checked(key), bytes, true);
    },
    readUpload: (key: string) => store.read(checked(key)),
    openUpload: (key: string) => store.open(checked(key)),
    uploadHead: (key: string, length = 16) => store.head(checked(key), length),
    uploadExists: async (key: string) => (await store.size(checked(key))) !== null,
    uploadImageInput: (key: string) => store.imageInput(checked(key)),
    async derivedBytesOf(key: string) {
      const sizes = await Promise.all(companions(checked(key)).map((k) => store.size(k)));
      return sizes.reduce<number>((total, size) => total + (size ?? 0), 0);
    },
    async removeUpload(key: string) {
      await writable();
      // Remove the original first so a racing thumbnail job can detect deletion.
      await store.remove(checked(key));
      for (const companion of companions(key)) await store.remove(companion);
    },
  };
}
