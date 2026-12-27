// Who is calling. Better Auth (email + password, a passkey, or a login link by email; GitHub and Google once switched on, see
// socialSignIn.ts; sessions in Postgres) answers that per request; the
// `authMiddleware` resolves the session once and stores the viewer on the context. Visitors receive
// an anonymous session; resource permissions also cover direct public reads without a session.
import { BASE_PATH, COOKIE_PATH } from "./basePath";
import { docsUrl } from "../shared/docs";
import { passkey } from "@better-auth/passkey";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { betterAuth, type BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { anonymous, magicLink } from "better-auth/plugins";
import { and, eq } from "drizzle-orm";
import type { Context, MiddlewareHandler } from "hono";
import { setCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import { nanoid } from "nanoid";

import { ACCOUNT_SUSPENDED, EMAIL_LINK_HOURS, LOGIN_LINK_MINUTES, RESET_LINK_MINUTES, SUSPENDED_MESSAGE } from "../shared/accountLinks";
import type { TokenAccess } from "../shared/apiTokens";
import { cookiePrefsIn } from "../shared/cookiePrefs";
import { HOME_COOKIE, HOME_COOKIE_MAX_AGE, homeKindIn, type HomeKind } from "../shared/homeHint";
import { LOOK_COOKIE, LOOK_COOKIE_MAX_AGE, lookHintIn, lookHintValue } from "../shared/lookHint";
import { prefsOf } from "../shared/prefs";
import { DEV_USER } from "../shared/devUser";
import { db } from "./db";
import { createHash } from "node:crypto";

import { accounts, apiTokens, lists, passkeys, sessions, users, verifications } from "./db/schema";
import { DEV, env } from "./env";
import { changeEmailEmail, EmailNotSent, loginLinkEmail, passwordResetEmail, sendEmail, verifyEmailEmail } from "./email";
import { isDeletedAddress } from "./services/accountDeletion";
import { confirmEmailChangeUrl, emailLinkClaims, refusedChange, settleEmailChange } from "./services/emailChange";
import { DISPOSABLE_EMAIL, DISPOSABLE_EMAIL_MESSAGE, isDisposableAddress } from "./services/disposableEmail";
import { createGuestWorkspace, transferGuestWorkspace } from "./services/guests";
import { dropUnprovenAccess, hashLoginToken, linkForSuspended, loginLinkAccount, loginLinkUrl } from "./services/loginLinks";
import { createStarterWorkspace } from "./services/starter";
import { GUESTS_OFF_MESSAGE, INVITE_ONLY, maySignUp, NOT_INVITED_MESSAGE, SIGN_UP_CLOSED, SIGN_UP_CLOSED_MESSAGE } from "./services/signUpGate";
import { socialProvidersFor } from "./socialSignIn";
import { confirmSession, sudoUntil } from "./services/sudo";
import { clearAttempts, reserveAttempt, retryIn } from "./services/attempts";
import { isSuspended, refuseSuspended } from "./services/suspension";
import { createCounter } from "./rateLimit";
import { SUDO_REQUIRED } from "../shared/sudo";
import { fail } from "./errors";
import { activityChannel } from "./services/activity";
import { audienceOf, withAudience, type StorageAudience } from "./services/storagePurpose";
import { V1_PREFIX, viaV1 } from "./apiV1";

/** Paths where better-auth re-issues the session cookie of a session that already started (daily refresh, account edits) */
const SESSION_REISSUE_PATHS = new Set(["/get-session", "/update-session", "/update-user", "/change-password", "/change-email"]);

/** The look-hint cookie's value for an account (shared/lookHint.ts): its theme and mode, if it has a look yet */
async function lookHintOf(userId: string): Promise<string | null> {
  const [row] = await db.select({ prefs: users.prefs }).from(users).where(eq(users.id, userId));
  return row ? lookHintValue(prefsOf(row.prefs).appearance) : null;
}

/** "Last used today" in Settings › Account › Passkeys: one more field on Better Auth's passkey model, so its list returns it. */
const passkeyLastUsed = {
  id: "passkey-last-used",
  schema: { passkey: { fields: { lastUsedAt: { type: "date", required: false, input: false } } } },
} satisfies BetterAuthPlugin;

/**
 * Better Auth's passkey routes that change how the account logs in: registered accounts only (a guest has no
 * account to log back into), in sudo mode (services/sudo.ts). A registration's verify step needs the
 * challenge these options set, bound to the same session.
 */
const PASSKEY_CHANGES = ["/passkey/generate-register-options", "/passkey/delete-passkey"];

/**
 * Log-ins per account, on top of the per-address limits in rateLimit.ts: at most SIGN_IN_TRIES
 * password log-ins for one email address in the window, counted before the password is checked and cleared by
 * any log-in to the account (password or passkey) or a password reset. No lockout: a passkey and the reset
 * link still work, and the count starts again when the window ends. Unknown addresses count the same way, so
 * the answer doesn't tell whether an account exists.
 */
export const SIGN_IN_TRIES = { max: 10, windowMinutes: 15 };
const signInTries = (email: string) => `sign-in-tries:${email.trim().toLowerCase()}`;
/** Reset, confirmation and login-link emails per recipient address and hour, wherever they're asked for from. */
const EMAILS_PER_ADDRESS = 5;
const authEmails = createCounter({ limit: EMAILS_PER_ADDRESS, windowMs: 3600_000 });
const EMAIL_SENDERS = ["/request-password-reset", "/send-verification-email", "/sign-in/magic-link"];
const tooMany = (message: string, seconds: number) => new APIError("TOO_MANY_REQUESTS", { message }, { "Retry-After": String(seconds) });

/** /verify-email, keeping the asking page's `next` when it is a path in this app ("/i/abc", not "//evil.test"). */
export function verifyLanding(asked: string | null): string {
  const landing = new URL(`${env.APP_URL}/verify-email`);
  let next: string | null = null;
  try { next = asked ? new URL(asked, env.APP_URL).searchParams.get("next") : null; } catch { next = null; }
  if (next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\")) landing.searchParams.set("next", next);
  return landing.toString();
}

export const auth = betterAuth({
  // The whole address: Better Auth leaves `basePath` out when its baseURL has a path.
  baseURL: `${env.APP_URL}/api/auth`,
  basePath: `${BASE_PATH}/api/auth`,
  advanced: { defaultCookieAttributes: { path: COOKIE_PATH } },
  secret: env.BETTER_AUTH_SECRET,
  // Throttling is rateLimit.ts's (one rule for the client address, trusted proxies included) and the per-account
  // counts in the hooks below; Better Auth's own limiter would read X-Forwarded-For as sent, so it stays off.
  rateLimit: { enabled: false },
  // Vite moves to the next port when 5173 is taken; in development any loopback port may call the API.
  trustedOrigins: [new URL(env.APP_URL).origin, ...(DEV ? [`http://localhost:${env.PORT}`, "http://localhost:*", "http://127.0.0.1:*"] : [])],
  database: drizzleAdapter(db, { provider: "pg", schema: { user: users, session: sessions, account: accounts, verification: verifications, passkey: passkeys } }),
  // GitHub and Google: none registered for now, see socialSignIn.ts.
  socialProviders: socialProvidersFor(env),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 10,
    resetPasswordTokenExpiresIn: RESET_LINK_MINUTES * 60,
    // The link opens /reset?token=… (or ?error=INVALID_TOKEN once used or expired); ResetScreen finishes there.
    // A suspended account gets no email, and the answer stays the same, so it doesn't tell the account's state.
    sendResetPassword: async ({ user, url }) => {
      if (await isSuspended(user.id)) return;
      await sendEmail({ to: user.email, ...passwordResetEmail({ email: user.email, url }) });
    },
    // A new password ends the log-in throttle for the account.
    onPasswordReset: async ({ user }) => clearAttempts(signInTries(user.email)),
  },
  emailVerification: {
    sendOnSignUp: true,
    expiresIn: EMAIL_LINK_HOURS * 3600,
    sendVerificationEmail: async ({ user, url, token }, request) => {
      if ((user as { isAnonymous?: boolean | null }).isAnonymous) return;
      // A change of address (services/emailChange.ts): `user.email` is already the new address here.
      const claims = emailLinkClaims(token);
      if (claims?.updateTo && claims.email) return sendEmail({ to: user.email, ...changeEmailEmail({ oldEmail: claims.email, newEmail: user.email, url }) });
      // Every confirmation link lands on /verify-email, whatever the asking page passed; only an in-app
      // `next` (e.g. the invite that asked for the confirmation) rides along for its Continue button.
      const link = new URL(url);
      link.searchParams.set("callbackURL", verifyLanding(link.searchParams.get("callbackURL")));
      const send = sendEmail({ to: user.email, ...verifyEmailEmail({ email: user.email, url: link.toString() }) });
      // A sign-up never fails over its welcome email: Settings › Notifications can send it again.
      if (request && new URL(request.url).pathname.endsWith("/sign-up/email")) await send.catch((error: unknown) => console.error("The confirmation email after sign-up wasn't sent", error));
      else await send;
    },
  },
  plugins: [passkey({
    // The relying party is the app's own address (APP_URL): a passkey made for localhost works on localhost only.
    rpID: new URL(env.APP_URL).hostname,
    rpName: "Todoi",
    origin: new URL(env.APP_URL).origin,
    // Sudo mode (hooks.before) replaces the plugin's own "fresh session" rule (a log-in under a day old).
    // Without it the registration still belongs to the session that asked for the options.
    registration: { requireSession: false },
    authentication: {
      afterVerification: async ({ clientData }) => {
        await db.update(passkeys).set({ lastUsedAt: new Date() }).where(eq(passkeys.credentialID, String(clientData.id)));
      },
    },
  }), passkeyLastUsed, magicLink({
    // Log in only (services/loginLinks.ts): a new account still starts on the sign-up page.
    disableSignUp: true,
    expiresIn: LOGIN_LINK_MINUTES * 60,
    storeToken: { type: "custom-hasher", hash: async (token) => hashLoginToken(token) },
    sendMagicLink: async ({ email, token }, ctx) => {
      const account = await loginLinkAccount(email);
      if (!account) return;
      const callbackURL = typeof ctx?.body?.callbackURL === "string" ? ctx.body.callbackURL : undefined;
      // A send that fails says why on the log-in card (Better Auth would answer a bare 500).
      await sendEmail({ to: account.email, ...loginLinkEmail({ email: account.email, url: loginLinkUrl(token, callbackURL) }) }).catch((error: unknown) => {
        if (error instanceof EmailNotSent) throw new APIError("BAD_GATEWAY", { message: `Couldn't send the login link: ${error.message}. Try again, or log in with your password.` });
        throw error;
      });
    },
  }), anonymous({
    generateName: () => "Guest",
    onLinkAccount: async ({ anonymousUser, newUser }) => {
      if (!newUser.user.isAnonymous && anonymousUser.user.id !== newUser.user.id) {
        await transferGuestWorkspace(anonymousUser.user.id, newUser.user.id);
      }
    },
  })],
  databaseHooks: { user: {
    // A guest starts with an empty project, which signing up keeps. An invite-only server makes no guests,
    // so each new account starts with the starter "Project" and its tips instead (services/starter.ts).
    create: { after: async (user) => {
      await db.update(users).set({ prefs: { offerAppearance: true } }).where(eq(users.id, user.id));
      if (user.isAnonymous) await createGuestWorkspace(user.id);
      else if (env.SIGN_UP === "invite") await createStarterWorkspace(user.id);
    } },
    // A change-of-address link was opened: clear the pending change and count the new address as confirmed.
    update: { after: async (user) => settleEmailChange(user) },
  }, session: {
    // Every way in (password, passkey, GitHub or Google) makes a session here, after the credential checked out: a
    // suspended account is told so (services/suspension.ts), and the right password doesn't count as a failed attempt.
    create: { before: async (session) => {
      const [owner] = await db.select({ email: users.email, suspendedAt: users.suspendedAt }).from(users).where(eq(users.id, session.userId));
      if (!owner?.suspendedAt) return;
      await clearAttempts(signInTries(owner.email));
      throw new APIError("FORBIDDEN", { message: SUSPENDED_MESSAGE, code: ACCOUNT_SUSPENDED });
    } },
  } },
  // A change of address needs sudo mode (POST /api/me/email-change checks it, then calls changeEmail on
  // the server), so the endpoint isn't reachable from the browser directly.
  disabledPaths: ["/change-email"],
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      const email = typeof ctx.body?.email === "string" ? ctx.body.email : null;
      if (env.SIGN_UP === "closed" && ctx.path === "/sign-up/email") throw new APIError("FORBIDDEN", { message: SIGN_UP_CLOSED_MESSAGE, code: SIGN_UP_CLOSED });
      // No accounts on throwaway addresses (services/disposableEmail.ts): a new account, or an existing one moving to one.
      // The address check comes before the invite check, so a tester on such an address learns the real reason.
      const newAddress = ctx.path === "/sign-up/email" ? email : ctx.path === "/change-email" && typeof ctx.body?.newEmail === "string" ? ctx.body.newEmail : null;
      if (newAddress && isDisposableAddress(newAddress, { block: env.DISPOSABLE_EMAIL_DOMAINS, allow: env.DISPOSABLE_EMAIL_ALLOW })) {
        console.warn(JSON.stringify({ level: "warn", at: new Date().toISOString(), event: "disposable-email-refused", path: ctx.path, domain: newAddress.slice(newAddress.lastIndexOf("@") + 1).toLowerCase() }));
        throw new APIError("FORBIDDEN", { message: DISPOSABLE_EMAIL_MESSAGE, code: DISPOSABLE_EMAIL });
      }
      if (env.SIGN_UP === "invite") {
        if (ctx.path === "/sign-in/anonymous") throw new APIError("FORBIDDEN", { message: GUESTS_OFF_MESSAGE, code: INVITE_ONLY });
        if (ctx.path === "/sign-up/email" && !(email && (await maySignUp(email, ctx.body?.callbackURL)))) throw new APIError("FORBIDDEN", { message: NOT_INVITED_MESSAGE, code: INVITE_ONLY });
      }
      if (ctx.path === "/sign-in/email" && email) {
        const reserved = await reserveAttempt(signInTries(email), SIGN_IN_TRIES);
        if ("retryAt" in reserved) {
          const { seconds, words } = retryIn(reserved.retryAt);
          console.warn(JSON.stringify({ level: "warn", at: new Date().toISOString(), event: "sign-in-throttled", path: ctx.path, retryAt: reserved.retryAt.toISOString() }));
          throw tooMany(`Too many log-in attempts for this account. ${words} You can also reset your password or log in with a passkey.`, seconds);
        }
        return;
      }
      if (EMAIL_SENDERS.includes(ctx.path) && email && env.RATE_LIMIT) {
        const hit = authEmails.hit(email.trim().toLowerCase());
        if (!hit.allowed) throw tooMany("We've sent several emails to this address in the last hour. Check your inbox and spam folder, or try again later.", Math.ceil((hit.resetAt - Date.now()) / 1000));
        return;
      }
      if (PASSKEY_CHANGES.includes(ctx.path)) {
        const session = await getSessionFromCtx(ctx);
        if (!session) throw new APIError("UNAUTHORIZED", { message: "Log in to manage your passkeys" });
        if (session.user.isAnonymous) throw new APIError("FORBIDDEN", { message: "Create an account to add a passkey" });
        if (!(await sudoUntil(session.session.id))) throw new APIError("FORBIDDEN", { message: "Confirm it's you to continue", code: SUDO_REQUIRED });
        return;
      }
      // A login link for an address nobody confirmed yet: its other ways in go first (services/loginLinks.ts).
      if (ctx.path === "/magic-link/verify") {
        if (typeof ctx.query?.token !== "string") return;
        if (await linkForSuspended(ctx.query.token)) throw new APIError("FORBIDDEN", { message: SUSPENDED_MESSAGE, code: ACCOUNT_SUSPENDED });
        await dropUnprovenAccess(ctx.query.token);
        return;
      }
      if (ctx.path !== "/verify-email") return;
      const claims = emailLinkClaims(typeof ctx.query?.token === "string" ? ctx.query.token : undefined);
      if (!claims?.updateTo) return;
      // A change cancelled or replaced since the link was sent, or an address someone took meanwhile.
      const refusal = await refusedChange(claims);
      if (refusal) throw ctx.redirect(confirmEmailChangeUrl(claims.updateTo, refusal));
    }),
    // A passkey log-in from a browser already signed in to the same account is the passkey way to confirm
    // it's them (sudo mode): it replaces that browser's session, so Devices doesn't list this browser twice,
    // and the new session counts as confirmed. A log-in from the log-in page (no session, a guest's, or an
    // expired one) is only a log-in and confirms nothing.
    after: createAuthMiddleware(async (ctx) => {
      // A log-in that worked, either way, starts the account's count again.
      if ((ctx.path === "/sign-in/email" || ctx.path === "/passkey/verify-authentication" || ctx.path === "/magic-link/verify") && ctx.context.newSession) await clearAttempts(signInTries(ctx.context.newSession.user.email));
      // The account's look for the first page after a log-in or sign-up, whichever way the session started
      // (shared/lookHint.ts); a guest's session or a log-out leaves none behind. A session refreshed or
      // re-issued for an account edit is no new start, so it sets nothing (and costs no prefs read).
      if ((ctx.context.newSession && !SESSION_REISSUE_PATHS.has(ctx.path)) || ctx.path === "/sign-out") {
        const user = ctx.context.newSession?.user;
        const look = user && !user.isAnonymous ? await lookHintOf(user.id) : null;
        if (look) ctx.setCookie(LOOK_COOKIE, look, { path: COOKIE_PATH, maxAge: LOOK_COOKIE_MAX_AGE, sameSite: "Lax", secure: env.APP_URL.startsWith("https:"), httpOnly: false });
        else if (lookHintIn(ctx.headers?.get("cookie"))) ctx.setCookie(LOOK_COOKIE, "", { path: COOKIE_PATH, maxAge: 0 });
      }
      if (ctx.path !== "/passkey/verify-authentication") return;
      const fresh = ctx.context.newSession;
      const replaced = await ctx.getSignedCookie(ctx.context.authCookies.sessionToken.name, ctx.context.secret);
      if (!fresh || !replaced || replaced === fresh.session.token) return;
      const [old] = await db.delete(sessions).where(and(eq(sessions.token, replaced), eq(sessions.userId, fresh.user.id))).returning({ expiresAt: sessions.expiresAt });
      if (old && old.expiresAt > new Date()) await confirmSession(fresh.session);
    }),
  },
  user: {
    additionalFields: { nickname: { type: "string", required: false }, avatarColor: { type: "string", required: false } },
    changeEmail: { enabled: true },
  },
  session: { cookieCache: { enabled: true, maxAge: 60 } },
});

