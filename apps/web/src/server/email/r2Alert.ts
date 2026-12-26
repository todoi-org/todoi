// The spending guard's emails (services/r2Watch.ts) to whoever pays the Cloudflare bill: R2_ALERT_EMAILS. One of the
// inbox emails (inbox.ts): what happened, the numbers against their limits, what to do. No file names, people or keys.
// Pure: no environment, no I/O.
import type { Deployment } from "../../shared/deployment";
import { inboxEmail } from "./inbox";
import type { RenderedEmail } from "./templates";

export interface R2AlertInput {
  severity: "warning" | "urgent" | "stopped" | "overage";
  message: string;
  at: string;
  bucket: string;
  environment: Deployment;
  appUrl: string;
  /** "Class A requests" and "34,000 of 50,000 (68%), heading for 41,000" */
  meters: Array<[string, string]>;
  bill: { now: number; projected: number };
  period: { start: string; end: string };
  checked: string;
  /** Sent to the backup addresses because nobody acknowledged it */
  escalated: boolean;
}

const HEADLINES = { warning: "Getting close to a limit", urgent: "Close to a limit", stopped: "Requests stopped", overage: "Cloudflare may charge for R2" } as const;
const dollars = (n: number) => `$${n.toFixed(2)}`;

export function r2AlertEmail(d: R2AlertInput): RenderedEmail {
  return inboxEmail({
    subject: `[R2 ${d.environment}] ${d.escalated ? "Still waiting: " : ""}${HEADLINES[d.severity]}`,
    said: d.message,
    facts: [
      ["Server", `${d.environment} (${d.appUrl}), bucket ${d.bucket}`],
      ...d.meters,
      ["Estimated bill", `${dollars(d.bill.now)} so far, ${dollars(d.bill.projected)} by the end of the period`],
      ["Billing period", `${d.period.start} to ${d.period.end} (UTC), when the request counts start again`],
      ["Cloudflare's count", d.checked],
      ["Noticed", d.at],
    ],
    lists: [
      {
        title: "What to do",
        lines: [
          `Open the operator console and look at Cloudflare R2: ${d.appUrl}/admin`,
          "Compare with Billing › Billable Usage: https://dash.cloudflare.com/?to=/:account/billing",
          ...(d.severity === "stopped" || d.severity === "overage" ? ["Find what sent the requests before resuming, then acknowledge this in the console"] : []),
          ...(d.severity === "overage" ? ["Requests this server didn't send mean someone else has a key: revoke unknown R2 tokens in Cloudflare"] : []),
        ],
      },
    ],
    json: d,
  });
}
