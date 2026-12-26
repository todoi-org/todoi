import { SOCIAL_PROVIDERS } from "./socialSignIn";

// How long the links in account emails work: the server signs them with these lifetimes and the
// emails and pages quote them. Invites keep their own expiry (set per invite).

/** Password reset: one use, then gone */
export const RESET_LINK_MINUTES = 60;
/** Log in by email (a login link): one use, and short, since it opens the account on its own */
export const LOGIN_LINK_MINUTES = 15;
/** Confirm an email address, at sign-up or for a change of address */
export const EMAIL_LINK_HOURS = 24;

/** "1 hour", "24 hours", "30 minutes" */
export function linkSpan(minutes: number): string {
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.round(minutes / 60);
  return `${hours} hour${hours === 1 ? "" : "s"}`;
}

/**
 * Work that relies on owning the sign-in address waits until the address is confirmed:
 * inviting people, joining or asking to rejoin through an invite sent to an address, and getting email.
 * The refusal carries this marker in `fields.confirmEmail` so the client can offer the link again.
 */
export const EMAIL_UNCONFIRMED = "EMAIL_UNCONFIRMED";
/** The error code when sign-up is invite-only (SIGN_UP=invite) and this guest or address wasn't invited */
export const INVITE_ONLY = "INVITE_ONLY";
/** The error code when a sign-up or address change names a disposable (throwaway) email domain (server/services/disposableEmail.ts) */
export const DISPOSABLE_EMAIL = "DISPOSABLE_EMAIL";
/**
 * The refusal, with a way forward: another email provider, and the social log-ins that are switched on
 * (shared/socialSignIn.ts), so a person on a throwaway address isn't left at a dead end.
 */
export function disposableEmailMessage(providers: readonly { name: string; available: boolean }[] = SOCIAL_PROVIDERS): string {
  const names = providers.filter((p) => p.available).map((p) => p.name);
  const social = names.length ? `, or continue with ${names.join(" or ")}` : "";
  return `Temporary email addresses can't be used for an account. Please use an address from another email provider that you'll keep${social}, so your log-in links and invites reach you.`;
}
export const DISPOSABLE_EMAIL_MESSAGE = disposableEmailMessage();
/** The error code when the server takes no new accounts for now (SIGN_UP=closed) */
export const SIGN_UP_CLOSED = "SIGN_UP_CLOSED";
/**
 * An operator suspended the account (server/services/suspension.ts): a log-in is refused with this error `code`, and
 * every request of a session or API token that was already open with 403 and `fields.account` set to it.
 */
export const ACCOUNT_SUSPENDED = "ACCOUNT_SUSPENDED";
export const SUSPENDED_MESSAGE = "This account is suspended. If you think this is a mistake, ask whoever runs this server.";
/**
 * Who may create an account (server/config.ts › SIGN_UP): anyone; invited addresses only, with no guest
 * workspaces; or nobody for now, while guests and existing accounts carry on. Pages carry it as
 * `<html data-sign-up>` when it isn't `open` (server/appPage.ts).
 */
export type SignUpMode = "open" | "invite" | "closed";