export const DEV_PASSWORD = DEV_USER.password;

export interface Viewer {
  userId: string;
  name: string;
  email: string;
  inboxListId: string;
  isAnonymous: boolean;
  /** Set when an API token signed the request: what that token may reach (shared/apiTokens.ts, access.ts) */
  grant?: TokenGrant;
}

export interface TokenGrant {
  access: TokenAccess;
  /** null = every project the owner is in, and their Inbox */
  projectIds: string[] | null;
}

const VIEWER = "viewer";

/** Each user has one Inbox list (kind inbox); created on first sight. */
export async function inboxFor(userId: string): Promise<string> {
  const [row] = await db.select({ id: lists.id }).from(lists).where(and(eq(lists.kind, "inbox"), eq(lists.userId, userId)));
  if (row) return row.id;
  // A deleted account has no Inbox and never gets one back: another device's cached session (Better Auth's
  // 60-second cookie cache) ends here instead of writing into a removed account.
  const [owner] = await db.select({ email: users.email }).from(users).where(eq(users.id, userId));
  if (!owner || isDeletedAddress(owner.email)) throw new HTTPException(401, { message: "Log in to continue" });
  const id = nanoid();
  const [inserted] = await db.insert(lists).values({ id, kind: "inbox", userId, name: "Inbox", position: 0 }).onConflictDoNothing().returning({ id: lists.id });
  if (inserted) return inserted.id;
  // Another request may have created the Inbox while this one was resolving its session.
  const [created] = await db.select({ id: lists.id }).from(lists).where(and(eq(lists.kind, "inbox"), eq(lists.userId, userId)));
  return created!.id;
}

