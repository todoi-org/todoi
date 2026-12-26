// Why a file is being read, for the R2 spending guard (r2Guard.ts): when reads run short, background work stops first,
// so what people open keeps working. A person's own request is the default.
import { AsyncLocalStorage } from "node:async_hooks";


/** `copy`: the migration, which waits for room in the burst window instead of tripping it. `probe`: the check at start. */
export type StoragePurpose = "interactive" | "background" | "copy" | "probe";
const purpose = new AsyncLocalStorage<StoragePurpose>();

export const storagePurpose = (): StoragePurpose => purpose.getStore() ?? "interactive";
export const withPurpose = <T>(why: StoragePurpose, run: () => T): T => purpose.run(why, run);
/**
 * Whose request it is: a confirmed account's (the default, also for the server's own work), or one of those that share
 * the guests' part of R2 (shared/r2Budget.ts › GUEST_SHARE). A visitor without a session counts as a guest.
 */
export type StorageAudience = "account" | "guest" | "unconfirmed";
const audience = new AsyncLocalStorage<StorageAudience>();
export const storageAudience = (): StorageAudience => audience.getStore() ?? "account";
export const withAudience = <T>(who: StorageAudience, run: () => T): T => audience.run(who, run);
export const audienceOf = (user: { isAnonymous: boolean; emailVerified: boolean } | null | undefined): StorageAudience => (!user || user.isAnonymous ? "guest" : user.emailVerified ? "account" : "unconfirmed");

export const asBackground = <T>(run: () => T): T => purpose.run("background", run);
