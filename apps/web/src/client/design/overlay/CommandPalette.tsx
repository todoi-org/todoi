// CommandPalette — Ctrl/Cmd+K: jump to any item by key, title or list, or run a command. A query lists the
// commands it matches above the items; ">" lists every command. A Base UI Dialog with the palette look
// (560px, 12vh from the top). Spec: DESIGN.md › Command palette.
import { isComposing } from "../core/shortcuts";
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { useId, useRef, useState } from "react";

import { Icon, type IconName } from "../core/Icon";
import { Keys } from "../core/ShortcutHint";
import { useToastHost } from "../core/ToastPortal";
import "./CommandPalette.css";
import "../core/kbd.css";

export interface PaletteItem {
  id: string;
  /** Where the item lives (null = Inbox), carried back to `onSelect` */
  projectId?: string | null;
  title: string;
  itemId?: string;
  listName?: string;
  done?: boolean;
}

/** Something the palette can do: go somewhere, switch a view, open a menu */
export interface PaletteCommand {
  id: string;
  title: string;
  icon?: IconName;
  /** Its shortcut, as the ? dialog writes it: ["G", "then", "B"] */
  keys?: ReadonlyArray<string>;
  /** More words a query can find it by */
  keywords?: string;
  run: () => void;
}

/** With a query, this many matching commands sit above the items; ">" lists them all */
const COMMANDS_WITH_ITEMS = 5;

export interface CommandPaletteProps {
  open: boolean;
  items: PaletteItem[];
  /** What the palette can run besides opening an item */
  commands?: ReadonlyArray<PaletteCommand>;
  onSelect?: (id: string, item: PaletteItem) => void;
  onClose: () => void;
  /** The query as typed — for items fetched per query */
  onQueryChange?: (query: string) => void;
  /** State of those per-query items: a "Searching…" or failure line instead of a false "No Items" */
  status?: "idle" | "loading" | "offline" | "error" | "ready";
  /** Shown when there is no query and nothing to list */
  emptyHint?: string;
  /** @default "Jump to an item…", or "Jump to an item or run a command…" with commands */
  placeholder?: string;
}

