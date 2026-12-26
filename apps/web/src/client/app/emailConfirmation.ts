// Send the "Confirm your email" link again: Settings › Notifications, Account › Security.
import { useState } from "react";

import { sendEmailConfirmation } from "../auth";
import { errorMessage } from "../data/api";
import type { ConfirmationState } from "../design/settings/EmailNotifications";

export function useEmailConfirmation(email: string) {
  const [state, setState] = useState<ConfirmationState>("idle");
  const send = () => {
    setState("busy");
    sendEmailConfirmation(email).then(
      (r) => setState(r.error ? { error: (r.error.message ?? "the server refused it").replace(/\.$/, "") } : "sent"),
      (err: unknown) => setState({ error: errorMessage(err).replace(/\.$/, "") }),
    );
  };
  /** A place that opens anew offers the link again ("Link sent" isn't kept for the session: that email may never come). */
  const reset = () => setState("idle");
  return { state, send, reset };
}
