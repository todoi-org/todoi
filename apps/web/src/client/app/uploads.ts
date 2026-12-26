// Attachment uploads in flight or failed, for this tab. Each file is its own request, so one failure never
// hides or undoes another: finished files show as attachments, failed ones stay in the item's list with
// their reason and a Retry until dismissed. Uploads continue when the overlay closes; drops on a card
// show their progress when the item is opened. The first image attached to an Item without a cover becomes its
// cover (useAutoCover). Spec: DESIGN.md › Attachments.
import { create } from "zustand";

import { ApiError, errorMessage, type Item } from "../data/api";
import { meQuery, type Me } from "../data/account";
import { settleAttachments, uploadAttachment, type Attachment } from "../data/attachments";
import { useUpdateItem, type ItemsScope } from "../data/mutations";
import { keys as queryKeys } from "../data/queries";
import { queryClient } from "../queryClient";
import type { AccountTier } from "../../shared/enums";
import { BLOCKED_FILE_MESSAGE, blockedName, fileLimitMessage, GUESTS_FULL, MAX_ATTACHMENT_BYTES, quotaMessage, showsAsImage, SNIFF_BYTES, UPLOAD_LIMITS } from "../../shared/uploads";
import { quote, useFeedback } from "./feedback";
import { autoCover } from "./items";

/** An attachment the server stored, and whether its bytes are an image todoi shows (PNG, JPEG, GIF, WebP or SVG): one a cover can be. */
export type Attached = Attachment & { image: boolean };

/** Whether a file is an image todoi shows, by its first bytes as the server tells (shared/uploads.ts › showsAsImage), never by its name. */
async function isImage(file: File): Promise<boolean> {
  try {
    return showsAsImage(new Uint8Array(await file.slice(0, SNIFF_BYTES).arrayBuffer()));
  } catch {
    return false;
  }
}

export interface PendingUpload {
  key: string;
  itemId: string;
  projectId: string | null;
  file: File;
  /** 0–100 while sending */
  progress: number;
  /** Set once the server stores the file, while its attachment list refreshes. */
  attachmentId?: string;
  error?: string;
  /** False when sending the same file again cannot succeed (too large, an app or script, over quota, no access) */
  retriable?: boolean;
  /** Refused for its size, or because the account is full: a link to it needs no room here */
  noRoom?: boolean;
  /** Set when the files were dropped onto a card or row: the batch toast names the item they went to */
  itemTitle?: string;
}

export const useUploads = create<{ byKey: Record<string, PendingUpload> }>()(() => ({ byKey: {} }));

const controllers = new Map<string, AbortController>();
const update = (key: string, patch: Partial<PendingUpload>) =>
  useUploads.setState(({ byKey }) => (byKey[key] ? { byKey: { ...byKey, [key]: { ...byKey[key], ...patch } } } : { byKey }));
const drop = (key: string) =>
  useUploads.setState(({ byKey }) => {
    const { [key]: _gone, ...rest } = byKey;
    return { byKey: rest };
  });
let seq = 0;
/** The tag of the toast that says files couldn't be attached */
export const UPLOAD_FAILED = "upload-failed";
/** Refusals a link gets around: no room of their own, or in the part guests share */
const NO_ROOM = new Set<string>([...(Object.keys(UPLOAD_LIMITS) as AccountTier[]).map(quotaMessage), ...Object.values(GUESTS_FULL)]);

/** Send one queued file; resolves with the attachment, or null when it failed or was cancelled. */
async function send(key: string): Promise<Attached | null> {
  const entry = useUploads.getState().byKey[key];
  if (!entry) return null;
  const controller = new AbortController();
  controllers.set(key, controller);
  update(key, { progress: 0, error: undefined, retriable: undefined, noRoom: undefined });
  try {
    // The bar stops short of 100 until the server has stored the file and the list shows it.
    const made = await uploadAttachment(entry.itemId, entry.file, { signal: controller.signal, onProgress: (p) => update(key, { progress: Math.min(p, 99) }) });
    update(key, { attachmentId: made.id });
    await settleAttachments(queryClient, entry.itemId, entry.projectId);
    drop(key);
    return { ...made, image: await isImage(entry.file) };
  } catch (error) {
    if (controller.signal.aborted) drop(key);
    // A file the server refused as an app, installer or script reads as one the client refused would.
    else update(key, { error: error instanceof ApiError && error.status === 415 ? BLOCKED_FILE_MESSAGE : errorMessage(error), retriable: !(error instanceof ApiError && error.status >= 400 && error.status < 500), noRoom: error instanceof ApiError && (error.status === 413 || NO_ROOM.has(error.message)) });
    return null;
  } finally {
    controllers.delete(key);
  }
}