export function CommandPalette({ open, onClose, ...body }: CommandPaletteProps) {
  // Unmount in the same commit as the next dialog. During an exit transition the input
  // would still be a valid return target if that dialog closed immediately.
  if (!open) return null;
  return (
    <BaseDialog.Root open onOpenChange={(o) => !o && onClose()}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="td-command-palette-backdrop" />
        <BaseDialog.Viewport className="td-command-palette-viewport">
          {/* The popup unmounts on close, so the query and cursor start fresh every time */}
          <PaletteBody onClose={onClose} {...body} />
        </BaseDialog.Viewport>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}

function PaletteBody({ items, commands, onSelect, onClose, onQueryChange, status, emptyHint, placeholder = commands?.length ? "Jump to an Item or run a command…" : "Jump to an Item…" }: Omit<CommandPaletteProps, "open">) {
  const [popupEl, setPopupEl] = useState<HTMLElement | null>(null);
  useToastHost(popupEl);
  const [q, setQ] = useState("");
  const [cur, setCur] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  // ">" asks for commands only; the rest of the query filters them.
  const commandsOnly = !!commands?.length && q.trimStart().startsWith(">");
  const needle = (commandsOnly ? q.trimStart().slice(1) : q).trim().toLowerCase();
  const commandHits = !commands?.length || (!needle && !commandsOnly) ? [] : commands.filter((c) => !needle || `${c.title} ${c.keywords ?? ""}`.toLowerCase().includes(needle)).slice(0, commandsOnly ? undefined : COMMANDS_WITH_ITEMS);
  const hits = commandsOnly ? [] : (needle ? items.filter((it) => it.title.toLowerCase().includes(needle) || it.itemId?.toLowerCase().includes(needle) || it.listName?.toLowerCase().includes(needle)) : items).slice(0, 50);
  const total = commandHits.length + hits.length;
  const sel = Math.min(cur, Math.max(0, total - 1));
  const move = (d: number) => {
    if (!total) return;
    const n = (sel + d + total) % total;
    setCur(n);
    const l = listRef.current;
    const el = document.getElementById(`${listId}-opt-${n}`);
    if (el && l) {
      if (el.offsetTop < l.scrollTop) l.scrollTop = n === 0 ? 0 : el.offsetTop;
      else if (el.offsetTop + el.offsetHeight > l.scrollTop + l.clientHeight) l.scrollTop = el.offsetTop + el.offsetHeight - l.clientHeight;
    }
  };
  const pick = (it: PaletteItem) => {
    onSelect?.(it.id, it);
    onClose();
  };
  /** Closed first, so a command that opens a menu or moves focus acts on the page */
  const run = (c: PaletteCommand) => {
    onClose();
    c.run();
  };
  const enter = () => {
    const command = commandHits[sel];
    const item = hits[sel - commandHits.length];
    if (command) run(command);
    else if (item) pick(item);
  };
  // Base UI has recorded the opener by now. Focus before the next animation frame
  // so keystrokes immediately following ⌘K land in the query.
  const focusQuery = () => {
    inputRef.current?.focus({ preventScroll: true });
    return false;
  };
  return (
    <BaseDialog.Popup ref={setPopupEl} className="td-command-palette" aria-label="Jump to Item" initialFocus={focusQuery}>
            <div className="td-command-palette-input">
              <Icon name="search" size={18} />
              <input
                ref={inputRef}
                value={q}
                placeholder={placeholder}
                onChange={(e) => {
                  setQ(e.target.value);
                  onQueryChange?.(e.target.value.trimStart().startsWith(">") && commands?.length ? "" : e.target.value);
                  setCur(0);
                }}
                onKeyDown={(e) => {
                  if (isComposing(e)) return;
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    move(1);
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    move(-1);
                  } else if (e.key === "Enter") {
                    e.preventDefault();
                    enter();
                  }
                }}
                aria-label={placeholder}
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={total > 0}
                aria-controls={total ? listId : undefined}
                aria-activedescendant={total ? `${listId}-opt-${sel}` : undefined}
                spellCheck={false}
              />
            </div>
            {total ? (
              <div className="td-command-palette-list" ref={listRef} id={listId} role="listbox" aria-label={commandHits.length ? "Commands and Items" : "Items"}>
                {commandHits.length && hits.length ? <div className="td-command-palette-heading" role="presentation">Commands</div> : null}
                {commandHits.map((c, i) => (
                  <button key={c.id} id={`${listId}-opt-${i}`} type="button" className="td-command-palette-row" data-command="" role="option" aria-selected={i === sel} onMouseEnter={() => setCur(i)} onClick={() => run(c)}>
                    <Icon name={c.icon ?? "chevron-right"} size={16} className="td-command-palette-icon" />
                    <span className="td-command-palette-title">{c.title}</span>
                    {c.keys ? <Keys keys={c.keys} className="td-command-palette-keys" /> : null}
                  </button>
                ))}
                {commandHits.length && hits.length ? <div className="td-command-palette-heading" role="presentation">Items</div> : null}
                {hits.map((it, n) => {
                  const i = n + commandHits.length;
                  return (
                    <button key={it.id} id={`${listId}-opt-${i}`} type="button" className="td-command-palette-row" role="option" aria-selected={i === sel} onMouseEnter={() => setCur(i)} onClick={() => pick(it)}>
                      <span className="td-command-palette-title" data-done={it.done ? "true" : undefined}>
                        {it.title}
                      </span>
                      {it.listName ? <span className="td-command-palette-list-name">{it.listName}</span> : null}
                      {it.itemId ? <span className="td-command-palette-id">{it.itemId}</span> : null}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="td-command-palette-empty" aria-live="polite" data-tone={needle && !commandsOnly && (status === "error" || status === "offline") ? "error" : undefined}>
                {commandsOnly ? `No commands match “${needle}”` : !needle ? (emptyHint ?? "No Items yet") : status === "loading" ? "Searching…" : status === "offline" ? "You’re offline. Item search needs a connection." : status === "error" ? "Couldn’t search Items. Try again in a moment." : `No Items match “${q.trim()}”`}
              </div>
            )}
            <div className="td-command-palette-foot">
              <span>
                <kbd className="td-kbd">↑↓</kbd> navigate
              </span>
              <span>
                <kbd className="td-kbd">↵</kbd> open
              </span>
              <span>
                <kbd className="td-kbd">esc</kbd> close
              </span>
              {commands?.length ? (
                <span className="td-command-palette-foot-end">
                  <kbd className="td-kbd">&gt;</kbd> commands
                </span>
              ) : null}
            </div>
    </BaseDialog.Popup>
  );
}
