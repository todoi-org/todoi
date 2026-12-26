// ActivityLog — the project-level log: the same sentence the overlay's activity rail uses (bold
// actor, what happened, the key in mono) across the whole project, grouped by day, filterable by
// kind and person; the newest ACTIVITY_PREVIEW entries, the rest behind "See all activity". Read-only.
// Entries from several Projects (Account › My activity) name their Project and filter by it instead of by person.
// Spec: DESIGN.md › Project lifecycle › Log.
import { formatDate } from "../core/dates";
import { useMemo, useState } from "react";
import { flushSync } from "react-dom";

import { ActivityActor, type ActivitySource } from "../core/ActivityActor";
import { Avatar } from "../core/Avatar";
import { EmptyState } from "../core/EmptyState";
import { Icon, type IconName } from "../core/Icon";
import { Select } from "../core/Select";
import "./ActivityLog.css";

export interface ActivityEntryView extends ActivitySource {
  id: string;
  type: string;
  actor: string;
  /** The actor's own name, for the avatar, when `actor` says "You" (Account › My activity) */
  actorName?: string;
  actorColor?: string;
  actorImage?: string;
  text: string;
  key?: string | null;
  /** The Item the key opens */
  itemId?: string | null;
  /** The Project an entry belongs to, named after its key when entries come from several (Account › My activity) */
  project?: { id: string; name: string };
  time: string;
}
export const ACTIVITY_KINDS: ReadonlyArray<{ value: string; label: string; icon: IconName }> = [
  { value: "item", label: "Items", icon: "square-check-big" },
  { value: "comment", label: "Comments", icon: "message-square" },
  { value: "list", label: "Lists", icon: "list" },
  { value: "member", label: "Members", icon: "users" },
  { value: "settings", label: "Settings", icon: "settings" },
];
const MIN = 60000, HOUR = 3600000, DAY = 86400000;
const startOfDay = (t: number) => {
  const x = new Date(t);
  x.setHours(0, 0, 0, 0);
  return x.getTime();
};
export function relativeTime(iso: string, now = Date.now()): string {
  const t = new Date(iso).getTime();
  if (isNaN(t)) return "";
  const d = now - t;
  if (d < 45000) return "just now";
  if (d < HOUR) {
    const m = Math.round(d / MIN);
    return `${m} minute${m === 1 ? "" : "s"} ago`;
  }
  if (d < DAY && startOfDay(now) === startOfDay(t)) {
    const h = Math.round(d / HOUR);
    return `${h} hour${h === 1 ? "" : "s"} ago`;
  }
  const days = Math.round((startOfDay(now) - startOfDay(t)) / DAY);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  const dt = new Date(t);
  return formatDate(dt, { year: "auto", today: new Date(now) });
}
export function dayLabel(iso: string, now = Date.now()): string {
  const t = new Date(iso).getTime();
  if (isNaN(t)) return "";
  const days = Math.round((startOfDay(now) - startOfDay(t)) / DAY);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  const dt = new Date(t);
  if (days < 7) return dt.toLocaleDateString("en-US", { weekday: "long" });
  return formatDate(dt, { year: "auto", today: new Date(now) });
}
export function groupActivityByDay<T extends { time: string }>(entries: T[], now = Date.now()): Array<{ key: number; label: string; entries: T[] }> {
  const sorted = [...entries].sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());
  const out: Array<{ key: number; label: string; entries: T[] }> = [];
  for (const e of sorted) {
    const k = startOfDay(new Date(e.time).getTime());
    const last = out[out.length - 1];
    if (last && last.key === k) last.entries.push(e);
    else out.push({ key: k, label: dayLabel(e.time, now), entries: [e] });
  }
  return out;
}

/** How many entries an activity feed shows before "See all activity". */
export const ACTIVITY_PREVIEW = 10;

/** The quiet link under a shortened activity feed, here and in the item overlay: shows the rest in place. The link
 *  goes away, so focus moves to the first row it showed (rows matches every row in the link's container, in order). */
export function ActivityMore({ hidden, rows, onShow }: { hidden: number; rows: string; onShow: () => void }) {
  return (
    <button type="button" className="td-activity-more" onClick={(e) => {
      const host = e.currentTarget.parentElement;
      const before = host?.querySelectorAll(rows).length ?? 0;
      flushSync(onShow);
      const first = host?.querySelectorAll<HTMLElement>(rows)[before];
      if (first) {
        first.tabIndex = -1;
        first.focus();
      }
    }}>
      See all activity{" "}
      <span className="td-activity-more-count">· {hidden} more</span>
    </button>
  );
}

