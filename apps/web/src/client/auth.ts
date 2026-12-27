// The Better Auth client: sessions, sign-in / up / out, password changes, passkeys, login links. One instance for the app.
import { passkeyClient } from "@better-auth/passkey/client";
import { createAuthClient } from "better-auth/react";
import { anonymousClient, magicLinkClient } from "better-auth/client/plugins";
import { EMAIL_UNCONFIRMED, INVITE_ONLY } from "../shared/accountLinks";
import { HOME_COOKIE, homeKindIn } from "../shared/homeHint";
import { atBase, ROOT_PATH } from "./basePath";
import { ApiError, errorMessage } from "./data/api";
import { clearSyncOwner, holdSyncUntil, openSyncOwner, restoreOfflineOwner, retrySync, useSyncState } from "./data/sync";

export const authClient = createAuthClient({ baseURL: window.location.origin + atBase("/api/auth"), plugins: [anonymousClient(), passkeyClient(), magicLinkClient()] });
export const { useSession } = authClient;

/** The "Confirm your email" link, again; `next` is where its page's Continue goes (an invite, say). */
export const sendEmailConfirmation = (email: string, next?: string) => authClient.sendVerificationEmail({ email, callbackURL: verifyCallback(next) ?? "/verify-email" });
/** Where a confirmation link should come back to after /verify-email, for sign-up and resends. */
export const verifyCallback = (next?: string) => (next && next !== "/" ? `/verify-email?next=${encodeURIComponent(next)}` : undefined);
/** The API refused because the sign-in address isn't confirmed yet (src/shared/accountLinks.ts › EMAIL_UNCONFIRMED). */
export const emailUnconfirmed = (err: unknown) => err instanceof ApiError && err.fields.confirmEmail === EMAIL_UNCONFIRMED;

/**
 * After Create account the page loads anew, so a notice about the new account waits in sessionStorage for the app frame
 * (`takeSignUpNotice`): only for an address that isn't confirmed yet, since that is what password resets need.
 */
const SIGN_UP_NOTICE = "td-sign-up-notice";
export const SIGN_UP_NOTICE_TEXT = "Account created. Confirm your email to enable password resets.";
export function markSignUpNotice(emailVerified: boolean | undefined) {
  if (emailVerified !== false) return;
  try {
    sessionStorage.setItem(SIGN_UP_NOTICE, "1");
  } catch {
    // Storage blocked: the account still works, just without the line
  }
}
export function takeSignUpNotice(): boolean {
  try {
    const mark = sessionStorage.getItem(SIGN_UP_NOTICE) === "1";
    sessionStorage.removeItem(SIGN_UP_NOTICE);
    return mark;
  } catch {
    return false;
  }
}

/** This server takes no new accounts for now (SIGN_UP=closed, `<html data-sign-up>` from server/appPage.ts): the ways to create one are left out. */
export const signUpClosed = document.documentElement.dataset.signUp === "closed";

let openingSession: Promise<void> | undefined;
let sessionReady = false;
/** The browser session (a guest workspace on first visit) could not be opened; the app frame's error screen says so. */
export class SessionStartError extends Error {}
/** No session, and this server makes no guest workspaces (SIGN_UP=invite): the visitor logs in or follows an invite. */
export class SignInRequired extends SessionStartError {}
/** The reason a session step failed, for the error screen's detail line ("Session check: 503 Service Unavailable"). */
const failure = (step: "session" | "guest", e: { message?: string; status?: number; statusText?: string }) =>
  `${step === "session" ? "Session check" : "Guest workspace"}: ${e.message || [e.status, e.statusText].filter(Boolean).join(" ") || "no answer"}`;
