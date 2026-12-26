// FilterBar — the "Filter by" row under the SubNavbar. It exists only while something is filtered, so
// opening the Filter menu alone never pushes the view down and a filtered view never silently looks
// empty. While the menu is open it shows every quick option as a chip (active ones selected); once it
// closes, only the active ones; the active chips lead the row either way, so the rail never cuts them.
// Spec: DESIGN.md › Subnavbar rows.
import { FilterChip } from "../board/FilterChip";
import type { IconName } from "../core/Icon";
import { activeFirst, ChipBar, ChipBarAction } from "./ChipBar";

export interface FilterBarOption {
  type: string;
  value: string;
  color?: string;
  icon?: IconName;
  /** The chip's faint prefix ("created: Today"); a label's is "label" */
  category?: string;
}
export interface FilterBarProps {
  /** The Filter menu is open: with a filter on, the row lists every quick option */
  open: boolean;
  /** Chips offered while open (the quick filters plus anything active) */
  available: FilterBarOption[];
  filters: ReadonlyArray<{ type: string; value: string }>;
  onToggle: (f: FilterBarOption) => void;
  /** "Reset filters": clears them and closes the menu */
  onClear: () => void;
  /** "Hide filters": collapses the row; the filters stay on (the toolbar's Filter button brings it back) */
  onHide?: () => void;
  /** Collapsed by Hide */
  hidden?: boolean;
}

export function FilterBar({ open, available, filters, onToggle, onClear, onHide, hidden = false }: FilterBarProps) {
  const isOn = (f: FilterBarOption) => filters.some((a) => a.type === f.type && a.value === f.value);
  if (hidden || !filters.length) return null;
  const shown = activeFirst(available.map((f) => ({ f, on: isOn(f) })))
    .filter((c) => open || c.on)
    .map((c) => c.f);
  return (
    <ChipBar label="Filter by" icon="filter" aria-label="Filters" moreLabel="More filters" backLabel="Previous filters" actions={<><ChipBarAction icon="x" onClick={onClear}>Reset filters</ChipBarAction>{onHide ? <ChipBarAction icon="eye-off" onClick={onHide}>Hide filters</ChipBarAction> : null}</>}>
      {shown.map((f) => (
        <FilterChip key={`${f.type}:${f.value}`} value={f.value} category={f.category ?? (f.type === "label" ? "label" : undefined)} color={f.color} icon={f.icon} selected={isOn(f)} onClick={() => onToggle(f)} onRemove={() => onToggle(f)} />
      ))}
    </ChipBar>
  );
}
