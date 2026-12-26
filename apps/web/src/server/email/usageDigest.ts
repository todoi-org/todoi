// The daily usage watch's digest (services/usageWatch.ts), one of the inbox emails (inbox.ts): the accounts newly
// flagged that day, each with its numbers against the account limits, sent to the operators (ADMIN_EMAILS). Pure: no environment, no I/O.
import { formatCount } from "../../shared/accountLimits";
import type { Deployment } from "../../shared/deployment";
import { formatLimit } from "../../shared/uploads";
import { inboxEmail, oneLine } from "./inbox";
import type { RenderedEmail } from "./templates";

interface Numbers {
  projects: number;
  items: number;
  attachmentBytes: number;
}
export interface FlaggedAccountLine {
  name: string;
  email: string;
  flags: string[];
  numbers: Numbers;
  limits: Numbers;
  previous: Numbers | null;
}
export interface UsageDigestInput {
  /** The UTC day, "2026-12-17" */
  day: string;
  environment: Deployment;
  appUrl: string;
  accounts: FlaggedAccountLine[];
}

const grew = (now: number, before: number | undefined, show: (n: number) => string) => (before === undefined || now <= before ? "" : ` (+${show(now - before)})`);

/** "Ada <ada@example.com>: items-near-limit, items-growth · 8,450 of 10,000 items (+2,300) · 12 of 50 projects · 3.1 MB of 4 MB" */
export function flaggedLine(a: FlaggedAccountLine): string {
  const p = a.previous ?? undefined;
  return [
    `${oneLine(a.name)} <${a.email}>: ${a.flags.join(", ")}`,
    `${formatCount(a.numbers.items)} of ${formatCount(a.limits.items)} items${grew(a.numbers.items, p?.items, formatCount)}`,
    `${formatCount(a.numbers.projects)} of ${formatCount(a.limits.projects)} projects${grew(a.numbers.projects, p?.projects, formatCount)}`,
    `${formatLimit(a.numbers.attachmentBytes)} of ${formatLimit(a.limits.attachmentBytes)} attachments${grew(a.numbers.attachmentBytes, p?.attachmentBytes, formatLimit)}`,
  ].join(" · ");
}

export function usageDigestEmail(d: UsageDigestInput): RenderedEmail {
  const tag = d.environment === "live" ? "[Usage]" : `[Usage ${d.environment}]`;
  const n = d.accounts.length;
  const accounts = `${n} account${n === 1 ? "" : "s"}`;
  return inboxEmail({
    subject: `${tag} ${accounts} newly flagged on ${d.day}`,
    said: `The daily usage watch flagged ${accounts} on ${d.day} (UTC): near a limit (80% or more), or grown by more than 20% of one since the day before. The operator console lists every flagged account.`,
    facts: [
      ["Day", d.day],
      ["Environment", `${d.environment} (${d.appUrl})`],
    ],
    lists: [{ title: "Accounts", lines: d.accounts.map(flaggedLine) }],
    json: { day: d.day, environment: d.environment, appUrl: d.appUrl, accounts: d.accounts },
  });
}
