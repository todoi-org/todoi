// The auth pages on Better Auth: log in (password, passkey or an emailed login link; GitHub and Google once switched on in
// shared/socialSignIn.ts), create an account, reset a password (request and the emailed
// link's landing), the login link's landing, confirm an email address or a change of address, the invite landing, the page
// after an account is deleted, and a suspended account's page.
import { apiFetch, atBase } from "../../basePath";
import { innerPath } from "../../../shared/innerPath";
import { getRouteApi, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { ACCOUNT_SUSPENDED, SUSPENDED_MESSAGE } from "../../../shared/accountLinks";
import { SOCIAL_PROVIDERS, type SocialProviderId } from "../../../shared/socialSignIn";
import type { Prefs } from "../../../shared/prefs";
import { authClient, emailUnconfirmed, forgetBrowserSession, markSignUpNotice, sendEmailConfirmation, sessionUser, signUpClosed, syncGuestBeforeAuth, verifyCallback } from "../../auth";
import { openSyncOwner, useSyncState } from "../../data/sync";
import { cacheAppearanceForLoad } from "../appearanceSync";
import { passkeyAutofillAvailable, passkeyFailure, passkeysSupported } from "../passkeys";
import { api, ApiError, errorMessage, explain, unwrap, type InviteDetail } from "../../data/api";
import { InvitePage, type InviteState, type InviteStatus } from "../../design/auth/InvitePage";
import { LoginLinkPage } from "../../design/auth/LoginLinkPage";
import { ResetPasswordPage, type ResetStage } from "../../design/auth/ResetPasswordPage";
import { SignInPage } from "../../design/auth/SignInPage";
import { SuspendedPage } from "../../design/auth/SuspendedPage";
import { SignUpPage } from "../../design/auth/SignUpPage";
import { VerifyEmailPage } from "../../design/auth/VerifyEmailPage";
import { ConfirmEmailChangePage } from "../../design/auth/ConfirmEmailChangePage";
import { AccountDeletedPage } from "../../design/settings/DeleteAccountDialog";
import { AuthLink, AuthShell, AuthState } from "../../design/auth/AuthShell";
import type { IconName } from "../../design/core/Icon";
import { ViewSkeleton } from "../../design/core/Skeleton";
import { avatarColorVar } from "../items";
import { useCurrentUser } from "../session";
import { markLanding, useOpenProject } from "../projectNav";
import { projectIconColorVar } from "../../design/board/listIcons";

const loginRoute = getRouteApi("/login");
const signupRoute = getRouteApi("/signup");
const inviteRoute = getRouteApi("/i/$code");
const resetRoute = getRouteApi("/reset");
const loginLinkRoute = getRouteApi("/login-link");
const verifyRoute = getRouteApi("/verify-email");
const confirmEmailRoute = getRouteApi("/confirm-email");
const deletedRoute = getRouteApi("/account-deleted");

const safeNext = (next: string | undefined) => innerPath(next, "/");

/**
 * Before a log-in continues with a page load: this device's workspace and look become the account's, so the load opens
 * straight into them. Otherwise the load first paints the guest's stored workspace in the guest's look, finds the
 * account's session and loads the page again, and the account's look lands last.
 * One request; if it fails, the load sorts it out as before (auth.ts › ensureBrowserSession).
 */
async function openAccountHere() {
  try {
    // From the server itself: the sync layer's copy of /api/me is the guest's.
    const r = await apiFetch("/api/me", { credentials: "same-origin" });
    if (!r.ok) return;
    const me = (await r.json()) as Record<string, unknown> & { prefs?: Prefs };
    const user = sessionUser({ user: me });
    if (!user || user.isAnonymous) return;
    if (me.prefs) cacheAppearanceForLoad(user.id, me.prefs.appearance);
    await openSyncOwner(user);
  } catch {
    // The page load checks the session itself.
  }
}

/** On to where a log-in or sign-up continues. The app sends the tab there itself, so a Project gone meanwhile passes on to home (projectNav.ts › markLanding). */
const continueTo = async (next: string | undefined) => {
  const to = safeNext(next);
  await openAccountHere();
  markLanding(to);
  window.location.assign(atBase(to));
};
/** The address carried between Log in and Reset in history state, so it never sits in the URL. */
const useCarriedEmail = () => useRouterState({ select: (s) => s.location.state.authEmail });
const carry = (email: string | undefined) => (s: { authEmail?: string }) => ({ ...s, authEmail: email || undefined });

/** Log in with a password; a guest's queued changes sync first (they move to the account). Null, or why not. */
async function signInWithPassword(email: string, password: string): Promise<string | null> {
  const syncError = await syncGuestBeforeAuth();
  if (syncError) return syncError;
  const r = await authClient.signIn.email({ email, password });
  if (r.error?.code === ACCOUNT_SUSPENDED) return SUSPENDED_MESSAGE;
  return r.error ? (r.error.message ?? "That email and password don't match.") : null;
}

/**
 * Log in with a passkey (a full log-in; there is no second step). `autoFill`: the browser offers the
 * account's passkeys in the email field's autofill and the promise waits until one is picked. Null, or why not.
 */
async function signInWithPasskey(autoFill: boolean): Promise<string | null> {
  const syncError = await syncGuestBeforeAuth();
  if (syncError) return syncError;
  const r = await authClient.signIn.passkey({ autoFill }).catch((err: unknown) => ({ error: { code: "", message: err instanceof Error ? err.message : String(err) } }));
  if (r.error && "code" in r.error && r.error.code === ACCOUNT_SUSPENDED) return SUSPENDED_MESSAGE;
  return r.error ? passkeyFailure(r.error, "login") : null;
}

/**
 * Log in or sign up with GitHub or Google: the browser leaves for the provider and comes back to `next` (or to
 * /login with ?error=… when it fails). Only for a provider switched on in shared/socialSignIn.ts. Null, or why not.
 */
async function signInWithProvider(provider: SocialProviderId, next: string | undefined): Promise<string | null> {
  const syncError = await syncGuestBeforeAuth();
  if (syncError) return syncError;
  markLanding(safeNext(next));
  const r = await authClient.signIn.social({ provider, callbackURL: atBase(safeNext(next)), errorCallbackURL: atBase("/login") });
  return r.error ? (r.error.message ?? "Couldn't reach the provider. Try again, or log in with your email.") : null;
}

/**
 * Email a login link to the address (server: services/loginLinks.ts). The server answers the same whether or not the
 * address has an account. The link comes back to `next`. Null, or why not.
 */
async function emailLoginLink(email: string, next: string | undefined): Promise<string | null> {
  const to = safeNext(next);
  const r = await authClient.signIn.magicLink({ email, ...(to !== "/" ? { callbackURL: to } : {}) });
  return r.error ? (r.error.message ?? "Couldn't send the link. Try again.") : null;
}

/**
 * Spend a login link's token: verify without a callbackURL, so a good link answers with the session (its cookie set)
 * and a used or expired one with Better Auth's redirect, read here as a refusal. One request per token, even when a
 * development render runs the page's effect twice. "in" when it logged in; "suspended" for a suspended account's link
 * (sent before the suspension: server/auth.ts refuses its session).
 */
type LinkSpent = "in" | "refused" | "suspended";
const spentLinks = new Map<string, Promise<LinkSpent>>();
function spendLoginLink(token: string): Promise<LinkSpent> {
  let spent = spentLinks.get(token);
  if (!spent) {
    spent = (async () => {
      // A guest's queued changes reach the server first: the log-in moves them to the account.
      if (await syncGuestBeforeAuth()) return "refused";
      const r = await apiFetch(`/api/auth/magic-link/verify?token=${encodeURIComponent(token)}`, { credentials: "same-origin", redirect: "manual" });
      if (r.ok) return "in";
      const body = r.status === 403 ? ((await r.json().catch(() => null)) as { code?: string } | null) : null;
      return body?.code === ACCOUNT_SUSPENDED ? "suspended" : "refused";
    })().catch((): LinkSpent => "refused");
    spentLinks.set(token, spent);
  }
  return spent;
}

/** The log-in and sign-up pages' provider buttons: a failure shows as the page's error line. */
const continueWith = (next: string | undefined, setError: (e: string | null) => void) => async (provider: SocialProviderId) => {
  setError(null);
  setError(await signInWithProvider(provider, next));
};

export function LoginScreen() {
  const { next, email: emailParam, error: refusedWith } = loginRoute.useSearch();
  const carried = useCarriedEmail();
  const email = emailParam ?? carried;
  const navigate = useNavigate();
  const { user } = useCurrentUser();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  // The account is suspended (the password, passkey, GitHub or Google was right): its page, with the way back to the form.
  const [suspended, setSuspended] = useState(refusedWith === ACCOUNT_SUSPENDED);
  const refused = (failed: string) => (failed === SUSPENDED_MESSAGE ? setSuspended(true) : setError(failed));
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkEmail, setLinkEmail] = useState("");
  const [linkSentTo, setLinkSentTo] = useState<string | null>(null);
  // Logged in and on the way out: the form stays as it is until the page loads, rather than turn into the
  // logged-in card for a moment once the session updates.
  const [leaving, setLeaving] = useState(false);
  const leave = () => {
    setLeaving(true);
    void continueTo(next);
  };
  // Passkey autofill: offered in the email field for as long as the page is open. A picked passkey logs in;
  // anything else (the button's own prompt replaces this one, the page closes) ends it quietly.
  useEffect(() => {
    let live = true;
    void passkeyAutofillAvailable().then(async (available) => {
      if (!available || !live) return;
      const failed = await signInWithPasskey(true);
      if (live && failed === SUSPENDED_MESSAGE) setSuspended(true);
      if (!live || failed) return;
      setLeaving(true);
      void continueTo(next);
    });
    return () => {
      live = false;
    };
  }, [next]);
  // An old bookmark to /login while logged in: name the account rather than show an empty form.
  const signedIn = user && !user.isAnonymous && !leaving ? user : null;
  if (suspended) return <SuspendedPage actionLabel="Back to log in" onAction={() => setSuspended(false)} />;
  return (
    <SignInPage
      signedInAs={signedIn ? { name: signedIn.name, email: signedIn.email, color: avatarColorVar(signedIn.avatarColor) } : undefined}
      onContinue={() => void continueTo(next)}
      onSwitchAccount={() => void authClient.signOut().then(() => forgetBrowserSession())}
      context={next && next !== "/" ? "Log in to continue where you left off." : undefined}
      defaultEmail={linkEmail || email || ""}
      error={error}
      busy={busy || (leaving && !passkeyBusy)}
      onPasskey={
        passkeysSupported()
          ? async () => {
              setPasskeyBusy(true);
              setError(null);
              const failed = await signInWithPasskey(false);
              if (failed) {
                setPasskeyBusy(false);
                refused(failed);
              } else leave();
            }
          : undefined
      }
      passkeyBusy={passkeyBusy}
      onEmailLink={async (e) => {
        setLinkEmail(e);
        setLinkBusy(true);
        setError(null);
        const failed = await emailLoginLink(e, next).catch(errorMessage);
        setLinkBusy(false);
        if (failed) setError(failed);
        else setLinkSentTo(e);
      }}
      linkBusy={linkBusy}
      linkSentTo={linkSentTo}
      onLinkBack={() => {
        setError(null);
        setLinkSentTo(null);
      }}
      providers={SOCIAL_PROVIDERS.filter((p) => p.available)}
      onProvider={continueWith(next, setError)}
      onSignIn={async ({ email: e, password }) => {
        setBusy(true);
        setError(null);
        const failed = await signInWithPassword(e, password).catch(errorMessage);
        setBusy(false);
        if (failed) refused(failed);
        else leave();
      }}
      onForgotPassword={(e) => navigate({ to: "/reset", search: {}, state: carry(e) })}
      onCreateAccount={signUpClosed ? undefined : () => navigate({ to: "/signup", search: { next, email: email ?? undefined } })}
    />
  );
}

