// ItemDetailsSummary — the phone Item sheet's Details line: the values an Item has set, in the aside's
// order (List · Status · Priority · Date · Repeat · Labels · Assignees), each a chip that opens its own field's picker,
// and a trailing disclosure (the chevron, named Details) for the whole field grid. The line fits what it can: List, the
// date and the assignees always stay (the date's time if there is room), then Status, Priority, the Labels (first
// first) and Repeat, each that fits whole, in that priority; if even the three don't fit, the List's name gives way. A
// muted "+n" after a hairline, before the chevron, counts the values left out, and the disclosure's description lists
// every value. Open, the line is a plain header: "Details" and the chevron, the grid under it. ItemOverlay renders that
// grid and the pickers. Dates always has a chip: with no date set it reads "Dates", so a first Item's date is
// one tap away, not inside the grid. Spec: DESIGN.md › Responsive (phone).
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { useAppearance } from "../core/appearance";
import { Avatar } from "../core/Avatar";
import { Icon, type IconName } from "../core/Icon";
import { memberShortName } from "../core/MemberPicker";
import { DueDatePill, type DueState } from "../board/DueDatePill";
import { LabelChip } from "../board/LabelChip";
import "./ItemDetailsSummary.css";

/** The field a chip stands for: a press opens that field's picker */
export type DetailsField = "list" | "project" | "status" | "priority" | "dates" | "repeat" | "labels" | "assignees";

export interface ItemDetailsSummaryProps {
  /** The id of the field grid the disclosure opens */
  controls: string;
  open: boolean;
  onToggle: () => void;
  /** A chip's press, with the chip: that field's picker opens (a bottom sheet), the fields stay folded */
  onPick: (field: DetailsField, chip: HTMLElement) => void;
  /** The Item's List (its glyph, in its colour, and name), or "inbox" for an Item in the Inbox */
  list?: { name: string; icon: IconName; color?: string } | "inbox" | null;
  /** Only where Status shows as a field of its own and is set */
  status?: { name: string; icon: IconName } | null;
  priority?: { name: string; color: string } | null;
  /** The date as shown ("Dec 4 · 14:00", or "From Dec 2" for a start alone), the same without its time, and its state */
  dates?: { text: string; short: string; due: boolean; state?: DueState } | null;
  /** The repeat rule as a sentence ("Weekly on Thu"): a glyph on screen, words in its name */
  repeat?: string | null;
  labels?: ReadonlyArray<{ id: string; name: string; color: string }>;
  assignees?: ReadonlyArray<{ id: string; name: string; nickname?: string | null; src?: string; color?: string }>;
}

/** What the line shows of the values that can leave it */
interface Shown {
  time: boolean;
  status: boolean;
  priority: boolean;
  /** How many labels, from the first */
  labels: number;
  repeat: boolean;
  /** Not even List, the date and the assignees fit: the List's name gives way */
  squeeze: boolean;
}
/** The date chip's face: with its time, or without when the line is tight */
const dateFace = (dates: ItemDetailsSummaryProps["dates"], short: boolean) =>
  dates ? (
    <DueDatePill date={short ? dates.short : dates.text} state={dates.state} />
  ) : (
    <>
      <Icon name="clock" size={14} />
      <span className="td-details-chip-text">Dates</span>
    </>
  );
/** The labels chip's face: the first `count` labels. Minimal writes them as words after its tag glyph, as its field does */
const labelsFace = (labels: NonNullable<ItemDetailsSummaryProps["labels"]>, count: number) => (
  <>
    <span className="td-details-glyph-words">
      <Icon name="tag" size={14} />
    </span>
    {labels.slice(0, count).map((l) => (
      <LabelChip key={l.id} color={l.color} text={l.name} size="sm" />
    ))}
  </>
);
const sameShown = (a: Shown, b: Shown) => a.time === b.time && a.status === b.status && a.priority === b.priority && a.labels === b.labels && a.repeat === b.repeat && a.squeeze === b.squeeze;

const MAX_LABELS_INLINE = 8;

