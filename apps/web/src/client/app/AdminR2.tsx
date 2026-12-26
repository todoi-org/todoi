// The operator console's "Cloudflare R2" card: this server's use of its share of the free allowance, the estimated
// bill, what is paused and what the owner was told (server/services/r2Watch.ts). Absent where R2 isn't set up.
import { useAdminR2, useAdminR2Mutations, type AdminR2 } from "../data/admin";
import { errorMessage } from "../data/api";
import { Button } from "../design/core/Button";
import { formatRelative } from "../design/core/dates";
import { SettingsCard, StatusDot, type SettingsRow } from "../design/settings/SettingsShell";
import { useFeedback } from "./feedback";

const num = (n: number) => n.toLocaleString("en-US");
const megabytes = (n: number) => `${num(Math.round(n / 1e6))} MB`;
const dollars = (n: number) => `$${n.toFixed(2)}`;
const REASONS: Record<string, string> = { burst: "too many requests in 15 minutes", operator: "paused by an operator", overage: "Cloudflare may already charge" };

function meterRow(id: string, label: string, m: AdminR2["meters"]["storage"], show: (n: number) => string): SettingsRow {
  return { id: `r2-${id}`, label, hint: `${show(m.used)} of ${show(m.limit)} (${Math.round((m.used / m.limit) * 100)}%) · heading for ${show(m.projected)} by the end of the period` };
}

export function R2Card() {
  const r2 = useAdminR2().data;
  const { pause, acknowledge } = useAdminR2Mutations();
  const notify = useFeedback((s) => s.notify);
  const failed = (what: string) => (err: unknown) => notify({ message: `Couldn't ${what}: ${errorMessage(err)}`, icon: "circle-alert" });
  if (!r2) return null;
  const held = [r2.paused.a && `Uploads: ${REASONS[r2.paused.a] ?? r2.paused.a}`, r2.paused.b && `Downloads: ${REASONS[r2.paused.b] ?? r2.paused.b}`].filter(Boolean);
  const open = r2.alerts.filter((a) => !a.acknowledged);
  return (
    <SettingsCard
      group={{
        id: "r2",
        title: "Cloudflare R2",
        sub: `${r2.active ? "In use" : "Not in use"} · ${r2.share} share · resets ${r2.period.end}`,
        tone: held.length || open.length || r2.bill.now ? "warn" : undefined,
        rows: [
          { id: "r2-requests", label: held.length ? "Requests paused" : "Requests running", hint: held.length ? held.join(" · ") : "Pausing stops uploads and downloads on R2. Deleting still works", control: held.length ? <Button onClick={() => pause.mutate(false, { onError: failed("resume requests") })}>Resume</Button> : <Button onClick={() => pause.mutate(true, { onError: failed("pause requests") })}>Pause</Button> },
          { id: "r2-bill", label: `${dollars(r2.bill.now)} estimated`, hint: `${dollars(r2.bill.projected)} by the end of the period, for the whole account, before taxes` },
          meterRow("storage", "Storage", r2.meters.storage, megabytes),
          meterRow("a", "Class A requests (uploads)", r2.meters.classA, num),
          meterRow("b", "Class B requests (downloads)", r2.meters.classB, num),
          { id: "r2-guests", label: "Guests and unconfirmed accounts", hint: `${megabytes(r2.guests.storage.used)} of the ${megabytes(r2.guests.storage.limit)} they share · ${num(r2.guests.classA.used)} of ${num(r2.guests.classA.limit)} Class A · ${num(r2.guests.classB.used)} of ${num(r2.guests.classB.limit)} Class B` },
          { id: "r2-check", label: "Cloudflare's own count", hint: !r2.check.token ? "Not read: CLOUDFLARE_ANALYTICS_TOKEN is unset" : [r2.check.at ? `Read ${formatRelative(r2.check.at)}` : "Not read yet", r2.account && `the account: ${megabytes(r2.account.bytes)}, ${num(r2.account.a)} Class A, ${num(r2.account.b)} Class B`, r2.check.error].filter(Boolean).join(" · "), control: <StatusDot on={!r2.check.stale} label={r2.check.stale ? "Missing" : "Current"} /> },
          ...open.map((a) => ({ id: `r2-alert-${a.id}`, label: a.message, hint: `${formatRelative(a.at)} · ${a.emailed ? "emailed" : "email not sent yet"}`, control: <Button onClick={() => acknowledge.mutate(a.id, { onError: failed("acknowledge it") })}>Acknowledge</Button> })),
        ],
      }}
    />
  );
}
