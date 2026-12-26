// ConnectionStatus — offline and Outbox edits in the app frame (DESIGN.md › States). `useOnline` is the
// one navigator.onLine subscription; `connectionCopy` the one copy source.
// Connectivity is never a Toast (the one toast is an outcome: "Sent 4 edits." after a minute or more offline, app/saveState.ts). Words: this hop (the device's edits reaching the server) saves and sends, never "syncs".
import { useEffect, useState, useSyncExternalStore, type CSSProperties } from "react";

import { tipProps } from "./Tooltip";
import { Icon, type IconName } from "./Icon";
import { MenuDivider, MenuItem, MenuNote, MenuPopover } from "./Menu";
import { labelWithValue } from "./text";
import "./text.css";
import "./ConnectionStatus.css";

function subscribeOnline(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}
const readOnline = () => (typeof navigator === "undefined" ? true : navigator.onLine !== false);

/** navigator.onLine + the online/offline events, as state. `force` (true/false) overrides it for previews and tests. */
export function useOnline(force?: boolean): boolean {
  const live = useSyncExternalStore(subscribeOnline, readOnline, () => true);
  return force == null ? live : !!force;
}

/** "just now" · "2 minutes ago" · "3 hours ago" · "2 days ago" */
export function ago(iso: string, now: number = Date.now()): string {
  const m = Math.round((now - new Date(iso).getTime()) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} minute${m === 1 ? "" : "s"} ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}
/** When this device's edits last reached the server: the hop that saves and sends, and never "syncs". */
export const relativeSent = (iso?: string | null, now: number = Date.now()): string => (iso ? `Last sent ${ago(iso, now)}` : "Nothing sent yet");

const edits = (n: number) => `${n} edit${n === 1 ? "" : "s"}`;

export interface ConnectionCopy {
  tone: "warn" | "info";
  icon: IconName;
  /** Pill text: "Offline" · "2 not saved" · "Saving 3…" · "3 edits in Outbox" · "Saved" */
  label: string;
  /** Outbox count shown after the label while offline (0 hides it) */
  count: number;
  /** Bold condition line */
  message: string;
  /** Quiet continuation: what is safe + "Last sent …" */
  detail: string;
}

export interface ConnectionState {
  online?: boolean;
  pending?: number;
  syncing?: boolean;
  lastSynced?: string | null;
  /** Durable edits requiring review; the draft remains on this device. */
  failed?: number;
  /** Actions outside the durable Outbox still waiting in memory. */
  transientPending?: number;
  storageError?: string | null;
}

/** The one copy source for the pill and its menu. */
export function connectionCopy({ online = true, pending = 0, syncing = false, lastSynced, failed = 0, transientPending = 0, storageError }: ConnectionState = {}): ConnectionCopy {
  const last = relativeSent(lastSynced);
  if (storageError) return { tone: "warn", icon: "circle-alert", label: "Device save failed", count: 0, message: "Changes couldn't be saved on this device", detail: "Keep this tab open: your changes are kept in it and still go to Todoi. " + last + "." };
  if (transientPending) return { tone: "warn", icon: "circle-alert", label: `${transientPending} not saved`, count: 0, message: `${edits(transientPending)} waiting in this tab`, detail: "Keep this tab open until these actions finish. Edits in the Outbox are saved separately on this device. " + last + "." };
  if (failed) return { tone: "warn", icon: "circle-alert", label: `${failed} ${failed === 1 ? "needs" : "need"} review`, count: 0, message: `${edits(failed)} couldn't be saved${pending ? `; ${edits(pending)} waiting behind ${failed === 1 ? "it" : "them"}` : ""}`, detail: "Your drafts are saved on this device. Review them in Storage & sync to retry, resolve a conflict or discard a change. " + last + "." };
  if (!online) {
    return {
      tone: "warn",
      icon: "cloud-off",
      label: "Offline",
      count: pending,
      message: pending ? `You're offline — ${edits(pending)} saved on this device` : "You're offline",
      detail: (pending ? "Edits in the Outbox survive closing this tab and are sent when you reconnect. " : "Edits are saved on this device and sent when you reconnect. ") + last + ".",
    };
  }
  if (syncing) return { tone: "info", icon: "cloud-upload", label: pending ? `Saving ${pending}…` : "Saving…", count: 0, message: `Saving ${pending ? edits(pending) : "your changes"}`, detail: "Edits in the Outbox are saved on this device. " + last + "." };
  if (pending) return { tone: "info", icon: "cloud-upload", label: `${edits(pending)} in Outbox`, count: 0, message: `${edits(pending)} saved on this device`, detail: "Waiting to be sent to the server. Send now tries again. " + last + "." };
  return { tone: "info", icon: "cloud-check", label: "Saved", count: 0, message: "Everything is saved", detail: last + "." };
}