/** The reason as the row gives it when it names the file (the server's “huge.bin is larger than 4 MB”), else after the name: “Couldn't attach “a.pdf”. Larger than 4 MB, …” */
const reason = (u: PendingUpload) => (u.error!.includes(u.file.name) ? u.error! : `Couldn't attach ${quote(u.file.name)}. ${u.error}`);

/** One toast for a batch: what was attached, or what failed with a Retry for the files that can be retried. */
function report(made: Attachment[], keys: string[], itemTitle?: string) {
  const onto = itemTitle ? ` to ${quote(itemTitle)}` : "";
  const failed = keys.map((k) => useUploads.getState().byKey[k]).filter((u): u is PendingUpload => !!u?.error);
  const { notify } = useFeedback.getState();
  if (!failed.length) {
    if (made.length) notify({ message: made.length === 1 ? `Attached ${quote(made[0]!.name)}${onto}` : `Attached ${made.length} files${onto}`, icon: "check" });
    return;
  }
  const retriable = failed.filter((u) => u.retriable);
  notify({
    message: failed.length === 1 ? reason(failed[0]!) : `Couldn't attach ${failed.length} files`,
    meta: failed.length > 1 && made.length ? `${made.length} attached` : undefined,
    icon: "circle-alert",
    actionLabel: retriable.length ? "Retry" : undefined,
    standalone: true,
    tag: UPLOAD_FAILED,
    undo: retriable.length ? () => void retryUploads(retriable.map((u) => u.key)) : undefined,
  });
}

/** Send `keys`, then report on the whole batch (`batch` also holds files refused before sending). */
async function run(keys: string[], batch = keys) {
  // Read before sending: finished files leave the store.
  const itemTitle = useUploads.getState().byKey[batch[0] ?? ""]?.itemTitle;
  const made: Attached[] = [];
  // One at a time: progress fills row by row and a slow connection is not split across files.
  for (const key of keys) {
    const m = await send(key);
    if (m) made.push(m);
  }
  report(made, batch, itemTitle);
  return made;
}

/**
 * The person's upload limits (their workspace kind and plan) as last read; null before they are, and the server decides.
 * Never waits: rows appear at once, offline too. A read older than a minute is refreshed in the background.
 */
function myLimits() {
  void queryClient.prefetchQuery({ ...meQuery, staleTime: 60_000 }).catch(() => undefined);
  return queryClient.getQueryData<Me>(meQuery.queryKey)?.uploads ?? null;
}

/**
 * Queue files for an item (`itemTitle` when they were dropped onto its card). Files over the person's size limit, and apps,
 * installers and scripts by their name, fail at once, without being sent; the server also reads the bytes.
 */
export function attachFiles(itemId: string, projectId: string | null, files: File[], itemTitle?: string): Promise<Attached[]> {
  const limits = myLimits();
  const entries = files.map((file): PendingUpload => {
    const blocked = blockedName(file.name), noRoom = !blocked && file.size > (limits?.maxFileBytes ?? MAX_ATTACHMENT_BYTES);
    const error = blocked ? BLOCKED_FILE_MESSAGE : noRoom ? fileLimitMessage(limits?.tier) : undefined;
    return { key: `upload-${++seq}`, itemId, projectId, file, progress: 0, error, retriable: error ? false : undefined, noRoom, itemTitle };
  });
  useUploads.setState(({ byKey }) => ({ byKey: { ...byKey, ...Object.fromEntries(entries.map((e) => [e.key, e])) } }));
  return run(entries.filter((e) => !e.error).map((e) => e.key), entries.map((e) => e.key));
}

/** Send failed files again; only these, never the ones that already succeeded. */
export const retryUploads = (keys: string[]) => run(keys.filter((k) => useUploads.getState().byKey[k]?.retriable));

/** Cancel an upload in flight, or dismiss a failed one. */
export function dismissUpload(key: string) {
  controllers.get(key)?.abort();
  drop(key);
}

/** The item's queued and failed uploads, oldest first. */
export const usePendingUploads = (itemId: string) => {
  const byKey = useUploads((s) => s.byKey);
  return Object.values(byKey).filter((u) => u.itemId === itemId);
};

/**
 * Give an Item its first attached image as its cover, as autoCover (items.ts) says, once the uploads are done: whether it has a
 * cover is read then, so a cover picked while they were sending stays. The cover goes through the Item's own update,
 * as Make cover does, so it is undone, synced and conflict-checked like any edit.
 */
export function useAutoCover(scope: ItemsScope) {
  const updateItem = useUpdateItem(scope);
  return (itemId: string, made: readonly Attached[]) => {
    const cover = autoCover(queryClient.getQueryData<Item[]>(queryKeys.items(scope))?.find((it) => it.id === itemId), made);
    if (cover) updateItem.mutate({ id: itemId, cover, quiet: true });
  };
}
