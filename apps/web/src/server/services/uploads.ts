import { env } from "../env";
import { localUploads } from "./localUploads";
import { StorageRefused } from "./r2Guard";
import { storesWritable, verifyStore } from "./storeIdentity";
import { withPurpose } from "./storagePurpose";
import { uploads, type UploadStore } from "./uploadStore";

export { thumbKeyOf, viewKeyOf } from "./uploadStore";

/** The two stores this server can reach as configured; the migration (storageMigration.ts) uses both. */
export async function storeOf(driver: "local" | "r2"): Promise<{ store: UploadStore; driver: "local" | "r2"; location: string }> {
  if (driver === "local") return { driver, store: localUploads(env.UPLOAD_DIR), location: env.UPLOAD_DIR };
  if (!env.r2) throw new Error("R2 isn't configured: set R2_BUCKET, R2_ENDPOINT, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY");
  const [{ r2Uploads }, { configuredBudgeting }] = await Promise.all([import("./r2Uploads"), import("./r2Guard")]);
  return { driver, store: r2Uploads(env.r2, configuredBudgeting(env.r2, async () => (await import("./r2Watch")).queueR2Alerts())), location: `${new URL(env.r2.R2_ENDPOINT).hostname.split(".")[0]}/${env.r2.R2_BUCKET}` };
}

const active = await storeOf(env.STORAGE_DRIVER);
const api = uploads(active.store, storesWritable);

export const { saveUpload, saveDerived, readUpload, openUpload, uploadHead, uploadExists, uploadImageInput, derivedBytesOf, removeUpload } = api;

/** At start: refuse a store that isn't the one on record, then write, read back and delete a probe. */
export const openUploadStore = () =>
  withPurpose("probe", async () => {
    await verifyStore(active, { dev: env.DEV });
    try {
      await api.checkUploadStore();
    } catch (error) {
      // R2 requests are held back: the rest of Todoi still starts.
      if (!(error instanceof StorageRefused)) throw error;
      console.warn(`Upload storage wasn't tested: R2 requests are paused (${error.reason})`);
    }
  });
