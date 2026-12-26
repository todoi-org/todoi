// IconPicker — the list-icon chooser: a compact basic set (a Project's: its first eleven glyphs) with a "…" tile that expands into the
// searchable grouped catalogue. Below it, the picker has a row of icon colors (IconColorRow): an Automatic swatch, then the theme's eleven (ICON_COLORS, `--icon-<name>`); ListIconPicker wires it for a
// List, the sidebar's ⋯ › Change icon for a Project. Without onColorChange (a project in Minimal, which draws no project
// colors) the row is "Automatic", which drops the override. Renders inside a Popover (ListSection) or as the Icon sub-view
// of the list-actions menu. Spec: DESIGN.md › Icon picker.
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";

import { Tooltip } from "./Tooltip";
import { Icon, type IconName } from "./Icon";
import { LUCIDE_ICONS } from "./icons";
import { ICON_COLORS, type IconColor } from "../../../shared/enums";
import { iconColorVar } from "../board/listIcons";
import "./Menu.css";
import "./IconPicker.css";

/** The basic set: the status family the automatic name→icon rules use. */
export const LIST_ICON_BASIC: ReadonlyArray<IconName> = ["circle", "circle-dashed", "circle-todo", "circle-dot", "circle-check", "circle-ellipsis", "circle-pause", "circle-alert", "circle-x", "archive", "infinity"];

const CATALOGUE: ReadonlyArray<[string, string[]]> = [
  ["Status", ["circle", "circle-dashed", "circle-todo", "circle-dot", "circle-check", "circle-ellipsis", "circle-pause", "circle-alert", "circle-x", "infinity", "circle-slash-2", "circle-off", "check-check", "loader", "hourglass", "timer", "clock"]],
  ["Work", ["inbox", "archive", "flag", "milestone", "rocket", "send", "pencil", "eye", "wrench", "hammer", "bug", "test-tube", "shield-check", "git-branch", "package", "truck", "list-todo", "kanban", "layers", "layout-grid", "calendar", "repeat", "target", "trophy", "chart-line", "presentation", "clipboard-list", "handshake", "code", "terminal"]],
  ["Objects", ["star", "heart", "bookmark", "lightbulb", "sparkle", "zap", "gift", "coffee", "book-open", "file-text", "folder", "mail", "message-square", "phone", "camera", "image", "music", "palette", "megaphone", "globe", "map-pin", "building-2", "briefcase", "shopping-cart", "credit-card", "tag", "hash", "users", "user", "smile", "leaf", "sun", "moon", "cloud", "umbrella", "flame", "snowflake", "anchor", "compass", "plane", "car", "bike", "pin", "bell", "key", "lock", "link", "scissors", "pen-tool", "flask-conical", "microscope", "tent", "house", "baby", "paw-print", "sprout", "utensils", "wallet", "piggy-bank", "store", "dumbbell", "heart-pulse", "graduation-cap", "gamepad-2"]],
];
const known = (n: string): n is IconName => n in LUCIDE_ICONS || n === "circle-todo" || n === "sparkle";
/** [groupLabel, names[]] for the expanded catalogue — only glyphs the icon map carries. */
export const LIST_ICON_GROUPS: ReadonlyArray<[string, IconName[]]> = CATALOGUE.map(([g, names]) => [g, names.filter(known)]);

const LABELS: Record<string, string> = { circle: "None", "circle-dashed": "New", "circle-todo": "To-do", "circle-dot": "Doing", infinity: "Ongoing", "circle-check": "Done", "circle-ellipsis": "In review", "circle-pause": "On hold", "circle-alert": "Blocked", "circle-x": "Canceled", "circle-slash-2": "Skipped", "circle-off": "Off", archive: "Backlog", "check-check": "Double check", "building-2": "Building", "gamepad-2": "Games", house: "Home" };
/** Human label for a tile ("circle-dashed" → "New", "book-open" → "Book open"). */
export const iconLabel = (n: string) => LABELS[n] ?? (n.charAt(0).toUpperCase() + n.slice(1)).replace(/-/g, " ");

const TILE_SEL = "button.td-icon-picker-option";
const SWATCH_SEL = "button.td-icon-picker-swatch";

