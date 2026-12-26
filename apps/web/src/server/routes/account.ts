// The signed-in person: profile (name, handle, avatar colour) and project invites.
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { nanoid } from "nanoid";
import { z } from "zod";

import { wouldExceedMessage } from "../../shared/accountLimits";
import { INVITE_LINK_MAX_JOINS, INVITE_LINK_ROLES, inviteLinkFull } from "../../shared/inviteLimits";
import { BRIGHT_COLORS, MY_ACTIVITY_LIMIT } from "../../shared/enums";
import { accountTier } from "../../shared/enums";
import { UPLOAD_LIMITS } from "../../shared/uploads";
import { MAX_AVATAR_BYTES } from "../../shared/avatars";
import { prefsOf, prefsPatchSchema } from "../../shared/prefs";
import { hashToken, maybeViewer, viewerOf } from "../auth";
import { db } from "../db";
import { activity, apiTokens, groups, invites, items, members, projects, users } from "../db/schema";
import { logActivity } from "../services/activity";
import { ApiFailure, fail, idParam, validate } from "../errors";
import { setAvatar } from "../services/avatars";
import { usedBytes } from "../services/attachments";
import { accountUsage } from "../services/accountLimits";
import { calendarOf, currentFeed, feedCalendar, resetFeed } from "../services/calendarFeed";
import { attachmentHeaders } from "../services/attachmentResponse";
import { openUpload } from "../services/uploads";
import { inviteRequestId, requestNewInvite } from "../services/inviteRequests";
import { emailInvite, inviteeHasAccount, inviteUrl, provesMailbox, type InviteEmailOutcome } from "../services/inviteEmails";
import { pendingEmailChange } from "../services/emailChange";
import { requireConfirmedEmail } from "../services/confirmedEmail";
import { ArchiveRejected, buildArchive, restoreArchive } from "../services/archive";
import { asBackground } from "../services/storagePurpose";
import { isOperator } from "./admin";
import { MAX_ARCHIVE_BYTES } from "../../shared/archive";
import { createTokenSchema } from "../../shared/apiTokens";
import { firstProjectSchema } from "../../shared/projects";
import { shapeStarter } from "../services/guests";
import { memberProjectIds } from "../services/projects";
import { itemIsLive } from "../services/lifecycle";

export const meRoute = new Hono()
  .post("/avatar", bodyLimit({ maxSize: MAX_AVATAR_BYTES + 65536, onError: (c) => fail(c, 413, "Choose an image up to 2 MB") }), async (c) => {
    const body = await c.req.parseBody();
    if (!(body.file instanceof File)) return fail(c, 400, "Choose an image to upload");
    return c.json(await setAvatar(viewerOf(c).userId, body.file));
  })
  .delete("/avatar", async (c) => c.json(await setAvatar(viewerOf(c).userId, null)))
  // The welcome's first step: the untouched starter becomes the Project the person picked (services/guests.ts).
  .post("/first-project", validate("json", firstProjectSchema), async (c) => {
    const { projectId, templateId } = c.req.valid("json");
    return (await shapeStarter(viewerOf(c).userId, projectId, templateId)) ? c.body(null, 204) : fail(c, 409, "This Project is already in use, so it keeps its Lists");
  })
  .get("/", async (c) => {
    const v = viewerOf(c);
    const [u] = await db.select().from(users).where(eq(users.id, v.userId));
    if (!u) return fail(c, 404, "Not found");
    // What this person may attach (by their workspace kind) and how much of it they use.
    const tier = accountTier(u);
    const uploads = { tier, ...UPLOAD_LIMITS[tier], usedBytes: await usedBytes(db, v.userId) };
    // How many Projects and Items the account holds of what it may (shared/accountLimits.ts).
    const limits = (await accountUsage(v.userId))!;
    // Why and by whom an account was suspended is the admin console's (routes/admin.ts), not the person's own reply.
    const { suspendedReason: _why, suspendedBy: _by, ...own } = u;
    return c.json({ ...own, prefs: prefsOf(u.prefs), inboxListId: v.inboxListId, pendingEmail: await pendingEmailChange(v.userId), operator: await isOperator(v), uploads, limits });
  })
  // Account › My activity: the person's own latest entries, in the Projects they are still a member of and that aren't in
  // the Trash. One read on activity_actor_idx, capped at MY_ACTIVITY_LIMIT: no paging, no count. Not part of API v1.
  .get("/activity", async (c) => {
    const v = viewerOf(c);
    const rows = await db
      .select({ id: activity.id, type: activity.type, text: activity.text, itemId: activity.itemId, itemKey: activity.itemKey, via: activity.via, createdAt: activity.createdAt, project: { id: projects.id, name: projects.name, keyPrefix: groups.keyPrefix } })
      .from(activity)
      .innerJoin(members, and(eq(members.projectId, activity.projectId), eq(members.userId, v.userId)))
      .innerJoin(projects, eq(projects.id, activity.projectId))
      .innerJoin(groups, eq(groups.id, projects.groupId))
      .where(and(eq(activity.actorId, v.userId), isNull(projects.deletedAt)))
      // One transaction writes its entries with one time (a move between Projects): the id keeps their order steady
      .orderBy(desc(activity.createdAt), desc(activity.id))
      .limit(MY_ACTIVITY_LIMIT);
    return c.json(rows);
  })
  // Merge a change into the account's preferences (concurrent devices each change their own keys).
  .patch("/prefs", validate("json", prefsPatchSchema), async (c) => {
    const v = viewerOf(c);
    const [u] = await db.update(users).set({ prefs: sql`${users.prefs} || ${JSON.stringify(c.req.valid("json"))}::jsonb` }).where(eq(users.id, v.userId)).returning({ prefs: users.prefs });
    return u ? c.json(prefsOf(u.prefs)) : fail(c, 404, "Not found");
  })
  .patch("/", validate("json", z.object({ name: z.string().trim().min(1).max(80).optional(), nickname: z.string().trim().min(1).max(40).regex(/^[a-z0-9._-]+$/i).nullable().optional(), avatarColor: z.enum(BRIGHT_COLORS).nullable().optional() })), async (c) => {
    const v = viewerOf(c);
    const [u] = await db.update(users).set(c.req.valid("json")).where(eq(users.id, v.userId)).returning();
    return u ? c.json(u) : fail(c, 404, "Not found");
  });

