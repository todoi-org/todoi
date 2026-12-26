// CommentComposer — MentionField (auto-growing textarea with @mention completion) + Send. ↵ sends,
// ⇧↵ breaks a line; `replyTo` prefills "@handle " and shows a dismissible "Replying to" line.
import { isComposing } from "../core/shortcuts";
import { mentionDraft, normalizeMention } from "../../../shared/mentions";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type KeyboardEvent, type RefObject } from "react";

import { Avatar } from "../core/Avatar";
import { Button } from "../core/Button";
import { IconButton } from "../core/IconButton";
import { InlineError } from "../core/InlineError";
import { usePickerCursor } from "../core/ItemPicker";
import "./CommentComposer.css";

export interface MentionMember {
  id: string;
  name: string;
  nickname?: string | null;
  src?: string;
  color?: string;
}
export const mentionHandle = (m: MentionMember) => m.nickname || m.name.split(/\s+/)[0] || m.name;

export interface MentionFieldProps {
  value: string;
  onChange: (v: string) => void;
  members?: ReadonlyArray<MentionMember>;
  placeholder?: string;
  rows?: number;
  autoFocus?: boolean;
  onKeyDown?: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  onSubmit?: () => void;
  /** @default true — ↵ submits, ⇧↵ breaks a line */
  submitOnEnter?: boolean;
  listBelow?: boolean;
  "aria-label"?: string;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
  /** Shown inside the field, at its right (the composer's sending indicator) */
  trailing?: ReactNode;
  style?: CSSProperties;
  className?: string;
}

export function MentionField({ value, onChange, members = [], placeholder, rows = 1, autoFocus, onKeyDown, onSubmit, submitOnEnter = true, listBelow, inputRef, trailing, style, className, ...rest }: MentionFieldProps) {
  const own = useRef<HTMLTextAreaElement>(null);
  const ref = inputRef ?? own;
  const [q, setQ] = useState<{ start: number; text: string } | null>(null);
  // After every render, so the field fits its value however it changed: typing, a mention, or the
  // caller (cleared on send, prefilled for a reply).
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  });
  useEffect(() => {
    if (autoFocus && ref.current) {
      ref.current.focus();
      const n = ref.current.value.length;
      ref.current.setSelectionRange(n, n);
    }
  }, [autoFocus, ref]);
  const scan = (text: string, caret: number) => {
    const m = mentionDraft.exec(text.slice(0, caret));
    return m ? { start: caret - m[1]!.length - 1, text: m[1]! } : null;
  };
  const matches = q
    ? members
        .filter((m) => {
          const t = normalizeMention(q.text);
          return !t || [mentionHandle(m), m.name, m.nickname].filter(Boolean).some((s) => normalizeMention(String(s)).startsWith(t) || normalizeMention(m.name).includes(t));
        })
        .slice(0, 6)
    : [];
  const insert = (m: MentionMember) => {
    if (!q) return;
    const el = ref.current;
    const caret = el ? el.selectionStart : value.length;
    const h = `@${mentionHandle(m)} `;
    const next = value.slice(0, q.start) + h + value.slice(caret);
    onChange(next);
    setQ(null);
    requestAnimationFrame(() => {
      if (el) {
        el.focus();
        el.setSelectionRange(q.start + h.length, q.start + h.length);
      }
    });
  };
  // The field stays a (multi-line) textbox, which carries aria-autocomplete/controls/activedescendant
  // but not the combobox role or aria-expanded; the listbox is rendered only while it has matches.
  const cursor = usePickerCursor(matches, (m) => m.id, insert);
  return (
    <div className={["td-mention-field", className ?? ""].join(" ").trim()} data-trailing={trailing ? "true" : undefined} style={style}>
      {matches.length ? (
        <div className="td-mention-field-list" {...cursor.listboxProps} aria-label="People" data-below={listBelow ? "true" : undefined}>
          {matches.map((m, i) => (
            <button key={m.id} type="button" className="td-mention-field-option" {...cursor.optionProps(m, i)} onMouseDown={(e) => e.preventDefault()}>
              <Avatar name={m.name} src={m.src} color={m.color} size={20} />
              {m.name}
              <span className="td-mention-field-sub">@{mentionHandle(m)}</span>
            </button>
          ))}
        </div>
      ) : null}
      <textarea
        ref={ref}
        className="td-mention-field-textarea"
        rows={rows}
        value={value}
        placeholder={placeholder}
        aria-label={rest["aria-label"] ?? "Comment"}
        aria-autocomplete="list"
        aria-controls={matches.length ? cursor.listboxProps.id : undefined}
        aria-activedescendant={cursor.activeId}
        onChange={(e) => {
          onChange(e.target.value);
          setQ(scan(e.target.value, e.target.selectionStart));
          cursor.reset();
        }}
        onKeyDown={(e) => {
          if (isComposing(e)) return;
          if (matches.length) {
            if (e.key === "Tab") {
              e.preventDefault();
              cursor.pick();
              return;
            }
            if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter") {
              cursor.onKeyDown(e);
              return;
            }
          }
          if (e.key === "Escape" && q) {
            e.stopPropagation();
            setQ(null);
            return;
          }
          if (submitOnEnter && e.key === "Enter" && !e.shiftKey && !(e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            onSubmit?.();
            return;
          }
          if (e.key.length === 1) e.stopPropagation();
          onKeyDown?.(e);
        }}
        onBlur={() => setTimeout(() => setQ(null), 0)}
        onClick={(e) => setQ(scan(e.currentTarget.value, e.currentTarget.selectionStart))}
      />
      {trailing}
    </div>
  );
}

