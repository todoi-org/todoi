// The operator console (/admin): todoi's health for the people who run it — accounts and
// content, grouped errors (server, browser, jobs) with their stack and a way to mark them
// resolved, the background job queue with retries, the accounts the daily usage watch
// flagged (AdminUsage.tsx), and an account search (with
// suspending an account or lifting it: SuspendDialog). Built from the settings shell's cards.
// Operators only (ADMIN_EMAILS).
import { useState } from "react";

import { useAdminAccounts, useAdminMutations, useAdminOutbox, useAdminOverview, type AdminAccount, type AdminOverview } from "../data/admin";
import { ApiError, errorMessage } from "../data/api";
import { Button } from "../design/core/Button";
import { formatRelative } from "../design/core/dates";
import { ConfirmDialog } from "../design/core/Dialog";
import { InlineError } from "../design/core/InlineError";
import { EmptyState } from "../design/core/EmptyState";
import { IconButton } from "../design/core/IconButton";
import { Segmented } from "../design/core/Segmented";
import { count } from "../design/core/text";
import { TextField } from "../design/core/TextField";
import { SettingsCard, SettingsPageFrame, StatusDot, type SettingsRow } from "../design/settings/SettingsShell";
import { R2Card } from "./AdminR2";
import { FlaggedAccountsCard } from "./AdminUsage";
import { copyAndNotify, useFeedback } from "./feedback";
import "./admin.css";

const SOURCE_NAMES = { server: "Server", client: "Browser", job: "Background job" } as const;
const ago = (iso: string | null) => (iso ? formatRelative(iso) : "never");
const num = (n: number) => n.toLocaleString("en");
/** "1 account", "1,204 accounts" */
const many = (n: number, word: string) => `${num(n)} ${n === 1 ? word : `${word}s`}`;
const ACCOUNT_FILTERS = [{ id: "all", label: "All" }, { id: "suspended", label: "Suspended" }] as const;
const MAX_REASON = 500;