/**
 * A session's Inbox and whether the account is suspended (services/suspension.ts), in the one query each request
 * already made for the Inbox. No row: inboxFor makes the Inbox, or refuses a deleted account.
 */
async function homeOf(userId: string): Promise<{ inboxListId: string; suspended: boolean; audience: StorageAudience }> {
  const [row] = await db.select({ inbox: lists.id, suspendedAt: users.suspendedAt, isAnonymous: users.isAnonymous, emailVerified: users.emailVerified }).from(users).leftJoin(lists, and(eq(lists.userId, users.id), eq(lists.kind, "inbox"))).where(eq(users.id, userId)).limit(1);
  const audience = audienceOf(row);
  if (row?.suspendedAt) return { inboxListId: row.inbox ?? "", suspended: true, audience };
  return { inboxListId: row?.inbox ?? (await inboxFor(userId)), suspended: false, audience };
}

/** Resolves the session once per request; workspaceAccess checks resource permissions afterward. */
export const hashToken = (secret: string) => createHash("sha256").update(secret).digest("hex");

const LAST_USED_GRANULARITY = 60_000;

/** Why a token that was sent doesn't work: it is shown to whoever holds the token, so it may say revoked or expired. */
const day = (on: Date) => on.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
export const DEAD_TOKEN = {
  unknown: "This API token isn't valid. Check that you copied all of it, or create a new one in Account › API tokens.",
  revoked: "This API token was revoked. Create a new one in Account › API tokens.",
  expired: (on: Date) => `This API token expired on ${day(on)}. Create a new one in Account › API tokens.`,
};

