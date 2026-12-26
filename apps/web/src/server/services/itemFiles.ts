// Guarded attachment writes for API v1. Lock the Item before comparing either precondition.
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { idSchema } from "../../shared/items";
import { itemKey } from "../../shared/projectLinks";
import { showsAsImage, SNIFF_BYTES } from "../../shared/uploads";
import { db, requestTransaction } from "../db";
import { attachments, groups, items, operationReceipts, projects, type ItemCover } from "../db/schema";
import { ApiFailure } from "../errors";
import { findReceipt, lockOperation, OPERATION_ID } from "../sync";
import { storeAttachments } from "./attachments";
import { updateItem } from "./items";
import { itemIsLive } from "./lifecycle";
import { uploadHead } from "./uploads";

const targetFields = {
  expectedKey: z.string().min(1).max(64).nullable().describe("The requested Item key, or null for the Inbox"),
  expectedCover: z.strictObject({ attachmentId: idSchema.optional(), color: z.string().optional(), sample: z.string().optional() }).nullable().describe("The Item's current cover, including null for none"),
};
export const selectCover = z.strictObject({ ...targetFields, attachmentId: idSchema });

async function lockTarget(id: string, expectedKey: string | null, authorize: () => Promise<unknown>) {
  const [item] = await db.select().from(items).where(and(eq(items.id, id), itemIsLive)).for("update");
  if (!item) throw new ApiFailure(404, "Open a live Item first.");
  await authorize();
  const [group] = item.projectId ? await db.select({ prefix: groups.keyPrefix }).from(groups).innerJoin(projects, eq(projects.groupId, groups.id)).where(eq(projects.id, item.projectId)).for("share") : [];
  const key = itemKey(group?.prefix, item.keyNumber) ?? null;
  if (key !== expectedKey) throw new ApiFailure(409, "The Item key does not match. Check the Item title and key again.");
  return { item, key };
}

function checkCover(current: ItemCover | null, expected: ItemCover | null | undefined) {
  if (!isDeepStrictEqual(current, expected)) throw new ApiFailure(409, "The cover changed. Check the Item again before replacing it.");
}

export function setItemCover(id: string, input: z.infer<typeof selectCover>, actor: string, authorize: () => Promise<unknown>) {
  return requestTransaction(async () => {
    const { item, key } = await lockTarget(id, input.expectedKey, authorize);
    // Protect ownership against deletion without blocking the thumbnail worker's metadata update.
    const [image] = await db.select().from(attachments).where(and(eq(attachments.id, input.attachmentId), eq(attachments.itemId, id))).for("key share");
    if (!image) throw new ApiFailure(404, "Choose an attachment on this Item.");
    const head = image.thumbhash === "" ? null : await uploadHead(image.storageKey, SNIFF_BYTES);
    if (!head || !showsAsImage(head)) throw new ApiFailure(422, "Choose an image for the cover.");
    const cover = { attachmentId: image.id };
    if (item.cover?.attachmentId !== image.id) {
      checkCover(item.cover, input.expectedCover);
      await updateItem(id, {}, { cover }, {}, actor);
    }
    return { id, key, title: item.title, cover };
  });
}

const formFields = z.strictObject({
  requestId: z.string().regex(OPERATION_ID).describe("Unique for this operation. Reuse unchanged on retry."),
  expectedKey: z.preprocess(v => v === "" ? null : v, targetFields.expectedKey),
  cover: z.enum(["true", "false"]).optional().transform(v => v === "true"),
  expectedCover: z.string().optional().transform((v, ctx) => {
    if (v === undefined) return undefined;
    try { return JSON.parse(v) as unknown; }
    catch { ctx.addIssue({ code: "custom", message: "Use the JSON cover value or null." }); return z.NEVER; }
  }).pipe(targetFields.expectedCover.optional()),
  file: z.instanceof(File),
});

export function uploadInput(body: Record<string, unknown>) {
  const result = formFields.safeParse(body);
  if (!result.success) throw new ApiFailure(400, "Send one file, requestId and expectedKey. For a cover include cover=true and expectedCover as JSON.");
  return result.data;
}

const digest = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");

export async function attachItemFile(id: string, input: z.infer<typeof formFields>, actor: string, authorize: () => Promise<unknown>) {
  const { requestId, expectedKey, cover, expectedCover } = input;
  if (cover && expectedCover === undefined) throw new ApiFailure(400, "Pass the current expectedCover, including null for none.");
  const operationId = "attach:" + requestId;
  const bytes = new Uint8Array(await input.file.arrayBuffer());
  const source = [input.file.name, input.file.type, digest(bytes)];
  const fingerprint = digest(JSON.stringify([id, expectedKey, cover, expectedCover, source]));
  const inspect = async () => {
    const { item, key } = await lockTarget(id, expectedKey, authorize);
    const receipt = await findReceipt(actor, operationId);
    if (receipt && receipt.fingerprint !== fingerprint) throw new ApiFailure(409, "That requestId was already used with different inputs.");
    if (!receipt && cover) checkCover(item.cover, expectedCover);
    return { item, key, receipt };
  };
  return requestTransaction(async () => {
    // Use the workspace receipt lifetime and lock. A replay needs a fresh view of the cover, not a cached response.
    await lockOperation(actor, operationId);
    const { item, key, receipt } = await inspect();
    let current = item.cover;
    let row;
    if (receipt) {
      [row] = await db.select().from(attachments).where(and(eq(attachments.id, receipt.body), eq(attachments.itemId, id)));
      if (!row) throw new ApiFailure(409, "The original attachment is no longer on this Item. Check the Item before starting a new request.");
    } else {
      if (cover && !showsAsImage(bytes)) throw new ApiFailure(422, "Choose an image for the cover.");
      const [saved] = await storeAttachments(item, [input.file], { userId: actor });
      row = saved!;
      if (cover) {
        current = { attachmentId: row.id };
        await updateItem(id, {}, { cover: current }, {}, actor);
      }
      await db.insert(operationReceipts).values({ actorId: actor, operationId, fingerprint, body: row.id, status: 201, headers: {}, scopes: item.projectId ? [{ kind: "project", id: item.projectId, permission: "edit" }] : [{ kind: "personal", id: actor }] });
    }
    const isCover = current?.attachmentId === row.id;
    return {
      item: { id, key, title: item.title }, attachment: { id: row.id, name: row.name, bytes: row.size, type: row.mime },
      cover: current, isCover, replayed: !!receipt,
      coverOutcome: isCover ? "Cover set" : cover ? "Attached, no longer the cover" : "Cover unchanged",
    };
  });
}
