// The operator console's "Flagged accounts" card: what the daily usage watch flagged on its latest day
// (server/services/usageWatch.ts), each account with why and its numbers against the limits, the change since the
// day before beside them. Its own file so the console's other cards stay as they are.
import { formatCount } from "../../shared/accountLimits";
import { formatLimit } from "../../shared/uploads";
import { useAdminUsage, type AdminUsage } from "../data/admin";
import { count } from "../design/core/text";
import { SettingsCard, type SettingsRow } from "../design/settings/SettingsShell";

const FLAG_NAMES: Record<string, string> = {
  "projects-near-limit": "Near the Projects limit",
  "items-near-limit": "Near the Items limit",
  "storage-near-limit": "Near the attachment quota",
  "projects-growth": "Projects grew fast",
  "items-growth": "Items grew fast",
  "storage-growth": "Attachments grew fast",
};

type Flagged = AdminUsage["accounts"][number];
const since = (now: number, before: number | undefined, show: (n: number) => string) => (before === undefined || now === before ? "" : ` (${now > before ? "+" : "−"}${show(Math.abs(now - before))})`);

function flaggedRow(a: Flagged): SettingsRow {
  const p = a.previous ?? undefined;
  return {
    id: `usage-${a.userId}`,
    label: `${a.name} · ${a.email}`,
    hint: [
      a.flags.map((f) => FLAG_NAMES[f] ?? f).join(", "),
      `${formatCount(a.items)} of ${formatCount(a.limits.items)} items${since(a.items, p?.items, formatCount)}`,
      `${formatCount(a.projects)} of ${formatCount(a.limits.projects)} projects${since(a.projects, p?.projects, formatCount)}`,
      `${formatLimit(a.attachmentBytes)} of ${formatLimit(a.limits.attachmentBytes)} attachments${since(a.attachmentBytes, p?.attachmentBytes, formatLimit)}`,
    ].join(" · "),
  };
}

export function FlaggedAccountsCard() {
  const usage = useAdminUsage();
  const u = usage.data;
  return (
    <SettingsCard
      group={{
        id: "flagged",
        title: "Flagged accounts",
        sub: u?.day ? `${u.accounts.length ? count(u.accounts.length, "account") : "None"} on ${u.day}, from the daily usage watch` : u ? "The daily usage watch hasn't run yet" : undefined,
        tone: u?.accounts.length ? "warn" : undefined,
        rows: (u?.accounts ?? []).map(flaggedRow),
        empty: u?.day ? "No account is near a limit or growing fast" : undefined,
      }}
    />
  );
}
