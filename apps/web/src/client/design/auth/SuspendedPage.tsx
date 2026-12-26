// SuspendedPage — what a suspended account sees (server/services/suspension.ts): on the log-in page after a refused
// log-in, and in place of the app when a tab that was signed in hears so. One calm card: what happened, who to write to,
// changes this device still holds, and one way on (Log out, or back to the log-in form). Spec: DESIGN.md › Sign-in.
import { Button } from "../core/Button";
import { count } from "../core/text";
import { AuthShell, AuthState } from "./AuthShell";

export interface SuspendedPageProps {
  /** "Log out" in the app, "Back to log in" on the log-in page */
  actionLabel: string;
  onAction: () => void;
  /** Changes made on this device that todoi hasn't received: kept for a later log-in here */
  unsent?: number;
}

export function SuspendedPage({ actionLabel, onAction, unsent = 0 }: SuspendedPageProps) {
  return (
    <AuthShell>
      <AuthState icon="lock" title="This account is suspended">
        If you think this is a mistake, ask whoever runs this server.
        {unsent ? ` ${count(unsent, "change")} not sent yet ${unsent === 1 ? "stays" : "stay"} on this device.` : null}
      </AuthState>
      <div className="td-auth-stack">
        <Button variant="outline" size="lg" onClick={onAction}>
          {actionLabel}
        </Button>
      </div>
    </AuthShell>
  );
}
