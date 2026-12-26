// ResetPasswordPage — both ends of the reset flow: "request" → "sent", and the link's landing
// "new" → "done" or "expired". Spec: DESIGN.md › Sign-in.
import { useRef, useState } from "react";

import { linkSpan, RESET_LINK_MINUTES } from "../../../shared/accountLinks";
import { validEmail } from "../core/text";
import { Button } from "../core/Button";
import { Checkbox } from "../core/Checkbox";
import { AuthError, AuthFieldError, AuthLink, AuthShell, AuthState, emailProblem, passwordTooShort } from "./AuthShell";
import { PasswordField } from "./PasswordField";

export type ResetStage = "request" | "sent" | "new" | "done" | "expired";

export interface ResetPasswordPageProps {
  stage: ResetStage;
  email?: string;
  onSend: (email: string) => void;
  onSave?: (v: { password: string; signOutOthers: boolean }) => void;
  onBackToLogin?: (email: string) => void;
  onContinue?: () => void;
  onRequestAgain?: () => void;
  error?: string | null;
  busy?: boolean;
  minLength?: number;
}

export function ResetPasswordPage({ stage, email: emailProp = "", onSend, onSave, onBackToLogin, onContinue, onRequestAgain, error, busy, minLength = 10 }: ResetPasswordPageProps) {
  const [email, setEmail] = useState(emailProp);
  const [pw, setPw] = useState("");
  const [others, setOthers] = useState(true);
  const validMail = validEmail(email);
  // The buttons stay enabled: a submit with something missing says what, under the field, and focuses it.
  const [tried, setTried] = useState(false);
  const fieldRef = useRef<HTMLInputElement>(null);
  const back = onBackToLogin ? <AuthLink label="Back to log in" onClick={() => onBackToLogin(email.trim() || emailProp)} /> : null;
  const span = linkSpan(RESET_LINK_MINUTES);
  if (stage === "sent")
    return (
      <AuthShell>
        <AuthState icon="mail" title="Check your inbox">
          If <b>{email || emailProp}</b> has a Todoi account, a reset link is on its way. It works once and expires in {span}.
        </AuthState>
        <div className="td-auth-stack">
          <AuthError error={error} />
          <Button variant="outline" size="lg" disabled={busy} onClick={() => onSend(email.trim() || emailProp)}>
            {busy ? "Sending…" : "Send it again"}
          </Button>
        </div>
        <div className="td-auth-links">
          <AuthLink label="Use a different email" onClick={onRequestAgain} />
          {back}
        </div>
      </AuthShell>
    );
  if (stage === "expired")
    return (
      <AuthShell>
        <AuthState icon="clock" tone="danger" title="This reset link has expired">
          Links work once and stop working after {span}. Ask for a new one and use it right away.
        </AuthState>
        <div className="td-auth-stack">
          <Button variant="primary" size="lg" onClick={onRequestAgain}>
            Send a new link
          </Button>
        </div>
        {back ? <div className="td-auth-links is-center">{back}</div> : null}
      </AuthShell>
    );
  if (stage === "done")
    return (
      <AuthShell>
        <AuthState icon="circle-check" tone="success" title="Password updated">
          You're logged in on this device{others && !error ? " and logged out everywhere else" : ""}.
        </AuthState>
        <div className="td-auth-stack">
          <AuthError error={error} />
          <Button variant="primary" size="lg" onClick={onContinue}>
            Continue to Todoi
          </Button>
        </div>
      </AuthShell>
    );
  if (stage === "new") {
    const pwError = tried && pw.length < minLength ? passwordTooShort(minLength) : null;
    return (
      <AuthShell>
        <h1 className="td-auth-title">Set a new password</h1>
        {emailProp ? (
          <p className="td-auth-sub">
            for <b>{emailProp}</b>
          </p>
        ) : null}
        <form
          className="td-auth-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (busy) return;
            setTried(true);
            if (pw.length < minLength) return fieldRef.current?.focus();
            onSave?.({ password: pw, signOutOthers: others });
          }}
        >
          <PasswordField label="New password" value={pw} onChange={setPw} minLength={minLength} error={pwError ?? error} autoFocus disabled={busy} inputRef={fieldRef} />
          <div className="td-auth-check">
            <Checkbox checked={others} onChange={setOthers} label="Log out other devices" />
          </div>
          <div className="td-auth-stack">
            <Button type="submit" variant="primary" size="lg" disabled={busy}>
              {busy ? "Saving…" : "Save password and log in"}
            </Button>
          </div>
        </form>
        {back ? <div className="td-auth-links is-center">{back}</div> : null}
      </AuthShell>
    );
  }
  return (
    <AuthShell>
      <h1 className="td-auth-title">Reset your password</h1>
      <p className="td-auth-sub">Enter your email and we'll send a link to set a new one.</p>
      <form
        className="td-auth-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (busy) return;
          setTried(true);
          if (!validMail) return fieldRef.current?.focus();
          onSend(email.trim());
        }}
      >
        <div className="td-auth-field">
          <label className="td-auth-label" htmlFor="td-reset-email">
            Email
          </label>
          <input ref={fieldRef} id="td-reset-email" className="td-field" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" autoFocus aria-invalid={(tried && !validMail) || undefined} aria-describedby={tried && !validMail ? "td-reset-email-error" : undefined} />
          <AuthFieldError id="td-reset-email-error" message={tried && !validMail ? emailProblem(email) : null} />
        </div>
        <AuthError error={error} />
        <div className="td-auth-stack is-tight">
          <Button type="submit" variant="primary" size="lg" disabled={busy}>
            {busy ? "Sending…" : "Send reset link"}
          </Button>
        </div>
      </form>
      {back ? <div className="td-auth-links is-center">{back}</div> : null}
    </AuthShell>
  );
}
