// How much an account may hold; a guest workspace, with no account yet, holds less. Projects: every Project the account is
// a member of, its own and others' (members rows, trashed Projects excepted). Items: the Items and Subitems in the Projects
// the account owns (role "owner"), whoever added them, and in its Inbox (not notifications), trashed ones excepted;
// archived ones count. The database enforces both on every way in (the cap triggers in drizzle/,
// services/accountLimits.ts); Text: the bytes of what is written in the Projects the account owns and its Inbox (titles,
// descriptions, Comments, links, saved views), the Trash included, since it takes room until it is emptied
// (todoi_account_limit holds the same numbers). The daily watch (services/usageWatch.ts) flags accounts that come near the first two.
import type { AccountTier } from "./enums";
import { formatLimit, MB } from "./uploads";

export interface AccountLimits {
  projects: number;
  items: number;
  /** Bytes */
  text: number;
}

export const ACCOUNT_LIMITS: Readonly<Record<AccountTier, AccountLimits>> = {
  guest: { projects: 50, items: 10_000, text: 20 * MB },
  account: { projects: 1_000, items: 100_000, text: 100 * MB },
};

export type AccountLimitKind = keyof AccountLimits;
/**
 * A refusal because a write would take an account past one of its limits carries this in `fields.accountLimit`, with
 * `fields.kind`, `fields.limit` and `fields.tier` (an AccountTier), so the client can tell it from a lost access
 * (a 403 it would otherwise take for one) and drop the change instead of holding it for review.
 */
export const ACCOUNT_LIMIT = "ACCOUNT_LIMIT";

/** What the API says about an account's use of its limits (GET /api/me › limits). */
export interface AccountUsage {
  tier: AccountTier;
  projects: { used: number; limit: number };
  items: { used: number; limit: number };
  text: { used: number; limit: number };
}

/** "10,000" */
export const formatCount = (n: number) => n.toLocaleString("en-US");
const WHERE: Readonly<Record<AccountTier, string>> = { guest: "in a guest workspace", account: "an account can have" };

/**
 * The refusal, saying whose limit it is like the upload messages do (shared/uploads.ts). `own`: the limit is the
 * person's who made the change; otherwise it is the owner's of the Project they changed.
 */
export function accountLimitMessage(refusal: { kind: AccountLimitKind; limit: number; tier: AccountTier }, own: boolean): string {
  if (refusal.kind === "text") {
    const most = formatLimit(refusal.limit);
    return own ? `Your text takes up ${most}, the most ${WHERE[refusal.tier]}. Delete Items and clear them from the Trash to add more.` : `The text of this Project's owner takes up ${most}, the most an account can have.`;
  }
  const n = formatCount(refusal.limit);
  if (refusal.kind === "projects")
    return own ? `You're in ${n} projects, the most ${WHERE[refusal.tier]}. Leave or delete a Project to add another.` : `This Project's owner is in ${n} projects, the most an account can have.`;
  return own ? `You have ${n} items, the most ${WHERE[refusal.tier]}. Delete some to add more.` : `This Project's owner has ${n} items, the most an account can have.`;
}

/** Said before the person starts something that adds `adding` of a kind (an import, joining a Project), when it won't fit; null when it will. */
export function wouldExceedMessage(usage: AccountUsage, kind: Exclude<AccountLimitKind, "text">, adding: number): string | null {
  const { used, limit } = usage[kind];
  if (used + adding <= limit) return null;
  const n = formatCount(limit);
  if (kind === "projects") return `You're in ${n} projects, the most ${WHERE[usage.tier]}. Leave or delete a Project first.`;
  const room = Math.max(0, limit - used);
  return `This adds ${formatCount(adding)} items, and you have room for ${formatCount(room)} more: ${n} is the most ${WHERE[usage.tier]}.`;
}
