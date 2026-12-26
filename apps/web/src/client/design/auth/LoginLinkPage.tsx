// LoginLinkPage — where the link in "Your todoi login link" lands: "Logging you in…" while the page spends the
// link, then the app opens; or the link is used up or expired, with the way back to the log-in page for a new one.
// On AuthShell, one state card. Spec: DESIGN.md › Sign-in, invites and guests.
import { linkSpan, LOGIN_LINK_MINUTES } from "../../../shared/accountLinks";
import { Button } from "../core/Button";
import { AuthShell, AuthState } from "./AuthShell";

export type LoginLinkStage = "checking" | "expired";

export interface LoginLinkPageProps {
  stage: LoginLinkStage;
  /** Minutes the link works @default 15 */
  linkMinutes?: number;
  /** Expired: "Back to log in", where a new link is asked for */
  onBackToLogin?: () => void;
}

export function LoginLinkPage({ stage, linkMinutes = LOGIN_LINK_MINUTES, onBackToLogin }: LoginLinkPageProps) {
  if (stage === "checking")
    return (
      <AuthShell>
        <div aria-live="polite">
          <AuthState icon="mail" title="Logging you in…" />
        </div>
      </AuthShell>
    );
  return (
    <AuthShell>
      <AuthState icon="clock" tone="danger" title="This login link has expired">
        Login links work once and stop working after {linkSpan(linkMinutes)}. Ask for a new one and use it right away.
      </AuthState>
      <div className="td-auth-stack">
        <Button variant="primary" size="lg" onClick={onBackToLogin}>
          Back to log in
        </Button>
      </div>
    </AuthShell>
  );
}