export function ActivityRow({ entry, now, onOpenEntry, showKind = true }: { entry: ActivityEntryView; now: number; onOpenEntry?: (entry: ActivityEntryView) => void; showKind?: boolean }) {
  const kind = ACTIVITY_KINDS.find((k) => k.value === entry.type);
  return (
    <div className="td-activity-log-row" role="listitem">
      {entry.agentOnly ? <Icon name="bot" size={20} /> : <Avatar name={entry.actorName ?? entry.actor} src={entry.actorImage} color={entry.actorColor} size={20} decorative />}
      <span className="td-activity-log-text">
        <ActivityActor name={entry.actor} source={entry} /> {entry.text}
        {entry.key ? (
          onOpenEntry ? (
            <button type="button" className="td-activity-log-key" onClick={() => onOpenEntry(entry)} title={`Open ${entry.key}`}>
              {entry.key}
            </button>
          ) : (
            <span className="td-activity-log-key">{entry.key}</span>
          )
        ) : null}
        {entry.project ? <span className="td-activity-log-where">· {entry.project.name}</span> : null}
      </span>
      {showKind && kind ? (
        <span className="td-activity-log-kind" title={kind.label}>
          <Icon name={kind.icon} size={13} />
        </span>
      ) : null}
      <time className="td-activity-log-time" dateTime={entry.time} title={new Date(entry.time).toLocaleString()}>
        {relativeTime(entry.time, now)}
      </time>
    </div>
  );
}

export interface ActivityLogProps {
  entries: ActivityEntryView[];
  now?: number;
  /** A click on an entry's key */
  onOpenEntry?: (entry: ActivityEntryView) => void;
  /** Entries shown before "See all activity". @default ACTIVITY_PREVIEW */
  preview?: number;
  filters?: boolean;
  emptyTitle?: string;
  emptyHint?: string;
}

export function ActivityLog({ entries, now, onOpenEntry, preview = ACTIVITY_PREVIEW, filters = true, emptyTitle = "No activity in this Project yet", emptyHint = "Changes to Items, Lists, members and settings show up here." }: ActivityLogProps) {
  const [kind, setKind] = useState<string | null>(null);
  const [who, setWho] = useState<string | null>(null);
  const [place, setPlace] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [mounted] = useState(() => Date.now());
  const at = now ?? mounted;
  const actors = useMemo(() => [...new Set(entries.map((e) => e.actor))], [entries]);
  // By Project id: two Projects of the same name in different groups stay two choices
  const places = useMemo(() => [...new Map(entries.flatMap((e) => (e.project ? [[e.project.id, e.project.name] as const] : []))).entries()], [entries]);
  const list = entries.filter((e) => (!kind || e.type === kind) && (!who || e.actor === who) && (!place || e.project?.id === place));
  const groups = groupActivityByDay(all ? list : list.slice(0, preview), at);
  const filtered = !!(kind || who || place);
  return (
    <div className="td-activity-log">
      {filters ? (
        <div className="td-activity-log-head">
          <span className="td-activity-log-count">
            {list.length} {list.length === 1 ? "entry" : "entries"}
            {filtered ? " · filtered" : ""}
          </span>
          <Select aria-label="Kind" value={kind ?? "__all"} options={[{ value: "__all", label: "All activity", icon: "history" as IconName }, ...ACTIVITY_KINDS]} onChange={(v) => setKind(v === "__all" ? null : v)} placement="bottom-end" tier="detached" width={180} />
          {actors.length > 1 ? <Select aria-label="Person" value={who ?? "__all"} options={[{ value: "__all", label: "Everyone", icon: "users" as IconName }, ...actors.map((n) => ({ value: n, label: n, icon: "user" as IconName }))]} onChange={(v) => setWho(v === "__all" ? null : v)} placement="bottom-end" tier="detached" width={220} /> : null}
          {places.length > 1 ? <Select aria-label="Project" value={place ?? "__all"} options={[{ value: "__all", label: "All Projects", icon: "folder" as IconName }, ...places.map(([id, name]) => ({ value: id, label: name, icon: "kanban" as IconName }))]} onChange={(v) => setPlace(v === "__all" ? null : v)} placement="bottom-end" tier="detached" width={220} /> : null}
        </div>
      ) : null}
      {!list.length ? (
        <EmptyState surface="card" compact icon="history" title={filtered ? "Nothing matches these filters" : emptyTitle} hint={filtered ? (places.length > 1 ? "Pick another kind or Project." : "Pick another kind or person.") : emptyHint} action={filtered ? { label: "Show all activity", icon: "x", onClick: () => {
          setKind(null);
          setWho(null);
          setPlace(null);
        } } : undefined} />
      ) : (
        <div role="list" aria-label="Activity">
          {groups.map((g) => (
            <div key={g.key}>
              <div className="td-activity-log-day">{g.label}</div>
              {g.entries.map((e) => (
                <ActivityRow key={e.id} entry={e} now={at} onOpenEntry={onOpenEntry} />
              ))}
            </div>
          ))}
        </div>
      )}
      {!all && list.length > preview ? <ActivityMore hidden={list.length - preview} rows=".td-activity-log-row" onShow={() => setAll(true)} /> : null}
    </div>
  );
}