/** `Authorization: Bearer tdi_…` acts as the token's owner; a token that doesn't work says why. */
async function viewerFromBearer(header: string | undefined): Promise<(Viewer & { tokenId: string; grant: TokenGrant; audience: StorageAudience }) | { dead: string; known?: true } | { suspended: true } | null> {
  if (!/^Bearer\s/i.test(header ?? "")) return null;
  const m = /^Bearer\s+(tdi_[A-Za-z0-9_-]+)$/i.exec(header!.trim());
  if (!m) return { dead: DEAD_TOKEN.unknown };
  const [row] = await db.select({ token: apiTokens, user: users }).from(apiTokens).innerJoin(users, eq(users.id, apiTokens.userId)).where(eq(apiTokens.hash, hashToken(m[1]!)));
  const now = new Date();
  if (!row) return { dead: DEAD_TOKEN.unknown };
  // A token todoi issued that ended isn't a guess (rateLimit.ts counts guesses)
  if (row.token.revokedAt) return { dead: DEAD_TOKEN.revoked, known: true };
  if (row.token.expiresAt < now) return { dead: DEAD_TOKEN.expired(row.token.expiresAt), known: true };
  if (row.user.suspendedAt) return { suspended: true };
  // "Last used" is informational: refresh it at most once a minute, off the request path.
  if (!row.token.lastUsedAt || now.getTime() - row.token.lastUsedAt.getTime() > LAST_USED_GRANULARITY) {
    void db.update(apiTokens).set({ lastUsedAt: now }).where(eq(apiTokens.id, row.token.id)).catch(() => undefined);
  }
  return { userId: row.user.id, name: row.user.name, email: row.user.email, inboxListId: await inboxFor(row.user.id), isAnonymous: row.user.isAnonymous, grant: { access: row.token.access, projectIds: row.token.projectIds }, tokenId: row.token.id, audience: audienceOf(row.user) };
}

