// SignInPage — one card, email + password with "Log in", then under an "or" rule "Log in with a passkey",
// "Email me a login link" (sends a one-time link to the typed address; the card then says to check the inbox)
// and the provider buttons (Continue with GitHub · Google; AuthProviders), for the providers switched on;
// `context` says why the person is here. With passkeys offered, the email field also takes the browser's
// passkey autofill (`autocomplete="username webauthn"`; the screen starts WebAuthn conditional mediation).
// Someone already logged in (an old bookmark to /login) sees who, with Open todoi first and a way to switch.
// Spec: DESIGN.md › Sign-in.
import { useRef, useState } from "react";

import { linkSpan, LOGIN_LINK_MINUTES } from "../../../shared/accountLinks";
import type { SocialProvider, SocialProviderId } from "../../../shared/socialSignIn";

import { validEmail } from "../core/text";
import { Avatar } from "../core/Avatar";
import { Button } from "../core/Button";
import { AuthError, AuthFieldError, AuthLink, AuthProviders, AuthShell, AuthState, emailProblem } from "./AuthShell";

export interface SignInPageProps {
  context?: string;
  defaultEmail?: string;
  onSignIn: (v: { email: string; password: string }) => void;
  /** Offers "Log in with a passkey" (the browser's own prompt does the work) */
  onPasskey?: () => void;
  /** The passkey prompt is up: "Waiting for your device…" */
  passkeyBusy?: boolean;
  /** Offers "Email me a login link": receives the typed address (checked like Log in's) */
  onEmailLink?: (email: string) => void;
  /** The login link is on its way: "Sending link…" */
  linkBusy?: boolean;
  /** The link was asked for: the card turns into "Check your inbox" for this address */
  linkSentTo?: string | null;
  /** "Back to log in" from the sent card */
  onLinkBack?: () => void;
  /** Social sign-in buttons, after the passkey; an unavailable provider shows disabled with why */
  providers?: readonly SocialProvider[];
  onProvider?: (id: SocialProviderId) => void;
  onForgotPassword?: (email: string) => void;
  onCreateAccount?: () => void;
  error?: string | null;
  busy?: boolean;
  /** Already logged in: the card names the account and offers Open todoi instead of the form */
  signedInAs?: { name: string; email: string; color?: string };
  onContinue?: () => void;
  /** "Log in as someone else": logs out, then the form shows */
  onSwitchAccount?: () => void;
}

export function SignInPage(props: SignInPageProps) {
  const { signedInAs, onContinue, onSwitchAccount, linkSentTo, onEmailLink, onLinkBack, linkBusy, error } = props;
  if (linkSentTo && onEmailLink)
    return (
      <AuthShell>
        <AuthState icon="mail" title="Check your inbox">
          If <b>{linkSentTo}</b> has a Todoi account, a login link is on its way. It works once and expires in {linkSpan(LOGIN_LINK_MINUTES)}.
        </AuthState>
        <AuthError error={error} />
        <div className="td-auth-stack">
          <Button variant="outline" size="lg" disabled={linkBusy} onClick={() => onEmailLink(linkSentTo)}>
            {linkBusy ? "Sending link…" : "Send it again"}
          </Button>
        </div>
        {onLinkBack ? (
          <div className="td-auth-links is-center">
            <AuthLink label="Back to log in" onClick={onLinkBack} />
          </div>
        ) : null}
      </AuthShell>
    );
  if (signedInAs && onContinue)
    return (
      <AuthShell>
        <h1 className="td-auth-title">You're already logged in</h1>
        <div className="td-auth-who">
          <Avatar name={signedInAs.name} color={signedInAs.color} size={28} decorative />
          <span className="td-auth-who-text">
            <b>{signedInAs.name}</b>
            <span>{signedInAs.email}</span>
          </span>
        </div>
        <div className="td-auth-stack">
          <Button variant="primary" size="lg" onClick={onContinue} autoFocus>
            Open Todoi
          </Button>
        </div>
        {onSwitchAccount ? (
          <div className="td-auth-links is-center">
            <AuthLink label="Log in as someone else" onClick={onSwitchAccount} />
          </div>
        ) : null}
      </AuthShell>
    );
  return <SignInForm {...props} />;
}