export function SignupScreen() {
  const { next, email, invite } = signupRoute.useSearch();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const toLogin = (address?: string) => navigate({ to: "/login", search: { next }, state: carry(address ?? email) });
  // A link from before the form was switched off, or a typed address.
  if (signUpClosed)
    return (
      <AuthShell>
        <AuthState icon="ban" title="New accounts are closed for now">
          We'll open sign-up again later. Already have an account? <AuthLink label="Log in" onClick={() => toLogin()} />
        </AuthState>
      </AuthShell>
    );
  return (
    <SignUpPage
      context={invite ? "Create an account to accept the invite." : undefined}
      defaultEmail={email ?? ""}
      lockEmail={!!invite && !!email}
      error={error}
      busy={busy}
      onSignUp={async ({ name, email: e, password }) => {
        setBusy(true);
        setError(null);
        try {
          const syncError = await syncGuestBeforeAuth();
          if (syncError) return setError(syncError);
          // The confirmation email's link comes back to where the sign-up was headed.
          const r = await authClient.signUp.email({ name, email: e, password, callbackURL: verifyCallback(safeNext(next)) });
          if (r.error) setError(r.error.message ?? "Couldn't create the account.");
          else {
            markSignUpNotice(r.data?.user?.emailVerified);
            void continueTo(next);
          }
        } catch (err) {
          setError(errorMessage(err));
        } finally {
          setBusy(false);
        }
      }}
      onLogin={toLogin}
      providers={SOCIAL_PROVIDERS.filter((p) => p.available)}
      onProvider={continueWith(next, setError)}
    />
  );
}

