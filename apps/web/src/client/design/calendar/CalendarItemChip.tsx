// CalendarItemChip — one item on a day cell: label bars, its time when it has one, title, mono key; green check when done,
// red ban when blocked, red clock when overdue, a repeat mark when it repeats. Draggable to another day (reschedule).
import type { CSSProperties, DragEvent } from "react";

import { BlockedBadge } from "../core/BlockedBadge";
import { Icon } from "../core/Icon";
import { titleText } from "../core/text";
import type { CalendarLabel } from "./calendar";
import "./CalendarItemChip.css";

export interface CalendarItemChipProps {
  title: string;
  /** The due time, formatted ("09:00", "9:00 am"): shown before the title */
  time?: string;
  itemId?: string;
  showId?: boolean;
  labels?: CalendarLabel[];
  done?: boolean;
  /** Closed as Canceled: a neutral cross instead of the green check */
  canceled?: boolean;
  overdue?: boolean;
  /** The Item waits on another that is still open: the hint of the red ban ("Blocked by HE-115 · …") */
  blocked?: string;
  /** The recurrence as a sentence: a repeat mark after the title */
  repeat?: string;
  /** A preview of a repeating Item on a later date: an outline instead of a card */
  upcoming?: boolean;
  onClick?: () => void;
  dragId?: string;
  /** The day the chip sits on, the drag's starting day */
  dragFrom?: string;
  onDragStart?: (e: DragEvent<HTMLButtonElement>) => void;
  style?: CSSProperties;
}

export function CalendarItemChip({ title, time, itemId, showId = true, labels = [], done, canceled, overdue, blocked, repeat, upcoming, onClick, dragId, dragFrom, onDragStart, style }: CalendarItemChipProps) {
  const bars = labels.slice(0, 3).map((l) => l.color);
  const repeats = !done && repeat ? `${upcoming ? "Upcoming repeat" : "Repeats"}: ${repeat}` : "";
  return (
    <button type="button" className={"td-calendar-chip" + (done ? " is-done" : "") + (upcoming ? " is-upcoming" : "")} aria-description={done ? (canceled ? "Canceled" : "Done") : [overdue && "Overdue", blocked, repeats].filter(Boolean).join(" · ") || undefined} title={[time, title, itemId, repeats].filter(Boolean).join(" · ")} draggable={dragId ? true : undefined} data-drag-id={dragId} data-drag-from={dragId ? dragFrom : undefined} onDragStart={onDragStart} onClick={onClick} style={style}>
      {done ? <Icon name={canceled ? "circle-x" : "circle-check"} size={12} color={canceled ? "var(--ink-400)" : "var(--success-icon)"} className="td-calendar-chip-icon" /> : null}
      {!done && blocked ? <BlockedBadge hint={blocked} size={12} glyph className="td-calendar-chip-icon" /> : null}
      {!done && overdue ? <Icon name="clock" size={12} color="var(--danger)" className="td-calendar-chip-icon" /> : null}
      {bars.length ? (
        <span className="td-calendar-chip-bars" aria-hidden>
          {bars.map((c, i) => (
            <span key={i} className="td-calendar-chip-bar" style={{ background: `var(--label-${c})` }} />
          ))}
        </span>
      ) : null}
      {time ? <span className="td-calendar-chip-time">{time}</span> : null}
      <span className="td-calendar-chip-title">{titleText(title, { links: false })}</span>
      {repeats ? <Icon name="repeat" size={12} className="td-calendar-chip-icon td-calendar-chip-repeat" /> : null}
      {itemId && showId ? <span className="td-calendar-chip-key">{itemId}</span> : null}
    </button>
  );
}