export interface CommentComposerProps {
  value: string;
  onChange: (v: string) => void;
  onSubmit: (text: string) => void;
  members?: ReadonlyArray<MentionMember>;
  placeholder?: string;
  autoFocus?: boolean;
  replyTo?: string | null;
  onCancelReply?: () => void;
  sendLabel?: string;
  /** A send is in flight: the text stays, Send waits */
  pending?: boolean;
  /** Why the last send failed; the text stays and Send retries */
  error?: string | null;
  style?: CSSProperties;
}

export function CommentComposer({ value, onChange, onSubmit, members = [], placeholder = "Write a Comment…", autoFocus, replyTo, onCancelReply, sendLabel = "Send", pending, error, style }: CommentComposerProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (replyTo && ref.current) {
      ref.current.focus();
      const n = ref.current.value.length;
      ref.current.setSelectionRange(n, n);
    }
  }, [replyTo]);
  const can = !!value.trim() && !pending;
  return (
    // Suggest shortcuts: the Item window's keys while typing here (Escape closes the window; ↵ send is the foot's)
    <div className="td-composer" style={style} data-td-hint="overlay-comment">
      {replyTo ? (
        <span className="td-composer-reply">
          Replying to <b>{replyTo}</b>
          {onCancelReply ? <IconButton name="x" label="Stop replying" size={20} iconSize={12} onClick={onCancelReply} /> : null}
        </span>
      ) : null}
      <MentionField
        inputRef={ref}
        value={value}
        onChange={onChange}
        members={members}
        placeholder={placeholder}
        autoFocus={autoFocus}
        onSubmit={() => can && onSubmit(value.trim())}
        // While it sends, a small spinner inside the field says so, in the row the text was typed in
        trailing={
          pending ? (
            <span className="td-composer-sending" aria-hidden="true">
              <span className="td-composer-spinner" />
            </span>
          ) : null
        }
      />
      {/* Always there, so a screen reader hears "Sending…" when it appears */}
      <span className="td-sr-only" role="status">
        {pending ? "Sending…" : ""}
      </span>
      {value.trim() && !pending ? (
        <div className="td-composer-foot">
          <Button
            variant="primary"
            disabled={!can}
            onClick={() => {
              onSubmit(value.trim());
              // Send steps aside while the Comment goes: the field takes the focus it held, ready for the next one
              ref.current?.focus();
            }}
          >
            {error ? "Retry" : sendLabel}
          </Button>
          <span className="td-composer-hint">↵ send · ⇧↵ new line · @ mention</span>
        </div>
      ) : null}
      <InlineError message={error} />
    </div>
  );
}