/** /reset: the request card, and the emailed link's landing (?token=…, or ?error=INVALID_TOKEN once used or expired). */
export function ResetScreen() {
  const search = resetRoute.useSearch();
  const navigate = useNavigate();
  const carried = useCarriedEmail();
  const [stage, setStage] = useState<ResetStage>(search.token ? "new" : search.error ? "expired" : "request");
  const [email, setEmail] = useState(search.email ?? carried ?? "");
  // The emailed link carries only its token: ask whose it is, to name the account and log in after saving.
  const whose = useQuery({
    queryKey: ["reset-email", search.token],
    enabled: !!search.token && !search.email,
    retry: false,
    queryFn: () => api.api["password-reset"].email.$post({ json: { token: search.token ?? "" } }).then((r) => unwrap<{ email: string }>(r)),
  });
  const accountEmail = email || whose.data?.email || "";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const restart = () => {
    setError(null);
    setStage("request");
    void navigate({ to: "/reset", search: {}, state: carry(accountEmail), replace: true });
  };
  return (
    <ResetPasswordPage
      stage={stage}
      email={accountEmail}
      busy={busy}
      error={error}
      onSend={async (e) => {
        setBusy(true);
        setError(null);
        setEmail(e);
        // The link carries only its token; the new-password card asks the server whose it is (routes/passwordReset.ts).
        try {
          const r = await authClient.requestPasswordReset({ email: e, redirectTo: window.location.origin + atBase("/reset") });
          if (r.error) setError(r.error.message ?? "Couldn't send the link.");
          else setStage("sent");
        } catch (err) {
          setError(errorMessage(err));
        } finally {
          setBusy(false);
        }
      }}
      onSave={async ({ password, signOutOthers }) => {
        setBusy(true);
        setError(null);
        try {
          const r = await authClient.resetPassword({ newPassword: password, token: search.token ?? "" });
          if (r.error) {
            if (r.error.code === "INVALID_TOKEN") setStage("expired");
            else setError(r.error.message ?? "Couldn't save the password.");
            return;
          }
          if (!accountEmail) {
            await navigate({ to: "/login", search: {} });
            return;
          }
          const failed = await signInWithPassword(accountEmail, password).catch(errorMessage);
          if (failed) {
            await navigate({ to: "/login", search: {}, state: carry(accountEmail) });
            return;
          }
          if (signOutOthers) {
            const revoked = await authClient.revokeOtherSessions().catch(() => null);
            if (!revoked || revoked.error) setError("Password updated. Log out other devices from Account if needed.");
          }
          setStage("done");
        } catch (err) {
          setError(errorMessage(err));
        } finally {
          setBusy(false);
        }
      }}
      onRequestAgain={restart}
      onBackToLogin={(address) => navigate({ to: "/login", search: {}, state: carry(address || accountEmail) })}
      onContinue={() => void continueTo(undefined)}
    />
  );
}

