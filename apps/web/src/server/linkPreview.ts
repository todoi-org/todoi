// Link previews: what a chat app or social site shows when someone pastes an app link (Open Graph tags and their
// card, linkPreviewCard.ts). The app's document carries them, filled in by the server for the page asked for.
//
// Whoever fetches a preview (WhatsApp, Slack, iMessage…) is anonymous, so a card names only what anyone holding the
// link may already read:
// - an invite link (/i/<code>) that is still open: its Project, Project group, inviter and counts, as the invite page shows anyone
//   who opens it (routes/account.ts › invitesRoute);
// - a public Project's link (/<slug>): its name, description and counts;
// - any other Project link: "A Project on todoi", the same whether the Project exists, is private or shared, so a
//   link says nothing about what is behind it; a closed or unknown invite likewise.
// Everything else (/, /inbox…) has todoi's own card. A trashed or archived Project, or one in such a group, has no card
// of its own. A request carrying a session (someone opening the app) skips the lookup: only fetchers need the tags.
import { createHash } from "node:crypto";

import { and, eq, isNull } from "drizzle-orm";
import { Hono, type Context } from "hono";

import { inviteLinkFull } from "../shared/inviteLimits";
import { isProjectSlug } from "../shared/projectLinks";
import { db } from "./db";
import { groups, invites, items, members, projects, users } from "./db/schema";
import { CARD_HEIGHT, CARD_WIDTH, cardSvg, drawableText, type Card } from "./linkPreviewCard";
import { itemIsLive } from "./services/lifecycle";
import { drawSvg } from "./services/svgDrawing";

/** What a link previews as: the tags' title and description, and the card drawn for it */
export interface Preview {
  title: string;
  description: string;
  card: Card;
  /** The card's path under /og/ */
  image: string;
}

const count = (n: number, word: string) => `${n.toLocaleString("en-US")} ${n === 1 ? word : `${word}s`}`;
const counts = (itemCount: number, memberCount: number) => `${count(itemCount, "item")} · ${count(memberCount, "member")}`;

export const GENERIC: Preview = {
  title: "Todoi",
  description: "Todoi is a task manager for professionals and teams: Lists, Boards and a Calendar that stay fast and legible.",
  card: { title: "Task manager for professionals and teams", meta: "Lists, Boards and a Calendar that stay fast and legible" },
  image: "todoi.png",
};
export const PRIVATE_PROJECT: Preview = {
  title: "A Project on Todoi",
  description: "Members and invited people can open it.",
  card: { title: "A private Project", meta: "Members and invited people can open it", icon: { name: "lock", color: null } },
  image: "project.png",
};
export const CLOSED_INVITE: Preview = {
  title: "An invite to Todoi",
  description: "Open the link to see the invite.",
  card: { title: "A Project invite", meta: "Open the link to see it", icon: { name: "user-plus", color: null } },
  image: "invite.png",
};

/** The invite code in an invite link's path (/i/<code>, routes as the client's inviteRoute), else null */
export const inviteCodeIn = (path: string) => /^\/i\/([A-Za-z0-9_-]{6,64})\/?$/.exec(path)?.[1] ?? null;
/** The Project slug in a Project link's path (/<slug>), else null */
export function slugIn(path: string): string | null {
  const slug = /^\/([a-z0-9]+)\/?$/.exec(path)?.[1];
  return slug && isProjectSlug(slug) ? slug : null;
}