export interface ConnectionStatusProps extends ConnectionState {
  /** Opens recovery for edits needing review. */
  onClearFailed?: () => void;
  /** Renders "Send now" in the menu (disabled while offline or saving) */
  onSyncNow?: () => void;
  /** Renders "Storage & sync settings" in the menu */
  onOpenSettings?: () => void;
  /** "chrome" for the page header; "card" on white surfaces @default "chrome" */
  variant?: "chrome" | "card";
  /** Keep the pill visible as "Saved" while idle @default false */
  showWhenIdle?: boolean;
  /** How long "Saved" stays after the Outbox empties, ms @default 2000 */
  settledFor?: number;
  style?: CSSProperties;
  className?: string;
}

export const SYNCED_SETTLE_MS = 2000;

export function ConnectionStatus({ online, pending = 0, syncing = false, lastSynced, failed = 0, transientPending = 0, storageError, onClearFailed, onSyncNow, onOpenSettings, variant = "chrome", showWhenIdle = false, settledFor = SYNCED_SETTLE_MS, style, className }: ConnectionStatusProps) {
  const live = useOnline(online);
  const idle = live && !syncing && !pending && !failed && !transientPending && !storageError;
  // "Saved" takes over in the very render the work ends, so the pill never blinks out in between.
  const [wasIdle, setWasIdle] = useState(idle);
  const [settled, setSettled] = useState(false);
  if (idle !== wasIdle) {
    setWasIdle(idle);
    setSettled(idle);
  }
  useEffect(() => {
    if (!settled) return;
    const hide = setTimeout(() => setSettled(false), settledFor);
    return () => clearTimeout(hide);
  }, [settled, settledFor]);
  if (idle && !settled && !showWhenIdle) return null;
  const c = connectionCopy({ online: live, pending, syncing, lastSynced, failed, transientPending, storageError });
  const cls = ["td-connection", variant === "card" ? "td-connection-card" : "", className ?? ""].filter(Boolean).join(" ");
  const content = (
    <>
      <span className="td-connection-icon" aria-hidden>
        <Icon name={c.icon} size={15} />
      </span>
      <span className="td-connection-label">{c.label}</span>
      {c.count ? <span className="td-connection-count">· {c.count}</span> : null}
    </>
  );
  // The full condition is announced through one polite status region beside the pill, never on the button. The
  // explicit aria-live keeps it announcing while a modal dialog hides the rest of the page (Base UI spares live regions).
  const status = (
    <span role="status" aria-live="polite" className="td-sr-only">
      {c.message}
    </span>
  );
  // Nothing to open: a plain pill (its short label is covered by the status region).
  if (!onSyncNow && !onOpenSettings && !onClearFailed)
    return (
      <>
        <span {...tipProps(c.message, "bottom-end")} className={cls + " td-connection-static td-tooltip"} aria-hidden style={style}>
          {content}
        </span>
        {status}
      </>
    );
  const pill = (
    // Named by what it shows, then the full condition ("2 need review: 2 edits couldn't be saved").
    <button {...tipProps(c.message, "bottom-end")} type="button" className={cls + " td-tooltip"} data-offline={c.icon === "cloud-off" ? "true" : undefined} aria-label={labelWithValue(c.count ? `${c.label} · ${c.count}` : c.label, c.message)} style={style}>
      {content}
    </button>
  );
  return (
    <>
      <MenuPopover label="Connection" tier="nav" placement="bottom-end" width={264} trigger={pill}>
        <div className="td-connection-menu-head">
          <Icon name={c.icon} size={15} className={c.tone === "warn" ? "td-connection-menu-head-warn" : "td-connection-menu-head-info"} />
          {c.message}
        </div>
        <MenuNote>{c.detail}</MenuNote>
        <MenuDivider />
        {failed && onClearFailed ? (
          <MenuItem icon="circle-alert" onSelect={onClearFailed}>
            Review changes
          </MenuItem>
        ) : null}
        {onSyncNow ? (
          <MenuItem icon="cloud-upload" disabled={!live || syncing} onSelect={onSyncNow}>
            {syncing ? "Sending…" : "Send now"}
          </MenuItem>
        ) : null}
        {onOpenSettings ? (
          <MenuItem icon="settings" onSelect={onOpenSettings}>
            Storage & sync settings
          </MenuItem>
        ) : null}
      </MenuPopover>
      {status}
    </>
  );
}