/** Suspend an account (server/services/suspension.ts), with a reason the other operators read. */
function SuspendDialog({ account, busy, onSuspend, onClose }: { account: AdminAccount; busy: boolean; onSuspend: (reason: string) => void; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const missing = tried && !reason.trim();
  return (
    <ConfirmDialog
      open
      danger
      title={`Suspend ${account.email}?`}
      body="They're logged out everywhere and can't log in, use API tokens or their calendar link until you lift it. Nothing is deleted, and others in their Projects carry on."
      confirmLabel="Suspend"
      busy={busy}
      busyLabel="Suspending…"
      onConfirm={() => {
        setTried(true);
        if (reason.trim()) onSuspend(reason.trim());
      }}
      onClose={onClose}
    >
      <TextField multiline rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={MAX_REASON} aria-label="Reason" placeholder="Why, for the other operators" aria-invalid={missing || undefined} />
      <InlineError message={missing ? "Write why, for the other operators" : null} />
    </ConfirmDialog>
  );
}

export function AdminScreen() {
  const overview = useAdminOverview();
  const [q, setQ] = useState("");
  const [onlySuspended, setOnlySuspended] = useState(false);
  const [suspending, setSuspending] = useState<AdminAccount | null>(null);
  const accounts = useAdminAccounts(q.trim(), onlySuspended);
  const outbox = useAdminOutbox();
  const [open, setOpen] = useState<string | null>(null);
  const am = useAdminMutations();
  const notify = useFeedback((s) => s.notify);
  const failed = (what: string) => (err: unknown) => notify({ message: `Couldn't ${what}: ${errorMessage(err)}`, icon: "circle-alert" });

  if (overview.isError) {
    const denied = overview.error instanceof ApiError && overview.error.status === 403;
    return (
      <SettingsPageFrame title="Operator console">
        {denied ? (
          <EmptyState icon="lock" title="Only Todoi's operators can open this page" hint="It shows errors and accounts across Todoi. Your own data is under Settings and Account." />
        ) : (
          <EmptyState tone="danger" icon="circle-alert" title="The console couldn't load" hint={errorMessage(overview.error)} action={{ label: "Try again", icon: "refresh-cw", onClick: () => void overview.refetch() }} />
        )}
      </SettingsPageFrame>
    );
  }
  const o: AdminOverview | undefined = overview.data;
  const openErrors = o?.errors.filter((e) => !e.resolvedAt) ?? [];

  const errorRows: SettingsRow[] = (o?.errors ?? []).map((e) => ({
    id: `err-${e.fingerprint}`,
    label: (
      <span className="td-admin-error">
        <span className="td-admin-kind">{e.kind}</span> {e.message}
      </span>
    ),
    hint: [SOURCE_NAMES[e.source], e.where, `${num(e.count)}×`, `last ${ago(e.lastSeen)}`, `first ${ago(e.firstSeen)}`, e.lastRequestId ? `ref ${e.lastRequestId.slice(0, 8)}` : null, e.resolvedAt ? `resolved ${ago(e.resolvedAt)}` : null].filter(Boolean).join(" · "),
    bodyText: e.sample ?? "",
    body: open === e.fingerprint ? <pre className="td-admin-stack">{e.sample ?? "No stack recorded"}</pre> : undefined,
    control: e.resolvedAt ? (
      <StatusDot label="Resolved" />
    ) : (
      <span className="td-admin-actions">
        <IconButton name={open === e.fingerprint ? "chevron-up" : "chevron-down"} label={`${open === e.fingerprint ? "Hide" : "Show"} the stack`} size={28} iconSize={16} aria-expanded={open === e.fingerprint} onClick={() => setOpen((x) => (x === e.fingerprint ? null : e.fingerprint))} />
        <Button onClick={() => am.resolveError.mutate(e.fingerprint, { onError: failed("mark it resolved") })}>Resolve</Button>
      </span>
    ),
  }));

  return (
    <SettingsPageFrame title="Operator console" crumb="Todoi's health: accounts, errors and background work. Only operators see this page.">
      <SettingsCard
        group={{
          id: "overview",
          title: "Overview",
          sub: overview.isFetching ? "Refreshing…" : "Refreshes every 30 seconds",
          rows: o
            ? [
                { id: "accounts", label: many(o.accounts.registered, "account"), hint: `${num(o.accounts.verified)} confirmed · ${num(o.accounts.new7d)} new and ${num(o.accounts.active7d)} active this week · ${many(o.accounts.guests, "guest workspace")}` },
                { id: "content", label: many(o.content.projects, "project"), hint: `${many(o.content.items, "item")}, outside the Trash` },
              ]
            : [{ id: "loading", label: "Loading…" }],
        }}
      />
      <SettingsCard group={{ id: "errors", title: "Errors", sub: o ? (openErrors.length ? count(openErrors.length, "open problem") : "Nothing open") : undefined, tone: openErrors.length ? "warn" : undefined, rows: errorRows, empty: "No errors recorded" }} />
      <SettingsCard
        group={{
          id: "jobs",
          title: "Background jobs",
          tone: o && (o.jobs.overdue || o.jobs.failed) ? "warn" : undefined,
          rows: o
            ? [
                { id: "queue", label: o.jobs.overdue ? `${count(o.jobs.overdue, "job")} waiting too long` : "Queue running", hint: `${num(o.jobs.queued)} queued · ${num(o.jobs.running)} running · ${num(o.jobs.failed)} failed${o.jobs.overdue ? " · waiting more than 5 minutes means no worker is picking jobs up" : ""}`, control: <StatusDot on={!o.jobs.overdue} label={o.jobs.overdue ? "Behind" : "Healthy"} /> },
                ...o.jobs.recentFailures.map((j) => ({ id: `job-${j.id}`, label: `${j.kind} gave up after ${count(j.attempts, "attempt")}`, hint: [j.lastError, j.finishedAt ? ago(j.finishedAt) : null].filter(Boolean).join(" · "), control: <Button icon="refresh-cw" onClick={() => am.retryJob.mutate(j.id, { onSuccess: () => notify({ message: `Queued ${j.kind} again`, icon: "refresh-cw" }), onError: failed("retry it") })}>Retry</Button> })),
              ]
            : [],
        }}
      />
      {outbox.data && !outbox.data.sending ? (
        <SettingsCard
          group={{
            id: "outbox",
            title: "Outbox",
            sub: `Not sent: ${outbox.data.reason}. Pass a link to its person yourself (confirm, reset, invite)`,
            tone: "warn",
            empty: "No emails yet",
            rows: outbox.data.emails.map((e, i) => ({ id: `mail-${i}`, label: `${e.subject} · ${e.to}`, hint: ago(e.date), control: e.link ? <Button icon="link" onClick={() => void copyAndNotify(e.link!, `Copied the link for ${e.to}`)}>Copy link</Button> : undefined })),
          }}
        />
      ) : null}
      <R2Card />
      <FlaggedAccountsCard />
      {suspending ? <SuspendDialog account={suspending} busy={am.suspend.isPending} onClose={() => setSuspending(null)} onSuspend={(reason) => am.suspend.mutate({ id: suspending.id, reason }, { onSuccess: () => { setSuspending(null); notify({ message: `${suspending.email} is suspended and logged out everywhere`, icon: "lock" }); }, onError: failed("suspend it") })} /> : null}
      <SettingsCard
        group={{
          id: "accounts",
          title: "Accounts",
          sub: q.trim() ? undefined : onlySuspended ? "Most recently suspended first" : "Newest first",
          rows: [
            {
              id: "search",
              label: "Find an account",
              hint: "By email address or name",
              control: (
                <span className="td-admin-actions">
                  <TextField icon="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Find an account" />
                  <Segmented aria-label="Show accounts" size="sm" value={onlySuspended ? "suspended" : "all"} options={ACCOUNT_FILTERS} onChange={(v) => setOnlySuspended(v === "suspended")} />
                </span>
              ),
            },
            ...(accounts.data ?? []).map((a) => ({
              id: `acct-${a.id}`,
              label: a.guest ? "Guest workspace" : `${a.name} · ${a.email}`,
              hint: [a.suspendedAt ? `Suspended ${ago(a.suspendedAt)}${a.suspendedBy ? ` by ${a.suspendedBy}` : ""}: ${a.suspendedReason ?? ""}` : null, a.guest ? null : a.verified ? "Confirmed" : "Not confirmed yet", count(a.projects, "project"), `joined ${ago(a.createdAt)}`, `last seen ${ago(a.lastSeen)}`].filter(Boolean).join(" · "),
              control: a.guest ? undefined : a.suspendedAt ? (
                <Button onClick={() => am.lift.mutate(a.id, { onSuccess: () => notify({ message: `${a.email} can log in again`, icon: "check" }), onError: failed("lift the suspension") })}>Lift suspension</Button>
              ) : (
                <span className="td-admin-actions">
                  {!a.verified ? <Button icon="check" onClick={() => am.confirmEmail.mutate(a.id, { onSuccess: () => notify({ message: `Confirmed ${a.email}`, icon: "check" }), onError: failed("confirm it") })}>Mark confirmed</Button> : null}
                  <Button onClick={() => setSuspending(a)}>Suspend</Button>
                </span>
              ),
            })),
            ...(accounts.data && !accounts.data.length ? [{ id: "none", label: "No accounts match" }] : []),
          ],
        }}
      />
    </SettingsPageFrame>
  );
}