export function ItemDetailsSummary({ controls, open, onToggle, onPick, list, status, priority, dates, repeat, labels = [], assignees = [] }: ItemDetailsSummaryProps) {
  const theme = useAppearance().theme;
  const lineRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const descriptionId = useId();
  // Each value's name, "<Field>: <value>": the chip's name, and the disclosure's description lists them all
  const names = {
    list: list === "inbox" ? "Inbox" : list ? `List: ${list.name}` : "",
    status: status ? `Status: ${status.name}` : "",
    priority: priority ? `Priority: ${priority.name}` : "",
    dates: dates ? `${!dates.due ? "Dates" : dates.state === "overdue" ? "Overdue" : "Due"}: ${dates.text}` : "",
    repeat: repeat ? `Repeat: ${repeat}` : "",
    labels: labels.length ? `Labels: ${labels.map((l) => l.name).join(", ")}` : "",
    assignees: assignees.length ? `Assignees: ${assignees.map((a) => a.name).join(", ")}` : "",
  };
  const description = Object.values(names).filter(Boolean).join("; ");
  // Open, a plain header; folded, never bare: the Dates chip is always there
  const bare = open;

  // What each chip shows, for the line and for the measuring row
  const faces = {
    list:
      list === "inbox" ? (
        <>
          <Icon name="inbox" size={14} />
          <span className="td-details-chip-text">Inbox</span>
        </>
      ) : list ? (
        <>
          <Icon name={list.icon} size={14} color={list.color} />
          <span className="td-details-chip-text">{list.name}</span>
        </>
      ) : null,
    status: status ? (
      <>
        <Icon name={status.icon} size={14} />
        {/* The field's own words, so "Doing · Status To-do" reads as two fields, not a contradiction */}
        <span className="td-details-chip-text">Status {status.name}</span>
      </>
    ) : null,
    priority: priority ? (
      <>
        {/* The card badge's flag: filled in the priority's colour (Minimal: outlined, Urgent alone filled) */}
        <Icon name="flag" size={14} color={priority.color} style={{ fill: priority.color }} />
        <span className="td-details-chip-text">{priority.name}</span>
      </>
    ) : null,
    repeat: repeat ? <Icon name="repeat" size={14} /> : null,
    assignees: assignees.length ? (
      <>
        {/* The card's faces: two, then "+n". Minimal writes the names instead, after its user glyph */}
        {assignees.slice(0, 2).map((a) => (
          <span key={a.id} className="td-details-avatar">
            <Avatar name={a.name} src={a.src} color={a.color} size={20} decorative />
          </span>
        ))}
        {assignees.length > 2 ? <span className="td-details-avatar td-details-avatar-more">+{assignees.length - 2}</span> : null}
        <span className="td-details-glyph-words">
          <Icon name="user" size={14} />
        </span>
        <span className="td-details-chip-text td-details-names">{assignees.map(memberShortName).join(", ")}</span>
      </>
    ) : null,
  };
  const optional = (status ? 1 : 0) + (priority ? 1 : 0) + labels.length + (repeat ? 1 : 0);
  const hasTime = !!dates && dates.short !== dates.text;

  // The fit: a pure function of the chips' natural widths (the measuring row) and the line's width, so it settles at
  // once and never swings. The time first, then each value that fits whole, in priority order.
  const [shown, setShown] = useState<Shown>({ time: true, status: true, priority: true, labels: labels.length, repeat: true, squeeze: false });
  const hasStatus = !!status;
  const hasPriority = !!priority;
  const hasRepeat = !!repeat;
  // A phone line never holds more than a few label pills: past this many they always count in "+n", which keeps the
  // measuring row (one chip per count) small for an Item with many labels
  const labelCount = Math.min(labels.length, MAX_LABELS_INLINE);
  const fit = useCallback(() => {
    const line = lineRef.current;
    const row = measureRef.current;
    if (!line || !row) return;
    const width = (k: string) => row.querySelector(`[data-measure="${k}"]`)?.getBoundingClientRect().width ?? 0;
    const avail = line.clientWidth - (parseFloat(getComputedStyle(line).paddingLeft) || 0);
    const need = (s: Shown) => {
      const kept = (hasStatus && s.status ? 1 : 0) + (hasPriority && s.priority ? 1 : 0) + s.labels + (hasRepeat && s.repeat ? 1 : 0);
      return (
        width("list") + width(s.time ? "date" : "date-short") + width("assignees") + (hasStatus && s.status ? width("status") : 0) + (hasPriority && s.priority ? width("priority") : 0) + (s.labels ? width(`labels-${s.labels}`) : 0) + (hasRepeat && s.repeat ? width("repeat") : 0) + width(kept < optional ? "toggle-more" : "toggle")
      );
    };
    const fits = (s: Shown) => need(s) <= avail + 0.5;
    const next: Shown = { time: hasTime, status: false, priority: false, labels: 0, repeat: false, squeeze: false };
    if (!fits(next)) next.time = false;
    if (!fits(next)) next.squeeze = true;
    // Again while anything joins: once the last value is in, "+n" goes, and what didn't fit beside it may fit now
    else
      for (let grew = true; grew; ) {
        const was = { ...next };
        if (hasTime && !next.time && fits({ ...next, time: true })) next.time = true;
        for (const k of ["status", "priority"] as const) if (!next[k] && fits({ ...next, [k]: true })) next[k] = true;
        while (next.labels < labelCount && fits({ ...next, labels: next.labels + 1 })) next.labels++;
        if (!next.repeat && fits({ ...next, repeat: true })) next.repeat = true;
        grew = !sameShown(was, next);
      }
    setShown((prev) => (sameShown(prev, next) ? prev : next));
  }, [hasStatus, hasPriority, hasRepeat, hasTime, labelCount, optional]);
  // Before paint whenever what the line holds changes (or it shows again); the measuring row and the line are the only
  // boxes observed, and the fit changes neither, so a resize never feeds back into itself
  const key = [theme, description, labels.map((l) => l.color).join(), assignees.map((a) => a.id).join()].join("|");
  const fittedFor = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (bare) fittedFor.current = null;
    else if (fittedFor.current !== key) {
      fittedFor.current = key;
      fit();
    }
  });
  useEffect(() => {
    const line = lineRef.current;
    const row = measureRef.current;
    if (bare || !line || !row || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => fit());
    observer.observe(line);
    observer.observe(row);
    return () => observer.disconnect();
  }, [bare, fit]);

  // A chip that leaves while it has focus (its value cleared, or a refit without it) hands focus to the same field's
  // chip if one is back, else to the disclosure: in the same commit, before the dialog around it takes focus to itself
  const focusedChip = useRef<{ el: HTMLElement; field: string } | null>(null);
  useLayoutEffect(() => {
    const was = focusedChip.current;
    if (!was || was.el.isConnected) return;
    focusedChip.current = null;
    const active = document.activeElement;
    if (active && active !== document.body && !active.matches('[role="dialog"]')) return;
    const line = lineRef.current;
    (line?.querySelector<HTMLElement>(`:scope > button.td-details-chip[data-chip="${was.field}"]`) ?? line?.querySelector<HTMLElement>(":scope > button.td-details-toggle"))?.focus({ preventScroll: true });
  });

  const show = {
    status: hasStatus && shown.status,
    priority: hasPriority && shown.priority,
    labels: Math.min(shown.labels, labels.length),
    repeat: hasRepeat && shown.repeat,
  };
  const more = optional - ((show.status ? 1 : 0) + (show.priority ? 1 : 0) + show.labels + (show.repeat ? 1 : 0));

  // Named "<Field>: <value>" by hidden text; what shows (glyphs, pills, faces, initials) stays out of the name
  const chip = (field: DetailsField, name: string, face: ReactNode, squeeze?: boolean, empty?: boolean) => (
    <button type="button" className="td-details-chip" data-chip={field} data-squeeze={squeeze ? "true" : undefined} data-empty={empty ? "true" : undefined} onClick={(e) => onPick(field, e.currentTarget)}>
      <span className="td-sr-only">{name}</span>
      <span className="td-details-chip-face" aria-hidden="true">
        {face}
      </span>
    </button>
  );
  // The chip's data-chip too, for the theme's rules that tell chips apart
  const measured = (id: string, field: DetailsField, face: ReactNode) => (
    <span key={id} className="td-details-chip" data-chip={field} data-measure={id}>
      <span className="td-details-chip-face">{face}</span>
    </span>
  );

  return (
    <>
      {/* The line's empty part toggles too, for a pointer: the disclosure is the one keyboard stop for it */}
      <div
        ref={lineRef}
        className="td-details-line"
        data-header={bare ? "true" : undefined}
        onClick={(e) => {
          if (e.target === e.currentTarget) onToggle();
        }}
        onFocus={(e) => {
          const el = e.target;
          focusedChip.current = el.parentElement === e.currentTarget && el.matches("button.td-details-chip") ? { el, field: el.dataset.chip ?? "" } : null;
        }}
        onBlur={(e) => {
          // Focus that moves on lets go; a chip removed with focus in it blurs with nowhere to go
          if (e.relatedTarget) focusedChip.current = null;
        }}
      >
        {bare ? null : (
          <>
            {faces.list ? chip(list === "inbox" ? "project" : "list", names.list, faces.list, shown.squeeze) : null}
            {show.status ? chip("status", names.status, faces.status) : null}
            {show.priority ? chip("priority", names.priority, faces.priority) : null}
            {chip("dates", names.dates || "Dates", dateFace(dates, hasTime && !shown.time), false, !dates)}
            {show.repeat ? chip("repeat", names.repeat, faces.repeat) : null}
            {show.labels ? chip("labels", names.labels, labelsFace(labels, show.labels)) : null}
            {faces.assignees ? chip("assignees", names.assignees, faces.assignees) : null}
          </>
        )}
        <button type="button" className="td-details-toggle" aria-expanded={open} aria-controls={controls} aria-describedby={bare || !description ? undefined : descriptionId} onClick={onToggle}>
          <span className={bare ? "td-details-toggle-label" : "td-sr-only"}>Details</span>
          {/* The values left out of the line, each label one; part of the disclosure, which shows them all */}
          {/* A hairline before it, so "+5" doesn't read as five more people after the faces */}
          {more && !bare ? (
            <>
              <span className="td-details-sep" aria-hidden="true" />
              <span className="td-details-more" aria-hidden="true">
                +{more}
              </span>
            </>
          ) : null}
          <Icon name="chevron-down" size={16} className="td-details-chevron" />
        </button>
        {/* Every chip at its natural width, out of sight: what the fit reads */}
        {bare ? null : (
          <div className="td-details-measure" aria-hidden="true">
            <div ref={measureRef} className="td-details-measure-row">
              {faces.list ? measured("list", list === "inbox" ? "project" : "list", faces.list) : null}
              {faces.status ? measured("status", "status", faces.status) : null}
              {faces.priority ? measured("priority", "priority", faces.priority) : null}
              {measured("date", "dates", dateFace(dates, false))}
              {measured("date-short", "dates", dateFace(dates, true))}
              {faces.repeat ? measured("repeat", "repeat", faces.repeat) : null}
              {labels.slice(0, MAX_LABELS_INLINE).map((_, i) => measured(`labels-${i + 1}`, "labels", labelsFace(labels, i + 1)))}
              {faces.assignees ? measured("assignees", "assignees", faces.assignees) : null}
              <span className="td-details-toggle" data-measure="toggle">
                <Icon name="chevron-down" size={16} className="td-details-chevron" />
              </span>
              {optional ? (
                <span className="td-details-toggle" data-measure="toggle-more">
                  <span className="td-details-sep" />
                  <span className="td-details-more">+{optional}</span>
                  <Icon name="chevron-down" size={16} className="td-details-chevron" />
                </span>
              ) : null}
            </div>
          </div>
        )}
      </div>
      {bare || !description ? null : (
        <span id={descriptionId} hidden>
          {description}
        </span>
      )}
    </>
  );
}
