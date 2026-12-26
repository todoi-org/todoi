// FilterMenu — the Filter action's panel: a search field, one section per filter type, checkbox rows
// with a swatch or glyph and a mono match count. Body of a toolbar-tier Popover. Spec: DESIGN.md › Filtering.
import { useEffect, useRef, useState } from "react";

import { useThemePreference } from "../core/appearance";
import { Button } from "../core/Button";
import { Checkbox } from "../core/Checkbox";
import { Icon, type IconName } from "../core/Icon";
import { hintKeysText } from "../core/ShortcutHint";
import { Switch } from "../core/Switch";
import "./FilterMenu.css";

export interface FilterMenuOption {
  type: string;
  value: string;
  color?: string;
  icon?: IconName;
  iconColor?: string;
}

export interface FilterMenuProps {
  /**
   * [section label, filter type, capped] in display order. A capped section holds values the project makes, so it can
   * grow without end: its rows list the values with the most matches first, and past four rows it shows the top three,
   * plus any picked since the menu opened, and a "Show n more" row. A search lists every match.
   */
  sections: ReadonlyArray<readonly [label: string, type: string, capped?: boolean]>;
  available: FilterMenuOption[];
  filters: Array<{ type: string; value: string }>;
  /** Match counts keyed "type:value" */
  counts?: Record<string, number>;
  onToggle: (f: FilterMenuOption) => void;
  onClear?: () => void;
  /** "Show closed Items" (the account's preference, also in Settings › General): a switch under the filters, when given */
  showClosed?: boolean;
  onShowClosedChange?: (next: boolean) => void;
}

const key = (f: { type: string; value: string }) => `${f.type}:${f.value}`;
const SHORT_SECTION = 3;

export function FilterMenu({ sections, available, filters, counts = {}, onToggle, onClear, showClosed, onShowClosedChange }: FilterMenuProps) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  // The key footer is a shortcut suggestion, like the search dropdown's: it follows Suggest shortcuts.
  const suggestShortcuts = useThemePreference("suggestShortcuts");
  const isActive = (f: FilterMenuOption) => filters.some((a) => a.type === f.type && a.value === f.value);
  // A capped section keeps every row that was picked when the menu opened or toggled since, so unpicking one never
  // pulls it out from under the pointer; expanded sections stay open until the menu closes.
  const [kept, setKept] = useState<ReadonlySet<string>>(() => new Set(filters.map(key)));
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = (f: FilterMenuOption) => {
    setKept((k) => new Set(k).add(key(f)));
    onToggle(f);
  };
  // After "Show n more": focus the first row it added (as the Search page's Show more does).
  const grown = useRef<{ type: string; section: HTMLElement; index: number } | null>(null);
  useEffect(() => {
    const g = grown.current;
    if (!g || !expanded.has(g.type)) return;
    grown.current = null;
    g.section.querySelectorAll<HTMLElement>(".td-filter-menu-row")[g.index]?.focus();
  }, [expanded]);
  const q = query.trim().toLowerCase();
  const groups = sections
    .map(([label, type, capped]) => {
      const matches = available.filter((f) => f.type === type && (!q || f.value.toLowerCase().includes(q) || label.toLowerCase().includes(q)));
      if (!capped) return { label, type, rows: matches, hidden: 0, open: false, firstHidden: -1 };
      const ranked = [...matches].sort((a, b) => (counts[key(b)] ?? 0) - (counts[key(a)] ?? 0));
      const short = ranked.filter((f, i) => i < SHORT_SECTION || isActive(f) || kept.has(key(f)));
      // Never "Show 1 more": that row would take the place of the one it hides.
      const hidden = !q && ranked.length - short.length >= 2 ? ranked.length - short.length : 0;
      const open = expanded.has(type);
      return { label, type, rows: hidden && !open ? short : ranked, hidden, open, firstHidden: ranked.findIndex((f) => !short.includes(f)) };
    })
    .filter((s) => s.rows.length);
  return (
    <div className="td-filter-menu" role="group" aria-label="Filter options">
      <div className="td-filter-menu-head">
        <Icon name="search" size={16} />
        <input
          ref={inputRef}
          className="td-filter-menu-search"
          type="text"
          value={query}
          autoFocus
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            // Escape clears the query first; a second Escape reaches the Popover and closes it.
            if (e.key === "Escape" && query) {
              e.stopPropagation();
              setQuery("");
            }
          }}
          placeholder="Search filters…"
          aria-label="Search filter options"
        />
        {filters.length && onClear ? (
          <Button variant="chrome" className="td-filter-menu-clear" onClick={onClear}>
            Clear all
          </Button>
        ) : null}
      </div>
      <div className="td-filter-menu-scroll">
        {groups.map((s) => (
          <div key={s.label} role="group" aria-label={s.label}>
            <div className="td-filter-menu-section">{s.label}</div>
            {s.rows.map((f) => (
              <div
                key={key(f)}
                className="td-filter-menu-row"
                role="checkbox"
                tabIndex={0}
                aria-label={f.value}
                aria-checked={isActive(f)}
                onClick={() => toggle(f)}
                onKeyDown={(e) => {
                  if (e.key === " " || e.key === "Enter") {
                    e.preventDefault();
                    toggle(f);
                  }
                }}
              >
                {/* The row is the control; the Checkbox inside is only its visual */}
                <span className="td-filter-menu-check" inert aria-hidden>
                  <Checkbox checked={isActive(f)} aria-label={f.value} />
                </span>
                {f.type === "label" ? <span className="td-filter-menu-dot" style={{ background: f.color }} /> : <Icon name={f.icon ?? "clock"} size={14} color={f.iconColor ?? "var(--ink-600)"} />}
                <span className="td-filter-menu-label">{f.value}</span>
                <span className="td-filter-menu-count">{counts[key(f)] ?? 0}</span>
              </div>
            ))}
            {s.hidden ? (
              <button
                type="button"
                className="td-filter-menu-more"
                aria-expanded={s.open}
                onClick={(e) => {
                  if (!s.open) grown.current = { type: s.type, section: e.currentTarget.parentElement!, index: s.firstHidden };
                  setExpanded((cur) => {
                    const next = new Set(cur);
                    if (s.open) next.delete(s.type);
                    else next.add(s.type);
                    return next;
                  });
                }}
              >
                {s.open ? "Show fewer" : `Show ${s.hidden} more`}
              </button>
            ) : null}
          </div>
        ))}
        {q && !groups.length ? <div className="td-filter-menu-empty">No filters match “{query}”</div> : null}
      </div>
      {onShowClosedChange ? (
        // The whole row toggles, as a Settings row's label does; the Switch is its keyboard control.
        <div className="td-filter-menu-closed" onClick={(e) => !(e.target as Element).closest("button") && onShowClosedChange(!showClosed)}>
          <span className="td-filter-menu-label">Show closed Items</span>
          <Switch aria-label="Show closed Items" checked={!!showClosed} onChange={onShowClosedChange} />
        </div>
      ) : null}
      {suggestShortcuts ? (
        <div className="td-filter-menu-foot" aria-hidden="true">
          <span>
            <kbd className="td-kbd">{hintKeysText("filter")}</kbd> opens this menu
          </span>
          {filters.length ? (
            <span>
              <kbd className="td-kbd">{hintKeysText("clear-filters")}</kbd> clears filters
            </span>
          ) : null}
          <span>
            <kbd className="td-kbd">esc</kbd> close
          </span>
        </div>
      ) : null}
    </div>
  );
}