/** /login-link: the emailed login link (?token=…, and `next` from the page that asked for it). */
export function LoginLinkScreen() {
  const { token, next } = loginLinkRoute.useSearch();
  const navigate = useNavigate();
  const [refused, setRefused] = useState<Exclude<LinkSpent, "in"> | null>(token ? null : "refused");
  useEffect(() => {
    if (!token) return;
    let live = true;
    void spendLoginLink(token).then((spent) => {
      if (!live) return;
      if (spent === "in") void continueTo(next);
      else setRefused(spent);
    });
    return () => {
      live = false;
    };
  }, [token, next]);
  const backToLogin = () => void navigate({ to: "/login", search: { next } });
  if (refused === "suspended") return <SuspendedPage actionLabel="Back to log in" onAction={backToLogin} />;
  return <LoginLinkPage stage={refused ? "expired" : "checking"} onBackToLogin={backToLogin} />;
}

/** /confirm-email: a change-of-address link (server: services/emailChange.ts). Expired also covers a change
 *  cancelled or replaced since, and an address someone else took meanwhile; INVALID_TOKEN is a used link. */
export function ConfirmEmailChangeScreen() {
  const { email, error } = confirmEmailRoute.useSearch();
  const navigate = useNavigate();
  return (
    <ConfirmEmailChangePage
      stage={!error ? "confirmed" : ["TOKEN_EXPIRED", "CHANGE_CANCELLED", "EMAIL_TAKEN"].includes(error) ? "expired" : "used"}
      email={email}
      // A full load: this browser's session now carries the new address.
      onContinue={() => window.location.assign(atBase("/"))}
      onOpenAccount={() => navigate({ to: "/account", search: { s: "signin" } })}
    />
  );
}