export interface IconPickerProps {
  /** The explicit override, or null when the list uses its automatic icon */
  value?: IconName | null;
  /** The icon the list name produces on its own @default "circle" */
  autoIcon?: IconName;
  autoLabel?: string;
  /** Picked name, or null when the Automatic row is chosen */
  onChange?: (icon: IconName | null) => void;
  /** The picked icon color, or null when it follows the name or Status */
  color?: IconColor | null;
  /** The automatic color as CSS, worn by the Automatic swatch */
  autoColor?: string;
  /** Given, the picker offers the color row instead of the Automatic row; null = Automatic */
  onColorChange?: (color: IconColor | null) => void;
  /** The tiles before "…" expands the catalogue @default LIST_ICON_BASIC (a Project's: PROJECT_ICONS' first eleven) */
  basic?: ReadonlyArray<IconName>;
  /** The picker's accessible name @default "List icon" */
  label?: string;
  /** Start in the expanded, searchable catalogue @default false */
  expanded?: boolean;
  columns?: number;
  style?: CSSProperties;
  className?: string;
}

export function IconPicker({ value, autoIcon = "circle", autoLabel, onChange, color, autoColor, onColorChange, basic = LIST_ICON_BASIC, label = "List icon", expanded: initialExpanded = false, columns, style, className }: IconPickerProps) {
  const [expanded, setExpanded] = useState(!!initialExpanded);
  const [query, setQuery] = useState("");
  const bodyRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const current = value ?? autoIcon;
  const cols = columns ?? (expanded ? 8 : 6);
  useEffect(() => {
    if (expanded) inputRef.current?.focus();
  }, [expanded]);
  const tiles = () => (bodyRef.current ? [...bodyRef.current.querySelectorAll<HTMLElement>(TILE_SEL)] : []);
  const reveal = (el: HTMLElement) => {
    const b = bodyRef.current;
    if (!b || !expanded) return;
    const top = el.offsetTop - b.offsetTop;
    const bot = top + el.offsetHeight;
    if (top < b.scrollTop) b.scrollTop = top - 4;
    else if (bot > b.scrollTop + b.clientHeight) b.scrollTop = bot - b.clientHeight + 4;
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    // The color row moves its own focus (IconColorRow)
    if (target.matches(SWATCH_SEL)) return;
    if (target.tagName === "INPUT") {
      if (e.key === "ArrowDown") {
        const t = tiles()[0];
        if (t) {
          e.preventDefault();
          t.focus();
        }
      }
      return;
    }
    const it = tiles();
    const i = it.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    let n: number | null = null;
    if (e.key === "ArrowRight") n = Math.min(i + 1, it.length - 1);
    else if (e.key === "ArrowLeft") n = Math.max(i - 1, 0);
    else if (e.key === "ArrowDown") n = i + cols < it.length ? i + cols : it.length - 1;
    else if (e.key === "ArrowUp") {
      if (i - cols >= 0) n = i - cols;
      else if (expanded && inputRef.current) {
        e.preventDefault();
        e.stopPropagation();
        inputRef.current.focus();
        return;
      } else n = 0;
    } else if (e.key === "Home") n = 0;
    else if (e.key === "End") n = it.length - 1;
    else if (e.key.length === 1 && /\S/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      e.stopPropagation();
      setQuery((q) => q + e.key);
      if (!expanded) setExpanded(true);
      else inputRef.current?.focus();
      return;
    }
    if (n != null) {
      e.preventDefault();
      e.stopPropagation();
      it[n]!.focus();
      reveal(it[n]!);
    }
  };
  // With colors, the tiles wear the picked color, so the pick shows before it is made
  const tileColor = (onColorChange && iconColorVar(color)) || undefined;
  const tile = (n: IconName) => (
    <Tooltip key={n} text={iconLabel(n)} portal>
      <button type="button" className="td-icon-picker-option" aria-label={iconLabel(n)} aria-pressed={n === current} onClick={() => onChange?.(n)}>
        <Icon name={n} size={16} color={tileColor} />
      </button>
    </Tooltip>
  );
  const q = query.trim().toLowerCase();
  const match = (n: string) => !q || n.includes(q) || iconLabel(n).toLowerCase().includes(q);
  let body;
  if (!expanded) {
    body = (
      <div className="td-icon-picker-grid" role="group" aria-label="Basic icons">
        {basic.map(tile)}
        <Tooltip text="More icons" portal>
          <button type="button" className="td-icon-picker-option td-icon-picker-more" aria-label="More icons" onClick={() => setExpanded(true)}>
            <Icon name="ellipsis" size={16} />
          </button>
        </Tooltip>
      </div>
    );
  } else {
    const groups = LIST_ICON_GROUPS.map(([g, names]) => [g, names.filter(match)] as const).filter(([, names]) => names.length);
    body = groups.length ? (
      groups.map(([g, names]) => (
        <div key={g}>
          {q ? null : (
            <div className="td-menu-heading" role="presentation">
              {g}
            </div>
          )}
          <div className="td-icon-picker-grid" role="group" aria-label={g}>
            {names.map(tile)}
          </div>
        </div>
      ))
    ) : (
      <div className="td-icon-picker-empty">No icons match “{query.trim()}”</div>
    );
  }
  return (
    <div className={["td-icon-picker", className ?? ""].join(" ").trim()} data-expanded={expanded ? "true" : "false"} role="group" aria-label={label} style={style} onKeyDown={onKeyDown}>
      {expanded ? (
        <label className="td-icon-picker-search">
          <Icon name="search" size={14} />
          <input
            ref={inputRef}
            value={query}
            placeholder="Search icons"
            aria-label="Search icons"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && query) {
                e.stopPropagation();
                setQuery("");
              }
            }}
          />
        </label>
      ) : null}
      <div ref={bodyRef} className={expanded ? "td-icon-picker-body" : undefined}>
        {body}
      </div>
      <div className="td-menu-divider" role="separator" />
      {onColorChange ? (
        <IconColorRow color={color ?? null} autoColor={autoColor} onChange={onColorChange} />
      ) : (
      <button type="button" className="td-icon-picker-auto" aria-pressed={!value} onClick={() => onChange?.(null)}>
        <span>
          <Icon name={autoIcon} size={15} />
        </span>
        <span className="td-icon-picker-auto-label">Automatic</span>
        {value ? <span className="td-icon-picker-auto-trail">{autoLabel ?? iconLabel(autoIcon)}</span> : <Icon name="check" size={14} className="td-icon-picker-auto-check" />}
      </button>
      )}
    </div>
  );
}