export const authMiddleware: MiddlewareHandler = async (c, next) => {
  // API tokens work on the versioned API only (apiV1.ts): the unversioned /api is the app's own.
  const authorization = c.req.header("authorization");
  if (/^Bearer\s/i.test(authorization ?? "") && !viaV1(c)) return fail(c, 401, `API tokens work on ${V1_PREFIX}, e.g. ${V1_PREFIX}/groups. See ${docsUrl("api")}`);
  const bearer = await viewerFromBearer(authorization);
  if (bearer && "dead" in bearer) {
    if (bearer.known) c.set("tokenKnown", true);
    // A token that was sent and doesn't work is refused, even beside a session cookie: the caller meant the token.
    c.header("WWW-Authenticate", 'Bearer realm="todoi", error="invalid_token"');
    return fail(c, 401, bearer.dead);
  }
  if (bearer && "suspended" in bearer) return refuseSuspended(c);
  if (bearer) {
    const { tokenId, audience, ...viewer } = bearer;
    c.set(VIEWER, viewer);
    // Which token answered (rateLimit.ts counts the ones that don't).
    c.set("tokenId", tokenId);
    if (viewer.grant.access === "read" && c.req.method !== "GET" && c.req.method !== "HEAD") return fail(c, 403, READ_ONLY_TOKEN);
    return withAudience(audience, () => activityChannel.run("API", next));
  }
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  if (session) {
    const u = session.user;
    const home = await homeOf(u.id);
    // The session may come from Better Auth's cookie cache (a minute) after a suspension ended it.
    if (home.suspended) return refuseSuspended(c);
    c.set(VIEWER, { userId: u.id, name: u.name, email: u.email, inboxListId: home.inboxListId, isAnonymous: !!u.isAnonymous } satisfies Viewer);
    // This browser has a workspace, an account's or a guest's (shared/homeHint.ts).
    // Set by the server so it outlives the session cookie everywhere (Safari keeps a script's cookie 7 days),
    // unless this browser turned it off (Settings › Cookies).
    const kind: HomeKind = u.isAnonymous ? "guest" : "account";
    const cookies = c.req.header("cookie");
    if (homeKindIn(cookies) !== kind && cookiePrefsIn(cookies).home) setCookie(c, HOME_COOKIE, kind, { path: COOKIE_PATH, maxAge: HOME_COOKIE_MAX_AGE, sameSite: "Lax", secure: env.APP_URL.startsWith("https:") });
    return withAudience(home.audience, next);
  }
  c.set(VIEWER, null);
  if (c.req.method === "GET") return withAudience("guest", next);
  return fail(c, 401, signInMessage(c));
};

export function maybeViewer(c: Context): Viewer | null {
  return (c.get(VIEWER) as Viewer | null | undefined) ?? null;
}
/** What a request without a session or token is told: API v1 is called with a token, the app is logged in to. */
const signInMessage = (c: Context) => (viaV1(c) ? "Create a token in Account › API tokens and send it as Authorization: Bearer tdi_…" : "Log in to continue");

/** A write refused to a read-only token */
const READ_ONLY_TOKEN = "This API token can only read. To change things, create a token with Read and write access.";

export function viewerOf(c: Context): Viewer {
  const v = maybeViewer(c);
  if (!v) {
    if (viaV1(c)) c.header("WWW-Authenticate", 'Bearer realm="todoi"');
    throw new HTTPException(401, { message: signInMessage(c) });
  }
  return v;
}