function SignInForm({ context, defaultEmail = "", onSignIn, onPasskey, passkeyBusy = false, onEmailLink, linkBusy = false, providers = [], onProvider, onForgotPassword, onCreateAccount, error, busy }: SignInPageProps) {
  const [email, setEmail] = useState(defaultEmail);
  const [pw, setPw] = useState("");
  const validMail = validEmail(email);
  // Log in stays enabled: a submit with something missing says what, under the field, and focuses it.
  const [tried, setTried] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const pwRef = useRef<HTMLInputElement>(null);
  // Which submit was tried: a login link needs only the email, so it never asks for the password.
  const [triedLink, setTriedLink] = useState(false);
  const emailError = (tried || triedLink) && !validMail ? emailProblem(email) : null;
  const pwError = tried && !pw ? "Enter your password" : null;
  const busyAny = busy || passkeyBusy || linkBusy;
  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    setTried(true);
    if (!validMail) return emailRef.current?.focus();
    if (!pw) return pwRef.current?.focus();
    onSignIn({ email: email.trim(), password: pw });
  };
  const emailLink = () => {
    if (busyAny || !onEmailLink) return;
    setTried(false);
    setTriedLink(true);
    if (!validMail) return emailRef.current?.focus();
    onEmailLink(email.trim());
  };
  return (
    <AuthShell>
      <h1 className="td-auth-title">Log in</h1>
      {context ? <p className="td-auth-sub">{context}</p> : null}
      <form className="td-auth-form" onSubmit={submit} noValidate>
        <div className="td-auth-field">
          <label className="td-auth-label" htmlFor="td-signin-email">
            Email
          </label>
          <input ref={emailRef} id="td-signin-email" className="td-field" type="email" autoComplete={onPasskey ? "username webauthn" : "email"} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" autoFocus={!defaultEmail} aria-invalid={!!emailError || undefined} aria-describedby={emailError ? "td-signin-email-error" : undefined} />
          <AuthFieldError id="td-signin-email-error" message={emailError} />
        </div>
        <div className="td-auth-field">
          <label className="td-auth-label" htmlFor="td-signin-pw">
            Password
          </label>
          <input ref={pwRef} id="td-signin-pw" className="td-field" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus={!!defaultEmail} aria-invalid={!!pwError || undefined} aria-describedby={pwError ? "td-signin-pw-error" : undefined} />
          <AuthFieldError id="td-signin-pw-error" message={pwError} />
          {onForgotPassword ? <AuthLink label="Forgot password?" onClick={() => onForgotPassword(email.trim())} /> : null}
        </div>
        <AuthError error={error} />
        <div className="td-auth-stack is-tight">
          <Button type="submit" variant="primary" size="lg" disabled={busy || linkBusy}>
            {busy ? "Logging in…" : "Log in"}
          </Button>
        </div>
      </form>
      {onPasskey || onEmailLink || providers.length ? (
        <>
          <div className="td-auth-or">or</div>
          <div className="td-auth-stack">
            {onPasskey ? (
              <Button variant="outline" size="lg" icon="key-round" disabled={busyAny} onClick={onPasskey}>
                {passkeyBusy ? "Waiting for your device…" : "Log in with a passkey"}
              </Button>
            ) : null}
            {onEmailLink ? (
              <Button variant="outline" size="lg" icon="mail" disabled={busyAny} onClick={emailLink}>
                {linkBusy ? "Sending link…" : "Email me a login link"}
              </Button>
            ) : null}
            <AuthProviders providers={providers} onPick={onProvider} disabled={busyAny} />
          </div>
        </>
      ) : null}
      {onCreateAccount ? (
        <div className="td-auth-links is-center">
          New here? <AuthLink label="Create an account" onClick={onCreateAccount} />
        </div>
      ) : null}
    </AuthShell>
  );
}