/** A description's first line as plain text, for a tag or the card: no Markdown marks, at most 160 characters */
export function firstLine(text: string | null | undefined): string | null {
  const line = (text ?? "")
    .split("\n")
    .map((l) => l.replace(/^\s*(?:#{1,6}\s+|>\s*|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+\.\s+)/, "").replace(/[*_`~]+/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").trim())
    .find(Boolean);
  if (!line) return null;
  return line.length > 160 ? `${line.slice(0, 159).trimEnd()}…` : line;
}

const live = and(isNull(projects.archivedAt), isNull(projects.deletedAt), isNull(groups.archivedAt), isNull(groups.deletedAt));

async function projectCounts(projectId: string) {
  const [row] = await db
    .select({ items: db.$count(items, and(eq(items.projectId, projectId), isNull(items.parentItemId), itemIsLive)), members: db.$count(members, eq(members.projectId, projectId)) })
    .from(projects)
    .where(eq(projects.id, projectId));
  return { items: row?.items ?? 0, members: row?.members ?? 0 };
}

async function invitePreview(code: string): Promise<Preview> {
  const [row] = await db
    .select({ id: projects.id, name: projects.name, icon: projects.icon, color: projects.color, group: groups.name, inviter: users.name, revokedAt: invites.revokedAt, acceptedAt: invites.acceptedAt, expiresAt: invites.expiresAt, reusable: invites.reusable, uses: invites.uses })
    .from(invites)
    .innerJoin(projects, eq(projects.id, invites.projectId))
    .innerJoin(groups, eq(groups.id, projects.groupId))
    .leftJoin(users, eq(users.id, invites.invitedBy))
    .where(and(eq(invites.code, code), live));
  // An invite link (reusable) stays open after people join with it, until it is full
  if (!row || row.revokedAt || row.acceptedAt || row.expiresAt < new Date() || inviteLinkFull(row)) return CLOSED_INVITE;
  const { items: itemCount, members: memberCount } = await projectCounts(row.id);
  const inviter = row.inviter?.trim() || null;
  const lead = inviter ? `${inviter} invited you to` : "You’re invited to";
  // The Project group, which the invite page shows anyone who opens the link too (routes/account.ts › inviteOut): left
  // out when it only repeats the Project's name. On the card it is the part cut short, before the counts.
  const group = row.group.trim();
  const named = group && group.toLowerCase() !== row.name.trim().toLowerCase() ? group : null;
  const shownGroup = named ? drawableText(named) : null;
  const tally = counts(itemCount, memberCount);
  return {
    title: `${lead} ${row.name}`,
    description: `Join the Project ${named ? `in ${named} ` : ""}on Todoi · ${tally}`,
    card: { kicker: inviter && drawableText(inviter) ? [drawableText(inviter)!, " invited you to"] : "You’re invited to", title: drawableText(row.name) ?? "a Project on Todoi", meta: shownGroup ? [shownGroup, ` · ${tally}`] : tally, icon: { name: row.icon, color: row.color } },
    image: `i/${code}.png`,
  };
}

async function projectPreview(slug: string): Promise<Preview> {
  const [row] = await db
    .select({ id: projects.id, name: projects.name, icon: projects.icon, color: projects.color, description: projects.description })
    .from(projects)
    .innerJoin(groups, eq(groups.id, projects.groupId))
    .where(and(eq(projects.slug, slug), eq(projects.visibility, "public"), live));
  if (!row) return PRIVATE_PROJECT;
  const { items: itemCount, members: memberCount } = await projectCounts(row.id);
  const about = firstLine(row.description);
  const shownAbout = about ? drawableText(about) : null;
  return {
    title: row.name,
    description: about ? `${about} · ${counts(itemCount, memberCount)}` : `A Project on Todoi · ${counts(itemCount, memberCount)}`,
    card: { title: drawableText(row.name) ?? "A Project on Todoi", meta: shownAbout ? [shownAbout, ` · ${counts(itemCount, memberCount)}`] : counts(itemCount, memberCount), icon: { name: row.icon, color: row.color } },
    image: `p/${slug}.png`,
  };
}

/** The preview for an app path: an invite's, a Project's, or todoi's own. */
export async function previewFor(path: string): Promise<Preview> {
  const code = inviteCodeIn(path);
  if (code) return invitePreview(code);
  const slug = slugIn(path);
  if (slug) return projectPreview(slug);
  return GENERIC;
}

const attr = (text: string) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/**
 * A short hash of what the card draws (its SVG, so a change to the card's look counts too): its image link changes when
 * it does, since chat apps keep an image by its link
 */
const cardVersion = (card: Card) => createHash("sha256").update(cardSvg(card)).digest("base64url").slice(0, 10);

/** The preview's tags, for the document's <head> */
export function previewTags(preview: Preview, appUrl: string): string {
  const image = `${appUrl.replace(/\/$/, "")}/og/${preview.image}?v=${cardVersion(preview.card)}`;
  return [
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="Todoi" />`,
    `<meta property="og:title" content="${attr(preview.title)}" />`,
    `<meta property="og:description" content="${attr(preview.description)}" />`,
    `<meta property="og:image" content="${attr(image)}" />`,
    `<meta property="og:image:type" content="image/png" />`,
    `<meta property="og:image:width" content="${CARD_WIDTH}" />`,
    `<meta property="og:image:height" content="${CARD_HEIGHT}" />`,
    `<meta property="og:image:alt" content="${attr(preview.title)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
  ].join("\n    ");
}

/** The document with the tags at the end of its <head> */
export const withPreviewTags = (html: string, tags: string) => html.replace("</head>", `    ${tags}\n  </head>`);

/**
 * The app's document for a page: the preview's tags for an invite or Project link fetched without a session, todoi's
 * own otherwise (`generic`, made once). A lookup that fails falls back to todoi's own card.
 */
export function previewPage(bare: string, appUrl: string, sessionCookie: string) {
  const generic = withPreviewTags(bare, previewTags(GENERIC, appUrl));
  return async (c: Context): Promise<string> => {
    const path = c.req.path;
    if (!inviteCodeIn(path) && !slugIn(path)) return generic;
    const signedIn = (c.req.header("cookie") ?? "").split(";").some((part) => part.trim().startsWith(`${sessionCookie}=`));
    if (signedIn) return generic;
    try {
      return withPreviewTags(bare, previewTags(await previewFor(path), appUrl));
    } catch (error) {
      console.error("Link preview lookup failed", error);
      return generic;
    }
  };
}

// Drawn cards, by what they draw: a few hundred kilobytes in all. Drawing takes a child process (svgDrawing.ts), so at
// most two run at once and a burst past a few waiting is turned away.
const drawn = new Map<string, Promise<Uint8Array | null>>();
const MAX_KEPT = 100;
let running = 0;
const waiting: Array<() => void> = [];
const MAX_WAITING = 8;

async function drawCard(card: Card): Promise<Uint8Array | null> {
  const svg = cardSvg(card);
  const key = createHash("sha256").update(svg).digest("hex");
  const kept = drawn.get(key);
  if (kept) return kept;
  if (running >= 2) {
    if (waiting.length >= MAX_WAITING) return null;
    await new Promise<void>((resolve) => waiting.push(resolve));
  }
  // Another request may have drawn it meanwhile
  const again = drawn.get(key);
  if (again) {
    waiting.shift()?.();
    return again;
  }
  running++;
  const promise = (async () => {
    try {
      const drawing = await drawSvg(new TextEncoder().encode(svg), { viewPx: CARD_WIDTH, thumbPx: 16, maxPixels: CARD_WIDTH * CARD_WIDTH });
      if (!drawing) return null;
      const { default: sharp } = await import("sharp");
      return new Uint8Array(await sharp(drawing.view).png({ compressionLevel: 9 }).toBuffer());
    } catch (error) {
      console.error("Link preview card couldn't be drawn", error);
      return null;
    } finally {
      running--;
      waiting.shift()?.();
    }
  })();
  drawn.set(key, promise);
  const png = await promise;
  if (!png) drawn.delete(key);
  else if (drawn.size > MAX_KEPT) drawn.delete(drawn.keys().next().value!);
  return png;
}

const STATIC_CARDS: Record<string, Preview> = { "todoi.png": GENERIC, "project.png": PRIVATE_PROJECT, "invite.png": CLOSED_INVITE };

/**
 * GET /og/<card>.png: a preview's card, looked up again (an invite closed since its link was shared shows the closed
 * card). Public and cached a while: the link's `v` changes with what the card draws.
 */
export const linkPreviewImages = new Hono().get("/og/*", async (c) => {
  const file = c.req.path.slice("/og/".length);
  let preview = STATIC_CARDS[file];
  if (!preview) {
    const match = /^(i|p)\/([A-Za-z0-9_-]{1,64})\.png$/.exec(file);
    if (!match) return c.text("Not found", 404);
    preview = await previewFor(match[1] === "i" ? `/i/${match[2]}` : `/${match[2]}`).catch(() => GENERIC);
  }
  const png = await drawCard(preview.card);
  if (!png) {
    c.header("Cache-Control", "no-store");
    return c.text("The card couldn't be drawn", 503);
  }
  c.header("Content-Type", "image/png");
  c.header("Cache-Control", STATIC_CARDS[file] ? "public, max-age=86400" : "public, max-age=600");
  return c.body(png as Uint8Array<ArrayBuffer>);
});
