// SortBar — the "Sort by" row under the FilterBar. It exists only while a sort is on, so opening the
// Sort menu alone never pushes the view down and a sorted view never looks silently reordered. While
// the menu is open it shows every option per dimension ("Lists: Name", "Items: Due date"); once it
// closes, only the active ones. Active chips always lead the row, so the rail never cuts them, and "None"
// is never a chip: it posed as an active choice; the active chip's ×, or Reset, clears a
// dimension. The active chip's arrow shows the direction. Spec: DESIGN.md › Subnavbar rows.
import { FilterChip } from "../board/FilterChip";
import { activeFirst, ChipBar, ChipBarAction } from "./ChipBar";
import type { SortMenuOption, SortMenuSpec } from "./SortMenu";

export interface SortBarProps {
  /** The Sort menu is open: with a sort on, the row lists every option */
  open: boolean;
  /** [chip prefix, dimension], e.g. ["Lists", "lists"] */
  dims: ReadonlyArray<[string, string]>;
  options: Record<string, SortMenuOption[]>;
  sort: Record<string, SortMenuSpec | null>;
  onSelect: (dim: string, key: string) => void;
  onReset: () => void;
  /** "Hide sorting": collapses the row; the sort stays on (the toolbar's Sort button brings it back) */
  onHide?: () => void;
  /** Collapsed by Hide */
  hidden?: boolean;
}

export function SortBar({ open, dims, options, sort, onSelect, onReset, onHide, hidden = false }: SortBarProps) {
  const active = dims.some(([, d]) => sort[d]);
  if (hidden || !active) return null;
  return (
    <ChipBar label="Sort by" icon="arrow-up-narrow-wide" aria-label="Sorting" moreLabel="More sort options" backLabel="Previous sort options" actions={<><ChipBarAction icon="x" onClick={onReset}>Reset sorting</ChipBarAction>{onHide ? <ChipBarAction icon="eye-off" onClick={onHide}>Hide sorting</ChipBarAction> : null}</>}>
      {activeFirst(
        dims.flatMap(([prefix, dim]) => {
          const cur = sort[dim] ?? null;
          return (options[dim] ?? []).filter((o) => o.key !== "none" && (open || cur?.key === o.key)).map((o) => ({ prefix, dim, o, cur, on: cur?.key === o.key }));
        }),
      ).map(({ prefix, dim, o, cur, on }) => {
        const icon = on && cur ? (cur.dir === "asc" ? "arrow-up-narrow-wide" : "arrow-down-wide-narrow") : o.icon;
        return <FilterChip key={`${dim}:${o.key}`} value={o.label} category={prefix} icon={icon} selected={on} onClick={() => onSelect(dim, o.key)} onRemove={() => onSelect(dim, "none")} />;
      })}
    </ChipBar>
  );
}