export interface IconColorRowProps {
  /** The picked color, or null for Automatic */
  color: IconColor | null;
  /** The automatic color as CSS, worn by the Automatic swatch */
  autoColor?: string;
  onChange: (color: IconColor | null) => void;
  className?: string;
  /** The row's accessible name @default "Icon color" */
  label?: string;
  /** What the first swatch, the one without a color, is called: a Project's background has "None" @default "Automatic" */
  autoLabel?: string;
  /** The first swatch's glyph @default "circle-dot" */
  autoIcon?: IconName;
}

/**
 * The icon-color row: an Automatic swatch, then the theme's ICON_COLORS, each drawn in the shade the current theme and
 * mode give it (`--icon-<name>`), so a swatch looks the way the icon will. ← → and Home / End move along it.
 * A List's and a Project's icon pickers share it.
 */
export function IconColorRow({ color, autoColor, onChange, className, label = "Icon color", autoLabel = "Automatic", autoIcon = "circle-dot" }: IconColorRowProps) {
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (!target.matches(SWATCH_SEL)) return;
    const row = [...e.currentTarget.querySelectorAll<HTMLElement>(SWATCH_SEL)];
    const at = row.indexOf(target);
    const to = e.key === "ArrowRight" ? at + 1 : e.key === "ArrowLeft" ? at - 1 : e.key === "Home" ? 0 : e.key === "End" ? row.length - 1 : null;
    if (to == null) return;
    e.preventDefault();
    e.stopPropagation();
    row[Math.max(0, Math.min(row.length - 1, to))]?.focus();
  };
  return (
    <div className={["td-icon-picker-grid td-icon-picker-colors", className ?? ""].join(" ").trim()} role="group" aria-label={label} onKeyDown={onKeyDown}>
      <Tooltip text={autoLabel} portal>
        <button type="button" className="td-icon-picker-swatch is-auto" style={{ color: autoColor }} aria-label={autoLabel === "Automatic" ? "Automatic color" : autoLabel} aria-pressed={!color} onClick={() => onChange(null)}>
          <Icon name={autoIcon} size={14} />
        </button>
      </Tooltip>
      {ICON_COLORS.map((c) => (
        <Tooltip key={c} text={iconLabel(c)} portal>
          <button type="button" className="td-icon-picker-swatch" style={{ color: iconColorVar(c)! }} aria-label={iconLabel(c)} aria-pressed={c === color} onClick={() => onChange(c)} />
        </Tooltip>
      ))}
    </div>
  );
}