/** Opaque, shareable profile images. Only the current image is served; removed URLs stop working. */
export const avatarsRoute = new Hono().get("/:key", validate("param", z.object({ key: z.string().regex(/^avatar-[A-Za-z0-9_-]{21}$/) })), async (c) => {
  const { key } = c.req.valid("param");
  const [user] = await db.select({ id: users.id }).from(users).where(eq(users.image, `/api/avatars/${key}`));
  if (!user) return fail(c, 404, "Image not found");
  // A key names one picture (a new one gets a new key), so its ETag is the key. The browser keeps it and asks each time
  // (no-cache): an unchanged avatar costs a 304, and a removed one stops showing at once.
  const etag = `"${key}"`;
  if (c.req.header("if-none-match")?.split(/\s*,\s*/).includes(etag)) return c.body(null, 304, { ETag: etag, "Cache-Control": "private, no-cache" });
  const file = await openUpload(key);
  if (!file) return fail(c, 404, "Image not found");
  const { Vary: _vary, ...headers } = attachmentHeaders(file.head, file.size, "avatar", false, etag);
  return c.body(file.stream, 200, { ...headers, "Cache-Control": "private, no-cache" });
});

const DAY = 86400000;
export const tokensRoute = new Hono()
  .get("/", async (c) => {
    const v = viewerOf(c);
    // Newest first
    const rows = await db.select().from(apiTokens).where(eq(apiTokens.userId, v.userId)).orderBy(desc(apiTokens.createdAt));
    return c.json(rows.map(({ hash: _h, ...t }) => t));
  })
  .post("/", validate("json", createTokenSchema), async (c) => {
    const v = viewerOf(c);
    const { name, days, access, projectIds: picked } = c.req.valid("json");
    // A token reaches only projects its owner is in (and never more than the owner can do there).
    const projectIds = picked && [...new Set(picked)];
    if (projectIds) {
      const mine = new Set(await memberProjectIds(v.userId));
      if (projectIds.some((id) => !mine.has(id))) return fail(c, 400, "A token can only reach Projects you're a member of", { fields: { projectIds: "Pick Projects you're a member of" } });
    }
    const secret = `tdi_${nanoid(32)}`;
    const [row] = await db
      .insert(apiTokens)
      .values({ id: nanoid(), userId: v.userId, name, access, projectIds, prefix: secret.slice(0, 8), hash: hashToken(secret), expiresAt: new Date(Date.now() + days * DAY) })
      .returning();
    const { hash: _h, ...t } = row!;
    return c.json({ ...t, secret }, 201);
  })
  .delete("/:id", validate("param", z.object({ id: z.string().min(1) })), async (c) => {
    const v = viewerOf(c);
    await db.update(apiTokens).set({ revokedAt: new Date() }).where(and(eq(apiTokens.id, c.req.valid("param").id), eq(apiTokens.userId, v.userId)));
    return c.body(null, 204);
  });

