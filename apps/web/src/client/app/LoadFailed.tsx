// LoadFailed — a failed load with nothing cached: the danger EmptyState with Retry and Details, and where to get help.
// Spec: DESIGN.md › States (situation table).
import { useState } from "react";

import { errorMessage } from "../data/api";
import { EmptyState } from "../design/core/EmptyState";

export function LoadFailed({ what, error, onRetry }: { what: string; error: unknown; onRetry: () => void }) {
  const [details, setDetails] = useState(false);
  const raw = error instanceof Error ? error.message : String(error);
  const reason = errorMessage(error);
  const message = reason.includes(raw) ? reason : `${reason} (${raw})`;
  // Blame the connection only when it is the cause: offline, or a request that never arrived.
  const network = error instanceof TypeError || typeof navigator !== "undefined" && !navigator.onLine;
  return (
    <div className="td-screen-canvas">
      <EmptyState tone="danger" icon="cloud-off" title={`We could not load ${what}`} hint={details ? message : network ? "Please check the connection and try again." : "Try again. If it keeps happening, reload the page."} action={{ label: "Retry", icon: "refresh-cw", onClick: onRetry }} secondary={{ label: details ? "Hide details" : "Details", onClick: () => setDetails((d) => !d) }} />
    </div>
  );
}