/** /account-deleted: the end of Account › Data › Delete account, signed out. */
/**
 * In place of the app once the server says this account is suspended (data/sync.ts › suspended): no toasts or retries.
 * Log out leaves this device's unsent changes in its storage, for a log-in here after the suspension is lifted.
 */
export function SuspendedScreen() {
  const unsent = useSyncState((s) => s.operations.length);
  const logOut = () =>
    void authClient
      .signOut()
      .catch(() => undefined)
      .then(() => {
        forgetBrowserSession();
        window.location.assign(atBase("/login"));
      });
  return <SuspendedPage actionLabel="Log out" onAction={logOut} unsent={unsent} />;
}

export function AccountDeletedScreen() {
  const { email } = deletedRoute.useSearch();
  const navigate = useNavigate();
  return <AccountDeletedPage email={email ?? "Your account"} onCreateAccount={signUpClosed ? undefined : () => navigate({ to: "/signup", search: {} })} />;
}

/** /verify-email: Better Auth confirmed the address and sent the person here (?error=… when it couldn't). */
export function VerifyEmailScreen() {
  const { error, next } = verifyRoute.useSearch();
  const { user } = useCurrentUser();
  const navigate = useNavigate();
  return (
    <VerifyEmailPage
      stage={!error ? "confirmed" : error === "TOKEN_EXPIRED" ? "expired" : "invalid"}
      email={user && !user.isAnonymous ? user.email : null}
      onContinue={() => void continueTo(next)}
      onOpenAccount={() => navigate({ to: "/account", search: { s: "signin" } })}
    />
  );
}

