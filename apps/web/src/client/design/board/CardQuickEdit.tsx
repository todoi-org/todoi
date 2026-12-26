// CardQuickEdit — the Board's inline quick pickers: one per board, it mounts DatesPicker / MemberPicker /
// LabelPicker / Select in their triggerless form at a card's quick-action icon (or its due pill), so the
// board stays in view. Owns the labels / assignees session: every toggle saves at once, and ONE summary
// (before → after) goes out when the picker closes, for one Undo. Owns no data.
// Spec: DESIGN.md › Board › Quick edit.
import { useEffect, useRef, useState, type RefObject } from "react";

import type { ItemPriority } from "../../../shared/enums";
import type { ItemStatus } from "../../../shared/item-status";
import { DatesPicker, type DatesValue } from "../core/DatesPicker";
import { NO_VALUE, PRIORITY_OPTIONS, STATUS_OPTIONS, lockedStatusOptions, priorityOf, priorityValue, statusLock, statusValue, type QuickField, type StatusList } from "../core/itemFields";
import { LabelPicker, type LabelDraft, type PickableLabel } from "../core/LabelPicker";
import { MemberPicker, type PickableMember } from "../core/MemberPicker";
import type { PopoverCloseReason } from "../core/Popover";
import { Select } from "../core/Select";
import { listOption } from "./listIcons";

/** The id the open picker carries, so the pressed icon's aria-controls and the picker agree */
export const quickEditId = (id: string) => `td-cqe-${id.replace(/[^\w-]/g, "_")}`;

/** What the quick picker edits: one of the card's six quick fields, or the item's list (the M key: Move to list) */
export type QuickEditField = QuickField | "list";

export const QUICK_FIELD_LABEL: Record<QuickEditField, string> = { due: "Due date", start: "Start date", assignees: "Assignees", labels: "Labels", priority: "Priority", status: "Status", list: "Move to List" };

export interface QuickEditItem {
  id: string;
  /** "TD-12": names the picker for assistive tech */
  itemId?: string;
  title: string;
  listId: string;
  start: string | null;
  due: string | null;
  time: string | null;
  labelIds: string[];
  assigneeIds: string[];
  priority: ItemPriority | null;
  status: ItemStatus | null;
  done: boolean;
}

