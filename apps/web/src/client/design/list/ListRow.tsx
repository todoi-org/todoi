// ListRow — one item as a flat row: circle checkbox (in the Inbox: the read dot), wrapping title, then right-pinned labels,
// badges, the blocked ban, due pill, repeat glyph, priority flag and side-by-side avatars (one group that may wrap), and
// after it the mono key (click copies), which stays on the first line. A six-dot grip hangs left of it on hover.
// Subitems render beneath as indented rows. Spec: DESIGN.md › List view, Notifications.
import { useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent, type Ref, type RefObject, type SyntheticEvent } from "react";

const stack = (n: number) => ({ "--td-z": n }) as CSSProperties;

import { isReadOnly } from "../auth/GuestBar";
import { DueDatePill, type DueState } from "../board/DueDatePill";
import { LabelChip } from "../board/LabelChip";
import { Avatar } from "../core/Avatar";
import { BlockedBadge } from "../core/BlockedBadge";
import { Checkbox } from "../core/Checkbox";
import { COPY_FAILED, copyIcon, useCopy } from "../core/clipboard";
import { Icon, type IconName } from "../core/Icon";
import { IconButton } from "../core/IconButton";
import { Popover, PopoverClose, usePopover } from "../core/Popover";
import { PRIORITY_COLORS } from "../core/priorities";
import { isComposing, SHORTCUTS } from "../core/shortcuts";
import { StatusChip } from "../core/StatusChip";
import type { StatusLike } from "../core/statuses";
import { titleText } from "../core/text";
import "./ListRow.css";

export type RowLabel = string | { color: string; text?: string };
export type RowPerson = string | { name: string; src?: string; color?: string };
export type RowPriority = "Urgent" | "High" | "Medium" | "Low";

export interface ListRowProps {
  title: string;
  /** Short key, e.g. "MP-112" */
  itemId?: string;
  /** @default true */
  showId?: boolean;
  labels?: RowLabel[];
  done?: boolean;
  /** Closed as Canceled: the box shows a neutral cross instead of the check */
  canceled?: boolean;
  onDone?: (done: boolean) => void;
  /** Due date text, e.g. "Jan 10, 2020" */
  due?: string;
  dueState?: DueState;
  /** The Item waits on another that is still open: the hint of the red ban before the due date ("Blocked by HE-115 · …") */
  blocked?: string;
  /** The recurrence as a sentence */
  repeat?: string;
  /** Checkbox holds the check for 650ms @default !!repeat */
  recurring?: boolean;
  /** Created-date text (Inbox rows) */
  created?: string;
  attachments?: number;
  priority?: RowPriority;
  assignees?: RowPerson[];
  status?: StatusLike;
  subitems?: Array<Omit<ListRowProps, "subitems" | "sub">>;
  /** In place of the Subitem rows (Appearance › Show Subitems off): the card's "2 of 5" Subitems badge */
  subitemCount?: { done: number; total: number };
  selected?: boolean;
  /** Internal: renders the row as an indented subitem */
  sub?: boolean;
  /** Makes the row draggable (data-drag-id) */
  dragId?: string;
  /** With dragId: a grip hangs in the margin left of the row while it is hovered (ListView leaves it the room) */
  grip?: boolean;
  /** Inbox: not opened yet */
  unread?: boolean;
  /** What leads the row: the Done checkbox, the Inbox's read dot (a button that marks the row read or unread), or
   * nothing (an Inbox subitem). The Inbox shows no Status. @default "done" */
  lead?: "done" | "read" | "none";
  /** lead "read": the dot was pressed */
  onToggleRead?: () => void;
  /** An unsaved description or comment waits for this Item: a pencil badge says so */
  draft?: boolean;
  /** Notification: who it came from */
  /** Who an Inbox notification came from: a person (avatar), or todoi itself (the kind's glyph and label) */
  from?: { name?: string; src?: string; color?: string; icon?: IconName; label?: string };
  /** Notification: the item it is about — its key opens that item */
  about?: { key: string; title?: string; onOpen?: () => void };
  onClick?: (e: SyntheticEvent) => void;
  /** Inline rename: a double-click on the title text, or E on the focused row, turns it into an editable field with the caret at the end. Enter or blur saves a changed, non-empty title, Esc reverts. A single click on the title still opens through onClick, after TITLE_DOUBLE_CLICK_MS (a second press cancels it); a tap, Ctrl/Cmd/Shift+click and read-only views reach onClick at once. */
  onRename?: (title: string) => void;
  style?: CSSProperties;
  /** The row's outer element, for a list that measures its rows (VirtualRows) */
  rowRef?: Ref<HTMLDivElement>;
  /** todoi's find in a long list (ListFind): a match, or the current one */
  findState?: "hit" | "current";
}