export function InviteScreen() {
  const { code } = inviteRoute.useParams();
  const { m } = inviteRoute.useSearch();
  // Back here after logging in or signing up, with the emailed link's proof kept (it confirms the address on Accept).
  const here = m ? `/i/${code}?m=${encodeURIComponent(m)}` : `/i/${code}`;
  const navigate = useNavigate();
  const openProject = useOpenProject();
  const { user } = useCurrentUser();
  // The emailed link's proof also lets the server say whether the invited address has an account yet.
  const invite = useQuery({ queryKey: ["invite", code, m], queryFn: () => api.api.invites[":code"].$get({ param: { code }, query: m ? { m } : {} }).then((r) => unwrap<InviteDetail>(r)) });
  const [accepted, setAccepted] = useState(false);
  // An invite sent to an address waits for that address to be confirmed: send the link, which comes back here.
  const confirmFirst = async (err: unknown): Promise<never> => {
    if (!emailUnconfirmed(err) || !user) return explain(err);
    const sent = await sendEmailConfirmation(user.email, here).then((r) => !r.error, () => false);
    throw new Error(sent ? `confirm your email address first. We sent a link to ${user.email}: open it to come back here and join.` : "confirm your email address first. Send the link from Settings › Notifications, then come back to this invite.");
  };
  if (invite.isError)
    return (
      <AuthShell>
        {invite.error instanceof ApiError && invite.error.status === 404 ? (
          <AuthState icon="ban" tone="danger" title="This invite link doesn't exist">
            Check the link you were sent, or ask for a new one.
          </AuthState>
        ) : (
          <AuthState icon="circle-alert" tone="danger" title="Couldn't load the invite">
            {errorMessage(invite.error)} <AuthLink label="Try again" onClick={() => void invite.refetch()} />
          </AuthState>
        )}
      </AuthShell>
    );
  if (!invite.data) return <ViewSkeleton view="inbox" />;
  const d = invite.data;
  const state: InviteState = accepted ? "accepted" : (d.state as InviteState);
  return (
    <InvitePage
      key={code}
      invite={{ project: { name: d.project.name, icon: d.project.icon as IconName | null, color: projectIconColorVar(d.project.color), description: d.project.description }, groupName: d.groupName, itemCount: d.itemCount, memberCount: d.memberCount, inviter: d.inviter, role: d.invite.role, email: d.invite.email, createdAt: d.invite.createdAt, acceptedAt: d.invite.acceptedAt, expiresAt: d.invite.expiresAt }}
      state={state}
      status={d.status as InviteStatus}
      viewer={d.viewer}
      signedIn={!!user && !user.isAnonymous}
      user={user && !user.isAnonymous ? { name: user.name, email: user.email, color: avatarColorVar(user.avatarColor) } : undefined}
      hasAccount={d.hasAccount}
      full={accepted ? null : d.full}
      onAccept={async () => {
        await api.api.invites[":code"].accept.$post({ param: { code }, query: m ? { m } : {} }).then((r) => unwrap(r)).catch(confirmFirst);
        setAccepted(true);
        // The page names the Project's members: count the one who just joined
        void invite.refetch();
      }}
      onDecline={() => navigate({ to: "/" })}
      onLogin={() => navigate({ to: "/login", search: { next: here, email: d.invite.email ?? undefined } })}
      onCreateAccount={signUpClosed ? undefined : () => navigate({ to: "/signup", search: { next: here, email: d.invite.email ?? undefined, invite: code } })}
      onSwitchAccount={() => void authClient.signOut().then(() => {
        forgetBrowserSession();
        return invite.refetch();
      })}
      onOpenProject={() => openProject(d.project.id)}
      requested={d.requested}
      onRequestInvite={() => api.api.invites[":code"].request.$post({ param: { code } }).then((r) => unwrap(r)).catch(confirmFirst)}
    />
  );
}