export interface CardQuickEditProps {
  field: QuickEditField;
  /** The quick-action icon or due pill the picker hangs off (the card or row itself when a key opened it there) */
  anchorRef: RefObject<HTMLElement | null>;
  item: QuickEditItem;
  labels: ReadonlyArray<PickableLabel>;
  members: ReadonlyArray<PickableMember>;
  /** The project's lists with their Status roles: with "Status follows List" on, a Status the card's list sets is locked */
  lists: ReadonlyArray<StatusList & { name?: string; icon?: string | null; color?: string | null }>;
  linkStatuses?: boolean;
  today?: string;
  onClose: (reason?: PopoverCloseReason) => void;
  onSetDates: (id: string, next: DatesValue, prev: DatesValue) => void;
  onSetPriority: (id: string, next: ItemPriority | null, prev: ItemPriority | null) => void;
  onSetStatus: (id: string, next: ItemStatus | null, prev: ItemStatus | null) => void;
  /** The "list" field: another list picked */
  onMoveToList?: (id: string, listId: string) => void;
  /** Every toggle, saved at once */
  onSetLabels: (id: string, labelIds: string[]) => void;
  onSetAssignees: (id: string, userIds: string[]) => void;
  /** Once per labels / assignees session, when the picker closes, if the set changed */
  onSessionEnd: (id: string, field: "labels" | "assignees", before: string[], after: string[]) => void;
  onCreateLabel?: (draft: LabelDraft) => Promise<PickableLabel | void> | void;
  onEditLabel?: (label: PickableLabel, draft: LabelDraft) => void;
  onDeleteLabel?: (label: PickableLabel) => void;
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

export function CardQuickEdit({ field, anchorRef, item, labels, members, lists, linkStatuses, today, onClose, onSetDates, onSetPriority, onSetStatus, onMoveToList, onSetLabels, onSetAssignees, onSessionEnd, onCreateLabel, onEditLabel, onDeleteLabel }: CardQuickEditProps) {
  const id = item.id;
  // The multi-select session: the set when the picker opened, and the set now (null: untouched).
  const [before] = useState(() => (field === "labels" ? item.labelIds : item.assigneeIds));
  const now = useRef<string[] | null>(null);
  const done = useRef(false);
  const end = useRef(onSessionEnd);
  useEffect(() => {
    end.current = onSessionEnd;
  });
  /** The summary, once, and only when the set changed (a no-change pass leaves it armed, as StrictMode's test unmount does) */
  const finish = () => {
    const after = now.current;
    if (done.current || !after || (field !== "labels" && field !== "assignees") || sameSet(before, after)) return;
    done.current = true;
    end.current(id, field, before, after);
  };
  const finishRef = useRef(finish);
  useEffect(() => {
    finishRef.current = finish;
  });
  useEffect(() => () => finishRef.current(), []);
  const close = (reason?: PopoverCloseReason) => {
    finish();
    onClose(reason);
  };

  const common = {
    open: true,
    anchorRef,
    onOpenChange: (open: boolean, reason?: PopoverCloseReason) => {
      if (!open) close(reason);
    },
    placement: "bottom-start" as const,
    tier: "detached" as const,
    id: quickEditId(id),
    "aria-label": `${QUICK_FIELD_LABEL[field]} for ${item.itemId ?? item.title}`,
  };

  if (field === "due" || field === "start") {
    const prev: DatesValue = { start: item.start, due: item.due, time: item.time };
    return (
      <DatesPicker
        {...common}
        sheet="auto"
        defaultField={field}
        start={prev.start}
        due={prev.due}
        time={prev.time}
        today={today}
        onChange={(next) => {
          if (next.start !== prev.start || next.due !== prev.due || next.time !== prev.time) onSetDates(id, next, prev);
          close("select");
        }}
      />
    );
  }
  if (field === "list") {
    const options = lists.map(listOption);
    // With the filter field: it takes focus, so the arrows and ↵ work from the keyboard, and typing a name finds the list
    return <Select {...common} value={item.listId} width={220} placeholder="Move to List" searchable searchPlaceholder="Move to List…" options={options} onChange={(v) => v !== item.listId && onMoveToList?.(id, v)} />;
  }
  if (field === "priority") {
    return <Select {...common} value={priorityValue(item.priority)} width={184} placeholder="Priority" options={PRIORITY_OPTIONS} onChange={(v) => onSetPriority(id, priorityOf(v), item.priority)} />;
  }
  if (field === "status") {
    // "Status follows List": a Status set by the card's list stays locked here; moving the card changes it.
    const value = statusValue(item.status, item.done);
    const locked = statusLock(lists, linkStatuses, item) !== "free";
    return (
      <Select
        {...common}
        value={value}
        width={locked ? 220 : 200}
        placeholder="Status"
        options={locked ? lockedStatusOptions(value) : STATUS_OPTIONS}
        footer={locked ? <><div className="td-menu-divider" role="separator" /><div className="td-menu-note">Done and Canceled close it here. Move the card to another List for any other Status.</div></> : undefined}
        onChange={(v) => onSetStatus(id, v === NO_VALUE ? null : (v as ItemStatus), item.status)}
      />
    );
  }
  if (field === "labels") {
    return (
      <LabelPicker
        {...common}
        labels={labels}
        value={item.labelIds}
        onCreateLabel={onCreateLabel}
        onEditLabel={onEditLabel}
        onDeleteLabel={onDeleteLabel}
        onChange={(ids) => {
          now.current = ids;
          onSetLabels(id, ids);
        }}
      />
    );
  }
  return (
    <MemberPicker
      {...common}
      members={members}
      value={item.assigneeIds}
      onChange={(ids) => {
        now.current = ids;
        onSetAssignees(id, ids);
      }}
    />
  );
}
