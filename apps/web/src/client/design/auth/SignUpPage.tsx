// SignUpPage — "Create an account": Name · Email · Password and a primary Create account;
// under an "or" rule the provider buttons (AuthProviders), when a provider is switched on;
// "Log in" under the card. An invite locks the address it was sent to.
import { useRef, useState } from "react";

import type { SocialProvider, SocialProviderId } from "../../../shared/socialSignIn";

import { validEmail } from "../core/text";
import { Button } from "../core/Button";
import { AuthFieldError, AuthLink, AuthProviders, AuthShell, emailProblem, passwordTooShort } from "./AuthShell";
import { PasswordField } from "./PasswordField";

export interface SignUpPageProps {
  context?: string;
  defaultName?: string;
  defaultEmail?: string;
  lockEmail?: boolean;
  onSignUp: (v: { name: string; email: string; password: string }) => void;
  onLogin?: (email: string) => void;
  /** Social sign-up buttons under the form; an unavailable provider shows disabled with why */
  providers?: readonly SocialProvider[];
  onProvider?: (id: SocialProviderId) => void;
  error?: string | null;
  busy?: boolean;
  minLength?: number;
}

export function SignUpPage({ context, defaultName = "", defaultEmail = "", lockEmail = false, onSignUp, onLogin, providers = [], onProvider, error, busy, minLength = 10 }: SignUpPageProps) {
  const [name, setName] = useState(defaultName);
  const [email, setEmail] = useState(defaultEmail);
  const [pw, setPw] = useState("");
  const validMail = validEmail(email);
  // Create account stays enabled: a submit with something missing says what, under the field, and focuses it.
  const [tried, setTried] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const pwRef = useRef<HTMLInputElement>(null);
  const nameError = tried && !name.trim() ? "Enter your name" : null;
  const emailError = tried && !validMail ? emailProblem(email) : null;
  const pwError = tried && pw.length < minLength ? passwordTooShort(minLength) : null;
  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    setTried(true);
    if (!name.trim()) return nameRef.current?.focus();
    if (!validMail) return lockEmail ? undefined : emailRef.current?.focus();
    if (pw.length < minLength) return pwRef.current?.focus();
    onSignUp({ name: name.trim(), email: email.trim(), password: pw });
  };
  return (
    <AuthShell>
      <h1 className="td-auth-title">Create an account</h1>
      {context ? <p className="td-auth-sub">{context}</p> : null}
      <form className="td-auth-form" onSubmit={submit} noValidate>
        <div className="td-auth-field">
          <label className="td-auth-label" htmlFor="td-signup-name">
            Name
          </label>
          <input ref={nameRef} id="td-signup-name" className="td-field" type="text" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="How your team sees you" autoFocus={!defaultName} disabled={busy} aria-invalid={!!nameError || undefined} aria-describedby={nameError ? "td-signup-name-error" : undefined} />
          <AuthFieldError id="td-signup-name-error" message={nameError} />
        </div>
        <div className="td-auth-field">
          <label className="td-auth-label" htmlFor="td-signup-email">
            Email
          </label>
          <input ref={emailRef} id="td-signup-email" className="td-field" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" readOnly={lockEmail} aria-readonly={lockEmail || undefined} disabled={busy} aria-invalid={!!emailError || undefined} aria-describedby={emailError ? "td-signup-email-error" : undefined} />
          <AuthFieldError id="td-signup-email-error" message={emailError} />
        </div>
        <PasswordField value={pw} onChange={setPw} minLength={minLength} error={pwError ?? error} disabled={busy} inputRef={pwRef} />
        <div className="td-auth-stack is-tight">
          <Button type="submit" variant="primary" size="lg" disabled={busy}>
            {busy ? "Creating your account…" : "Create account"}
          </Button>
        </div>
      </form>
      {providers.length ? (
        <>
          <div className="td-auth-or">or</div>
          <div className="td-auth-stack">
            <AuthProviders providers={providers} onPick={onProvider} disabled={busy} />
          </div>
        </>
      ) : null}
      {onLogin ? (
        <div className="td-auth-links is-center">
          Already have an account? <AuthLink label="Log in" onClick={() => onLogin(email.trim())} />
        </div>
      ) : null}
    </AuthShell>
  );
}