function RowKey({ itemId }: { itemId: string }) {
  const [copied, doCopy] = useCopy();
  const copy = (e: MouseEvent) => {
    e.stopPropagation();
    void doCopy(itemId);
  };
  return (
    <button type="button" className={"td-list-row-key td-list-row-idkey" + (copied !== "idle" ? " is-copied" : "")} title={copied === "failed" ? COPY_FAILED : `Click to copy ${itemId}`} aria-label={`Copy ${itemId}`} onClick={copy} onKeyDown={(e) => e.stopPropagation()}>
      <span className="td-list-row-key-text">{itemId}</span>
      <span className="td-list-row-key-icon" aria-hidden>
        <Icon name={copyIcon(copied, "copy")} size={12} />
      </span>
    </button>
  );
}

function AboutKey({ about }: { about: NonNullable<ListRowProps["about"]> }) {
  return (
    <button
      type="button"
      className="td-list-row-key td-list-row-about"
      title={`Open ${about.key}${about.title ? `: ${about.title}` : ""}`}
      aria-label={`Open ${about.key}`}
      onClick={(e) => {
        e.stopPropagation();
        about.onOpen?.();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <span className="td-list-row-key-text">{about.key}</span>
      <span className="td-list-row-key-icon" aria-hidden>
        <Icon name="arrow-up-right" size={12} />
      </span>
    </button>
  );
}

/** A row fans its labels out while hovered or focused: the group keeps the width it has at rest (--td-labels-rest) and
 * the labels spread out over the end of the title, so the title never rewraps and the rows below stay put. */
function useRestWidth(): RefObject<HTMLSpanElement | null> {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      if (!el.closest(".td-list-row")?.matches(":hover, :focus-visible")) el.style.setProperty("--td-labels-rest", `${el.getBoundingClientRect().width}px`);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return ref;
}

function RowLabels({ labels, title }: { labels: RowLabel[]; title: string }) {
  const { open, setOpen } = usePopover();
  const ref = useRestWidth();
  const values = labels.map((l) => (typeof l === "string" ? { color: l, text: l } : l));
  return (
    <span ref={ref} className="td-list-row-labels" title={values.map((l) => l.text ?? l.color).join(", ")} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      {values.map((l, i) => (
        <LabelChip key={i} color={l.color} text={l.text ?? l.color} size="sm" className={"td-list-row-label" + (i >= 3 ? " td-list-row-label-extra" : "")} style={stack(values.length - i + 1)} />
      ))}
      {values.length > 3 ? (
        <Popover
          open={open}
          onOpenChange={setOpen}
          role="dialog"
          aria-label={`Labels for ${title}`}
          tier="detached"
          width={280}
          trigger={<button type="button" className="td-list-row-label td-list-row-label-more" aria-label={`${values.length - 3} more labels`}>+{values.length - 3}</button>}
        >
          <div className="td-row-label-panel">
            <div className="td-row-label-head">
              <strong>Labels</strong>
              <PopoverClose render={<IconButton name="x" label="Close labels" size={28} />} />
            </div>
            <div className="td-row-label-list">
              {values.map((l, i) => <LabelChip key={i} color={l.color} text={l.text ?? l.color} size="sm" />)}
            </div>
          </div>
        </Popover>
      ) : null}
    </span>
  );
}

/**
 * How long a click on the title waits for a second one before it opens the Item: a double-click renames.
 * The wait ends early in the usual case: a second press cancels it, so only a lone click pays it.
 */
export const TITLE_DOUBLE_CLICK_MS = 250;

/**
 * The one title click waiting to open, for every row: any later press or key anywhere cancels it, so it never opens
 * over what came next (another row's click, Enter on another row, a checkbox). Returns its cancel.
 */
let pendingOpen: (() => void) | undefined;
function armOpen(open: () => void): () => void {
  pendingOpen?.();
  const cancel = () => {
    clearTimeout(timer);
    document.removeEventListener("pointerdown", cancel, true);
    document.removeEventListener("keydown", cancel, true);
    if (pendingOpen === cancel) pendingOpen = undefined;
  };
  const timer = setTimeout(() => {
    cancel();
    open();
  }, TITLE_DOUBLE_CLICK_MS);
  document.addEventListener("pointerdown", cancel, true);
  document.addEventListener("keydown", cancel, true);
  pendingOpen = cancel;
  return cancel;
}

/**
 * Inline title edit: a click on the title opens the Item like the rest of the row, a double-click (or E on the focused
 * row) turns the title into a plain-text contentEditable field. Enter or blur saves a changed, non-empty title, Esc reverts.
 */
function useTitleEdit(title: string, onRename?: (title: string) => void, onOpen?: (e: SyntheticEvent) => void) {
  const [editing, setEditing] = useState(false);
  const field = useRef<HTMLSpanElement>(null);
  const settled = useRef(false);
  const seeded = useRef(false);
  // A mouse click on the title waits TITLE_DOUBLE_CLICK_MS for a second one; a tap, a pen or a read-only view opens at once.
  const opening = useRef<(() => void) | undefined>(undefined);
  // The wait ran out and the Item opened: the late second click of a slow double-click must not also rename.
  const opened = useRef(false);
  const pointer = useRef("mouse");
  useEffect(() => () => opening.current?.(), []);
  // Entering edit mode seeds the field once; later title changes must not rewrite what is being typed.
  useLayoutEffect(() => {
    const el = field.current;
    if (!editing || !el) {
      seeded.current = false;
      return;
    }
    if (seeded.current) return;
    seeded.current = true;
    settled.current = false;
    el.textContent = title;
    el.focus();
    const selection = window.getSelection();
    selection?.selectAllChildren(el);
    selection?.collapseToEnd();
  }, [editing, title]);
  const finish = (save: boolean, refocus: boolean) => {
    if (settled.current) return;
    settled.current = true;
    const el = field.current;
    const value = el?.textContent?.replace(/\s+/g, " ").trim() ?? "";
    const row = el?.closest<HTMLElement>(".td-list-row");
    setEditing(false);
    if (save && value && value !== title) onRename?.(value);
    if (refocus) row?.focus();
  };
  // A modified click (selection) or a read-only view is the row's own click, at once.
  const plain = (e: MouseEvent) => !(e.metaKey || e.ctrlKey || e.shiftKey || isReadOnly(e.currentTarget as Element));
  const onPointerDown = (e: PointerEvent) => {
    pointer.current = e.pointerType;
    // A second press (on its way to a double-click) has already cancelled the first click's open: armOpen listens for it.
  };
  const onClick = (e: MouseEvent) => {
    if (!plain(e) || pointer.current !== "mouse") return;
    e.stopPropagation();
    // The second click of a double-click: onDoubleClick renames.
    if (e.detail > 1 || !onOpen) return;
    opened.current = false;
    opening.current = armOpen(() => {
      opened.current = true;
      onOpen(e);
    });
  };
  const start = () => {
    opening.current?.();
    setEditing(true);
  };
  const onDoubleClick = (e: MouseEvent) => {
    if (!plain(e) || pointer.current !== "mouse") return;
    e.stopPropagation();
    // Slower than the wait: the first click has opened the Item, so this one renames nothing behind it.
    if (opened.current) return;
    start();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (isComposing(e)) return;
    e.stopPropagation();
    if (e.key === "Enter") {
      e.preventDefault();
      finish(true, true);
    } else if (e.key === "Escape") {
      e.preventDefault();
      finish(false, true);
    }
  };
  // A title is one line of text: paste plain text, whitespace collapsed.
  const onPaste = (e: ClipboardEvent) => {
    e.preventDefault();
    const text = e.clipboardData.getData("text/plain").replace(/\s+/g, " ");
    const selection = window.getSelection();
    if (!text || !selection?.rangeCount) return;
    const range = selection.getRangeAt(0);
    range.deleteContents();
    const node = document.createTextNode(text);
    range.insertNode(node);
    range.setStartAfter(node);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
  };
  const node = editing ? (
    <span ref={field} className="td-list-row-title-text is-editing" role="textbox" dir="auto" aria-label="Item title" contentEditable suppressContentEditableWarning onClick={(e) => e.stopPropagation()} onKeyDown={onKeyDown} onPaste={onPaste} onBlur={() => finish(true, false)} />
  ) : onRename ? (
    <span className="td-list-row-title-text is-editable" dir="auto" onPointerDown={onPointerDown} onClick={onClick} onDoubleClick={onDoubleClick}>
      {titleText(title)}
    </span>
  ) : (
    titleText(title)
  );
  // E on the focused row renames in place, as a double-click does; without onRename, E is the view's.
  return { editing, node, start: onRename ? start : undefined };
}

const personOf = (p: RowPerson) => (typeof p === "string" ? { name: p } : p);

export function ListRow({ title, itemId, showId = true, labels = [], done, canceled, onDone, due, dueState = "default", blocked, repeat, recurring = !!repeat, created, attachments, draft, priority, assignees = [], status, subitems, subitemCount, sub, selected, dragId, grip, unread, lead = "done", onToggleRead, from, about, onClick, onRename, style, rowRef, findState }: ListRowProps) {
  const hasSubs = !sub && !!subitems?.length;
  const titleEdit = useTitleEdit(title, onRename, onClick);
  const stop = (e: SyntheticEvent) => e.stopPropagation();
  const row = (
    <div
      className={"td-list-row" + (sub ? " td-list-row-sub" : "") + (unread && !sub ? " is-unread" : "")}
      // The list / listitem pattern: the row is a focusable list item (roving tabindex via KeyNav) whose
      // controls — checkbox, key, ⋯ — stay real buttons; a widget role here would nest interactives.
      role={hasSubs ? undefined : "listitem"}
      tabIndex={0}
      data-selected={selected ? "true" : undefined}
      data-lead={lead === "done" ? undefined : lead}
      draggable={dragId && !titleEdit.editing ? true : undefined}
      data-drag-id={dragId}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if ((e.key === "Enter" || e.key === " ") && onClick) {
          e.preventDefault();
          onClick(e);
        } else if (titleEdit.start && SHORTCUTS.itemAction(e) === "edit" && !isReadOnly(e.currentTarget)) {
          // E renames in place; KeyNav (the view's E: open the Item with its title ready) never sees it.
          e.preventDefault();
          e.stopPropagation();
          titleEdit.start();
        }
      }}
      style={sub ? style : undefined}
    >
      {selected ? <span className="td-sr-only">Selected</span> : null}
      {lead === "done" ? (
        <span className="td-list-row-check" onClick={stop}>
          <Checkbox checked={!!done} canceled={canceled} onChange={(v) => onDone?.(v)} shape="circle" recurring={recurring} aria-label={canceled && done ? "Reopen (Canceled)" : done ? "Mark not done" : "Mark done"} />
        </span>
      ) : lead === "read" ? (
        <button
          type="button"
          className="td-list-row-read"
          data-unread={unread ? "true" : undefined}
          title={unread ? "Mark as read" : "Mark as unread"}
          aria-label={unread ? "Unread: mark as read" : "Mark as unread"}
          onClick={(e) => {
            e.stopPropagation();
            onToggleRead?.();
          }}
          onKeyDown={(e) => e.stopPropagation()}
        />
      ) : null}
      {from ? (
        <span className="td-list-row-from" title={from.name ? `From ${from.name}` : from.label ? `${from.label} · from Todoi` : "From Todoi"}>
          {from.name ? (
            <Avatar name={from.name} src={from.src} color={from.color} size={20} />
          ) : (
            <span className="td-list-row-apptile td-notification-mark">
              <Icon name={from.icon ?? "sparkle"} size={12} />
            </span>
          )}
        </span>
      ) : null}
      <span className="td-list-row-title" dir="auto">{titleEdit.node}</span>
      {/* Only says that the row drags: the whole row does, and Ctrl/⌘+↑↓ moves it by keyboard. Neither first nor last: the row's content starts at its
          checkbox and ends at its key (Minimal styles the first child) */}
      {dragId && grip && !titleEdit.editing ? (
        <span className="td-list-row-grip" aria-hidden="true" onClick={stop} />
      ) : null}
      <span className="td-list-row-end">
        {status ? (
          <span className="td-list-row-cell">
            <StatusChip status={status} />
          </span>
        ) : null}
        {labels.length ? <RowLabels labels={labels} title={title} /> : null}
        {subitemCount?.total ? (
          <span className="td-list-row-badge" data-complete={subitemCount.done === subitemCount.total ? "true" : undefined} title={subitemCount.done === subitemCount.total ? `Subitems: all ${subitemCount.total} complete` : `Subitems: ${subitemCount.done} of ${subitemCount.total} complete`}>
            <Icon name="square-check-big" size={14} />
            {subitemCount.done} of {subitemCount.total}
          </span>
        ) : null}
        {draft ? (
          <span className="td-list-row-badge td-draft-badge" title="Unsaved draft">
            <Icon name="pencil" size={14} />
            <span className="td-sr-only">Unsaved draft</span>
          </span>
        ) : null}
        {attachments ? (
          <span className="td-list-row-badge" title="Attachments">
            <Icon name="paperclip" size={14} />
            {attachments}
          </span>
        ) : null}
        {created && !about?.key ? (
          <span className="td-list-row-badge" title={`Created ${created}`}>
            <Icon name="calendar-plus" size={14} />
            {created}
          </span>
        ) : null}
        {blocked ? <BlockedBadge hint={blocked} className="td-list-row-badge" /> : null}
        {due ? (
          <span className="td-list-row-cell">
            <DueDatePill date={due} state={dueState} />
          </span>
        ) : null}
        {repeat ? (
          <span className="td-list-row-badge" title={`Repeats: ${repeat}`}>
            <Icon name="repeat" size={14} />
          </span>
        ) : null}
        {priority ? (
          <span className="td-list-row-badge" data-priority={priority.toLowerCase()} role="img" aria-label={`${priority} priority`} title={`Priority: ${priority}`}>
            <Icon name="flag" size={14} color={PRIORITY_COLORS[priority]} style={{ fill: PRIORITY_COLORS[priority] }} />
          </span>
        ) : null}
        {assignees.length ? (
          <span className="td-list-row-avatars" title={assignees.map((a) => personOf(a).name).join(", ")}>
            {assignees.map((a, i) => {
              const o = personOf(a);
              return (
                <span key={i} className={"td-list-row-avatar" + (i >= 2 ? " td-list-row-avatar-extra" : "")}>
                  <Avatar name={o.name} src={o.src} color={o.color} size={20} />
                </span>
              );
            })}
            {assignees.length > 2 ? (
              <span className="td-list-row-avatar td-list-row-avatar-more" aria-label={`${assignees.length - 2} more assignees`}>
                +{assignees.length - 2}
              </span>
            ) : null}
          </span>
        ) : null}
        {about?.key ? (
          <span className="td-list-row-cell td-list-row-aboutcell">
            {created ? (
              <span className="td-list-row-badge" title={`Created ${created}`}>
                <Icon name="calendar-plus" size={14} />
                {created}
              </span>
            ) : null}
            <AboutKey about={about} />
          </span>
        ) : null}
      </span>
      {/* A sibling of the meta group, not a member: the group may wrap under a long title, the key stays on the first line. */}
      {itemId && showId ? <RowKey itemId={itemId} /> : null}
    </div>
  );
  if (!hasSubs) {
    return sub ? (
      row
    ) : (
      <div ref={rowRef} className={"td-list-row-group" + (selected ? " is-selected" : "")} data-find={findState} style={style}>
        {row}
      </div>
    );
  }
  return (
    <div ref={rowRef} className={"td-list-row-group" + (selected ? " is-selected" : "")} data-find={findState} role="listitem" style={style}>
      {row}
      <div className="td-list-row-subs" role="list" aria-label={`Subitems of ${title}`}>
        {subitems!.map((s, i) => (
          <ListRow key={s.itemId ?? i} {...s} sub showId={s.showId ?? showId} lead={s.lead ?? (lead === "done" ? "done" : "none")} />
        ))}
      </div>
    </div>
  );
}