/** Route preloads and tabs share one guest session instead of creating competing workspaces. */
export function ensureBrowserSession(): Promise<void> {
  // Once per page load: in-app navigation must not need the network (offline it would fail the whole
  // route), and a session that expires later shows up as refused saves. Sign-out reloads the page.
  if (sessionReady) return Promise.resolve();
  const entered = window.location.href;
  const asUser = (data: unknown) => sessionUser(data as { user: Record<string, unknown> } | null);
  /**
   * Local-first: the workspace this device last had open is on screen from its stored copy before the server
   * says whose session this is. The same account: carry on. No session, or another account's: that copy isn't
   * this visitor's to see, so the page starts over without it. No answer (offline, server trouble): keep working.
   */
  const confirm = async () => {
    const session = await authClient.getSession().catch(() => null);
    if (!session || session.error) return;
    const user = asUser(session.data);
    if (user?.id === useSyncState.getState().ownerId) return;
    if (user) await openSyncOwner(user);
    else clearSyncOwner();
    // Back to the address the visit began at: the stored workspace may have moved on to one of its projects.
    window.location.replace(entered);
    await new Promise<never>(() => undefined);
  };
  const open = async () => {
    if (await restoreOfflineOwner()) return holdSyncUntil(confirm());
    const session = await authClient.getSession();
    if (session.error) throw new SessionStartError(failure("session", session.error));
    if (session.data) return openSyncOwner(asUser(session.data)!);
    // An account's session ended (expired, or signed out from another device): its owner logs back in, where a
    // new guest workspace would look like their work had gone.
    if (homeKindIn(document.cookie) === "account") throw new SignInRequired("Log in to open your workspace.");
    const result = await authClient.signIn.anonymous();
    if (result.error?.code === INVITE_ONLY) throw new SignInRequired(result.error.message);
    if (result.error) throw new SessionStartError(failure("guest", result.error));
    // The sign-in answers with the guest it made; ask only if it didn't.
    const guest = asUser(result.data) ?? asUser((await authClient.getSession()).data);
    if (!guest) throw new SessionStartError("Couldn't open your guest workspace.");
    await openSyncOwner(guest);
  };
  openingSession ??= (async () => {
    if (navigator.locks) await navigator.locks.request("todoi-session", open);
    else await open();
  })()
    .then(() => { sessionReady = true; })
    // No stored workspace to open and no answer from the server (offline): the error screen says so.
    .catch((e: unknown) => {
      throw e instanceof SessionStartError ? e : new SessionStartError(failure("session", { message: e instanceof Error ? e.message : String(e) }));
    })
    .finally(() => { openingSession = undefined; });
  return openingSession;
}

/** Linking deletes the guest identity. Finish its durable queue before transferring ownership. */
export async function syncGuestBeforeAuth(): Promise<string | null> {
  const message = "Send your saved guest changes before logging in. Reconnect or review them in Storage & sync, then try again.";
  try {
    const session = await authClient.getSession();
    const user = sessionUser(session.data as unknown as { user: Record<string, unknown> } | null);
    if (session.error) return "Couldn’t check your current session. Try again before transferring your guest changes.";
    if (!user?.isAnonymous) return null;
    await openSyncOwner(user);
    await retrySync();
    return useSyncState.getState().operations.length || useSyncState.getState().persisting ? message : null;
  } catch (error) {
    return errorMessage(error);
  }
}

/** After a sign-out without a page reload: the next app route checks the session again. */
export const forgetBrowserSession = () => {
  sessionReady = false;
  clearSyncOwner();
  // Left on purpose: the next visit may open a guest workspace again (shared/homeHint.ts).
  document.cookie = `${HOME_COOKIE}=; Max-Age=0; Path=${ROOT_PATH}`;
};

/** The session user as the UI names people (additional fields come from the server's user model). */
export interface SessionUser {
  id: string;
  name: string;
  email: string;
  isAnonymous: boolean;
  nickname?: string | null;
  avatarColor?: string | null;
  image?: string | null;
}
export const sessionUser = (data: { user: Record<string, unknown> } | null | undefined): SessionUser | null => {
  if (!data?.user) return null;
  const u = data.user;
  return { id: String(u.id), name: String(u.name ?? ""), email: String(u.email ?? ""), isAnonymous: u.isAnonymous === true, nickname: (u.nickname as string | null | undefined) ?? null, avatarColor: (u.avatarColor as string | null | undefined) ?? null, image: (u.image as string | null | undefined) ?? null };
};