/** Everything the viewer can see, as one JSON document. */
export const exportRoute = new Hono().get("/calendar", async (c) => {
  const v = viewerOf(c);
  return c.body(await calendarOf(v.userId, v.inboxListId), 200, { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": `attachment; filename="todoi-calendar-${new Date().toISOString().slice(0, 10)}.ics"` });
}).get("/", async (c) => {
  // Everything, restorable: the todoi archive (shared/archive.ts) — projects, Inbox, comments, files.
  const v = viewerOf(c);
  // Reads every file at once: on R2 it gives way before what people open does.
  const zip = await asBackground(() => buildArchive(v));
  return c.body(zip as Uint8Array<ArrayBuffer>, 200, { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="todoi-export-${new Date().toISOString().slice(0, 10)}.zip"` });
});

/** POST /api/me/restore — a todoi archive, restored as new groups and projects of the signed-in account. */
export const restoreRoute = new Hono().post("/", bodyLimit({ maxSize: MAX_ARCHIVE_BYTES, onError: (c) => fail(c, 413, "The export is larger than 512 MB") }), async (c) => {
  const body = await c.req.parseBody();
  const file = body.file;
  if (!(file instanceof File)) return fail(c, 400, "Choose the .zip file Export everything made");
  try {
    const summary = await restoreArchive(new Uint8Array(await file.arrayBuffer()), viewerOf(c));
    return c.json(summary, 201);
  } catch (e) {
    if (e instanceof ArchiveRejected) return fail(c, e.status, e.message);
    throw e;
  }
});

/** The person's private calendar feed link (made on first read), and Reset link, which stops the old one at once. */
export const calendarFeedRoute = new Hono()
  .get("/", async (c) => c.json(await currentFeed(viewerOf(c).userId)))
  .post("/reset", async (c) => c.json(await resetFeed(viewerOf(c).userId)));

/**
 * The live feed calendar apps poll: no session, the secret is the link. Mounted before the session middleware.
 * Wrong, malformed and reset tokens all answer 404; nothing is cached on the way, the calendar is one person's.
 */
export const feedsRoute = new Hono().get("/calendar/:file", async (c) => {
  const token = /^(.+)\.ics$/.exec(c.req.param("file"))?.[1];
  const ics = token ? await feedCalendar(token) : null;
  if (!ics) return fail(c, 404, "Not found");
  return c.body(ics, 200, { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'inline; filename="todoi.ics"', "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" });
});

const inviteOut = async (code: string) => {
  const [row] = await db
    .select({ invite: invites, project: { id: projects.id, name: projects.name, icon: projects.icon, color: projects.color, description: projects.description }, groupName: groups.name, inviter: users.name })
    .from(invites)
    .innerJoin(projects, eq(projects.id, invites.projectId))
    .leftJoin(groups, eq(groups.id, projects.groupId))
    .leftJoin(users, eq(users.id, invites.invitedBy))
    .where(eq(invites.code, code));
  if (!row) return null;
  // Counted as the Projects page does: top-level Items that are live (not in a trashed or archived parent)
  const [counts] = await db.select({ items: db.$count(items, and(eq(items.projectId, row.project.id), isNull(items.parentItemId), itemIsLive)), members: db.$count(members, eq(members.projectId, row.project.id)) }).from(projects).where(eq(projects.id, row.project.id));
  return { ...row, itemCount: counts?.items ?? 0, memberCount: counts?.members ?? 0 };
};

export const projectInvitesRoute = new Hono()
  .get("/:id/invites", idParam, async (c) => {
    viewerOf(c);
    const rows = await db.select().from(invites).where(and(eq(invites.projectId, c.req.valid("param").id), isNull(invites.acceptedAt), isNull(invites.revokedAt)));
    return c.json(rows.map((r) => ({ ...r, url: inviteUrl(r.code) })));
  })
  .post("/:id/invites", idParam, validate("json", z.object({ email: z.email().optional(), role: z.enum(["admin", "editor", "viewer"]).default("editor"), days: z.number().int().min(1).max(90).default(14), sendEmail: z.boolean().default(true), reusable: z.boolean().default(false) })), async (c) => {
    const v = viewerOf(c);
    await requireConfirmedEmail(v, "invite people");
    const { id } = c.req.valid("param");
    const { email, role, days, sendEmail, reusable } = c.req.valid("json");
    if (reusable) {
      // The Project's invite link: several people join with it, so it is for nobody in particular, never gives Admin,
      // and there is one at a time: making it again (Reset link) stops the one before.
      if (email) return fail(c, 400, "An invite link isn't for one address. Leave the email out, or send an invite to it.", { fields: { email: "Leave this out for an invite link" } });
      if (role === "admin") return fail(c, 400, "An invite link adds Editors or Viewers. Invite an Admin by email.", { fields: { role: "Pick Editor or Viewer" } });
      const link = await db.transaction(async (tx) => {
        await tx.select({ id: projects.id }).from(projects).where(eq(projects.id, id)).for("update");
        await tx.update(invites).set({ revokedAt: new Date() }).where(and(eq(invites.projectId, id), eq(invites.reusable, true), isNull(invites.revokedAt)));
        const [made] = await tx
          .insert(invites)
          .values({ id: nanoid(), code: nanoid(12), projectId: id, email: null, role, invitedBy: v.userId, expiresAt: new Date(Date.now() + days * DAY), reusable: true })
          .returning();
        await logActivity(tx, { projectId: id, actorId: v.userId, type: "member", text: `made an invite link for ${role}s` });
        return made!;
      });
      return c.json({ ...link, url: inviteUrl(link.code), emailed: false, notEmailed: null }, 201);
    }
    const [row] = await db
      .insert(invites)
      .values({ id: nanoid(), code: nanoid(12), projectId: id, email: email ?? null, role, invitedBy: v.userId, expiresAt: new Date(Date.now() + days * DAY) })
      .returning();
    await logActivity(db, { projectId: id, actorId: v.userId, type: "member", text: `invited ${email ?? "someone"} as ${role}` });
    // The inviter may leave the email out and send the link themselves
    // Past a limit on invite emails the invite is still made, and the reply says why it wasn't emailed (shared/inviteLimits.ts)
    const outcome: InviteEmailOutcome = sendEmail ? await emailInvite(row!, v) : { emailed: false, notEmailed: null };
    return c.json({ ...row!, url: inviteUrl(row!.code), ...outcome }, 201);
  });

export const invitesRoute = new Hono()
  .get("/:code", validate("query", z.object({ m: z.string().max(64).optional() })), async (c) => {
    const inv = await inviteOut(c.req.param("code"));
    if (!inv) return fail(c, 404, "Not found");
    const v = maybeViewer(c);
    const [membership] = v ? await db.select({ role: members.role }).from(members).where(and(eq(members.projectId, inv.project.id), eq(members.userId, v.userId))) : [];
    // The invite's own state, apart from who opens it
    // ("full": an invite link that took all the people it may, shared/inviteLimits.ts)
    const status = inv.invite.revokedAt ? "revoked" : inv.invite.acceptedAt ? "accepted" : inv.invite.expiresAt < new Date() ? "expired" : inviteLinkFull(inv.invite) ? "full" : "open";
    // Opened while signed in as someone other than the invited address, often the inviter checking their own email
    // (2026-12-17): the page names whose invite it is rather than "You're already a member".
    const elsewhere = !!v && !v.isAnonymous && !!inv.invite.email && inv.invite.email.toLowerCase() !== v.email.toLowerCase();
    // "accepted" from the server is someone else's use of the link: the page's own Accept shows "You're in".
    const state = elsewhere ? "elsewhere" : membership ? "member" : status === "accepted" ? "used" : status;
    const viewer = v && !v.isAnonymous ? { email: v.email, role: membership?.role ?? null, sentIt: inv.invite.invitedBy === v.userId } : null;
    const requested = v ? (await db.select({ id: items.id }).from(items).where(eq(items.id, inviteRequestId(c.req.param("code"), v.userId)))).length > 0 : false;
    const hasAccount = state === "open" ? await inviteeHasAccount(inv.invite, c.req.valid("query").m) : null;
    // Joining would take the person past their limit of Projects (shared/accountLimits.ts): the page says so before they accept.
    const usage = v && state === "open" ? await accountUsage(v.userId) : null;
    const full = usage ? wouldExceedMessage(usage, "projects", 1) : null;
    return c.json({ ...inv, state, status, viewer, requested, signedIn: !!v && !v.isAnonymous, hasAccount, full });
  })
  .post("/:code/request", async (c) => {
    await requestNewInvite(c.req.param("code"), viewerOf(c));
    return c.json({ requested: true });
  })
  .post("/:code/accept", validate("query", z.object({ m: z.string().max(64).optional() })), async (c) => {
    const v = viewerOf(c);
    const inv = await inviteOut(c.req.param("code"));
    if (!inv) return fail(c, 404, "Not found");
    if (inv.invite.revokedAt || inv.invite.acceptedAt || inv.invite.expiresAt < new Date()) return fail(c, 410, "This invite is no longer open");
    if (inviteLinkFull(inv.invite)) return fail(c, 410, `This invite link has added ${INVITE_LINK_MAX_JOINS} people, the most one link can. Ask a Project admin for a new one.`);
    if (inv.invite.role === "owner" || (inv.invite.reusable && !INVITE_LINK_ROLES.some((r) => r === inv.invite.role))) return fail(c, 410, "Ask a Project admin for a new invite");
    if (inv.invite.email && inv.invite.email.toLowerCase() !== v.email.toLowerCase()) return fail(c, 403, "This invite is for a different email address");
    // An invite to an address is that address's seat: only its confirmed owner may take it. Accepting through the
    // emailed link confirms the address, since only that mailbox got the link's proof (services/inviteEmails.ts).
    const confirmsEmail = !!inv.invite.email && !v.isAnonymous && provesMailbox(inv.invite.code, inv.invite.email, c.req.valid("query").m);
    if (inv.invite.email && !confirmsEmail) await requireConfirmedEmail(v, "accept an invite sent to it");
    await db.transaction(async (tx) => {
      await tx.select({ id: projects.id }).from(projects).where(eq(projects.id, inv.project.id)).for("update");
      const [current] = await tx.select().from(invites).where(eq(invites.id, inv.invite.id)).for("update");
      if (!current || current.revokedAt || current.acceptedAt || current.expiresAt < new Date() || inviteLinkFull(current)) throw new ApiFailure(410, "This invite is no longer open");
      if (current.reusable) {
        // An invite link stays open: it counts who joined with it, and someone who is a member already just goes to the Project
        const joined = await tx.insert(members).values({ projectId: inv.project.id, userId: v.userId, role: current.role }).onConflictDoNothing().returning({ userId: members.userId });
        if (!joined.length) return;
        await tx.update(invites).set({ uses: sql`${invites.uses} + 1` }).where(eq(invites.id, current.id));
        await logActivity(tx, { projectId: inv.project.id, actorId: v.userId, type: "member", text: `joined as ${current.role} with the invite link` });
        return;
      }
      await tx.insert(members).values({ projectId: inv.project.id, userId: v.userId, role: inv.invite.role }).onConflictDoNothing();
      await tx.update(invites).set({ acceptedAt: new Date(), acceptedBy: v.userId }).where(eq(invites.id, inv.invite.id));
      if (confirmsEmail) await tx.update(users).set({ emailVerified: true }).where(and(eq(users.id, v.userId), eq(users.emailVerified, false)));
      await logActivity(tx, { projectId: inv.project.id, actorId: v.userId, type: "member", text: `joined as ${inv.invite.role}` });
    });
    return c.json({ projectId: inv.project.id });
  })
  // The invite link's role, changed in place: the link people already have keeps working, and who joins from now gets the new role
  .patch("/:code", validate("json", z.object({ role: z.enum(INVITE_LINK_ROLES) })), async (c) => {
    viewerOf(c);
    const [row] = await db
      .update(invites)
      .set({ role: c.req.valid("json").role })
      .where(and(eq(invites.code, c.req.param("code")), eq(invites.reusable, true), isNull(invites.revokedAt), gt(invites.expiresAt, new Date())))
      .returning();
    return row ? c.json({ ...row, url: inviteUrl(row.code) }) : fail(c, 410, "This invite link is no longer open");
  })
  .delete("/:code", async (c) => {
    viewerOf(c);
    await db.update(invites).set({ revokedAt: new Date() }).where(eq(invites.code, c.req.param("code")));
    return c.body(null, 204);
  });
