// Select — one-of-N picker (Status, list, Priority, calendar period, settings rows). Replaces every
// native <select>. Built on Base UI Combobox with the input inside the popup, which is the library's
// "searchable select" pattern: the filter field appears automatically above 8 options. `create` adds a last row that
// makes a new option from a typed name (the Item's "New List"); footer rows (Status follows List…) sit under the
// options after a divider. Spec: DESIGN.md › Select.
import { useSheetSwipe } from "./sheetSwipe";
import { isComposing } from "./shortcuts";
import { Combobox } from "@base-ui/react/combobox";
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";

import { Button, type ButtonVariant } from "./Button";
import { Icon, type IconName } from "./Icon";
import { closeReasonOf, placementToSide, usePickerOpen, type PickerOpenProps, type PopoverPlacement, type PopoverTier } from "./Popover";
import { usePortalContainer } from "./portalContainer";
import { useViewport } from "./viewport";
import "./Popover.css";
import "./Menu.css";
import "./Select.css";

export type SelectValue = string | number | null;

export interface SelectOption<V extends SelectValue = SelectValue> {
  value: V;
  /** Display text; falls back to String(value) */
  label?: string;
  icon?: IconName;
  iconColor?: string;
  /** Quiet right-aligned text on the row */
  hint?: ReactNode;
  title?: string;
  disabled?: boolean;
  /** The "nothing set" choice ("No priority"): picked, the trigger reads as unset, muted like a placeholder */
  empty?: boolean;
}

/** A last row under the options that makes a new one from a name typed in its place (the Item's "New List") */
export interface SelectCreate {
  /** The row's text, and the name field's accessible name ("New List") */
  label: string;
  /** The name field's placeholder @default "Name" */
  placeholder?: string;
  maxLength?: number;
  /** A trimmed name no option has. A name an option has (case and outer spaces aside) picks that option instead */
  onCreate: (name: string) => void;
}

export interface SelectProps<V extends SelectValue = SelectValue> extends PickerOpenProps {
  value?: V;
  options: ReadonlyArray<SelectOption<V>>;
  /** Called with (value, option) when a different option is picked */
  onChange?: (value: V, option: SelectOption<V>) => void;
  /** Trigger text when nothing is picked @default "Select" */
  placeholder?: string;
  /** Trigger glyph when the picked option has none */
  icon?: IconName;
  /** @default "outline"; "chrome" on the app bar */
  variant?: ButtonVariant;
  size?: "md" | "lg";
  placement?: PopoverPlacement;
  tier?: PopoverTier;
  /** Popover width @default 200; a bottom sheet (phones) spans the screen instead */
  width?: number | string;
  /** Show the filter field. Default: on when options.length > 8 */
  searchable?: boolean;
  searchPlaceholder?: string;
  /** The row that makes a new option, right under the last one (before the footer) */
  create?: SelectCreate;
  /** Extra MenuDivider / MenuNote / action rows rendered after the options */
  footer?: ReactNode;
  /** Required when the trigger text alone does not name the field ("Status", "Move to list") */
  "aria-label"?: string;
  title?: string;
  /** Full-width trigger (the overlay rail) */
  block?: boolean;
  disabled?: boolean;
  /** The options are still on their way ("Loading repositories…"): the trigger keeps its ink and focus but doesn't open
   * or take a pick, and says so with aria-busy. `disabled` fades it instead, for a Select that can't be used */
  busy?: boolean;
  /** Custom trigger text from the current option (undefined when none) */
  renderValue?: (option?: SelectOption<V>) => ReactNode;
  style?: CSSProperties;
  className?: string;
}

const labelOf = (o: SelectOption<SelectValue>) => o.label ?? String(o.value);
const norm = (s: string) => s.trim().toLowerCase();

export function Select<V extends SelectValue = SelectValue>({
  value,
  options,
  onChange,
  placeholder = "Select",
  icon,
  variant = "outline",
  size,
  placement = "bottom-start",
  tier = "menu",
  width = 200,
  searchable,
  searchPlaceholder = "Search…",
  create,
  footer,
  title,
  block,
  disabled,
  busy = false,
  renderValue,
  open: openProp,
  onOpenChange,
  defaultOpen = false,
  anchorRef,
  id,
  finalFocus,
  style,
  className,
  ...rest
}: SelectProps<V>) {
  const vp = useViewport();
  const container = usePortalContainer();
  const isSheet = vp.phone;
  const { side, align } = placementToSide(placement);
  const pop = usePickerOpen({ open: openProp, onOpenChange, defaultOpen });
  // Opened with the pointer, the picked row carries only its check (as in Design): Base UI's opening highlight
  // on it stays unpainted until a key or the pointer moves the highlight. Opened from the keyboard it shows at once.
  const [quietHighlight, setQuietHighlight] = useState(false);
  const search = searchable ?? options.length > 8;
  const cur = options.find((o) => o.value === value);
  // `create`: the name typed in the row's place (null: the row shows), and the filter field's text, which it starts from
  const [naming, setNaming] = useState<string | null>(null);
  const { dragging, handleProps } = useSheetSwipe(() => { setNaming(null); pop.setOpen(false, "swipe"); });
  const [query, setQuery] = useState("");
  const createRow = useRef<HTMLButtonElement>(null);
  // Escape in the name field hands focus back to the row
  const backToRow = useRef(false);
  const handleOpenChange = (next: boolean, details: { reason?: string; event?: Event }) => {
    // Triggerless: a press on the anchor is the opener's own (it toggles), not an outside press
    const target = details.reason === "outside-press" ? details.event?.target : null;
    if (!next && anchorRef && target instanceof Node && anchorRef.current?.contains(target)) return;
    if (next && busy) return;
    if (next) setQuietHighlight(details.event instanceof MouseEvent && details.event.detail > 0);
    // Closed any other way than ↵ in the name field, nothing is made
    else setNaming(null);
    pop.setOpen(next, closeReasonOf(details.reason));
  };
  /** ↵ in the name field: an option of that name is picked, a new name made; either way the picker closes */
  const commitName = () => {
    const name = (naming ?? "").trim();
    if (!name || !create) return;
    const same = options.find((o) => !o.disabled && norm(labelOf(o)) === norm(name));
    setNaming(null);
    pop.setOpen(false);
    if (same) {
      if (same.value !== value) onChange?.(same.value, same);
    } else create.onCreate(name);
  };
  const onNameKey = (e: KeyboardEvent<HTMLInputElement>) => {
    // Tab keeps the popup's focus loop; every other key is the field's (no typeahead, no app or overlay shortcuts)
    if (e.key === "Tab") return;
    e.stopPropagation();
    // An input method composing text (Japanese, Chinese…) owns ↵ and Escape until the text is composed
    if (isComposing(e)) return;
    if (e.key === "Enter") {
      e.preventDefault();
      commitName();
    } else if (e.key === "Escape") {
      // One step back: the row again, with focus; a second Escape closes the picker
      e.preventDefault();
      backToRow.current = true;
      setNaming(null);
    }
  };
  // Closed from outside (the parent's `open`), the name field doesn't come back with its old text on the next open
  const [wasOpen, setWasOpen] = useState(pop.open);
  if (wasOpen !== pop.open) {
    setWasOpen(pop.open);
    if (!pop.open) setNaming(null);
  }
  // In the commit that takes the field away: a frame later the dialog around the picker has taken the lost focus
  useLayoutEffect(() => {
    if (naming !== null || !backToRow.current) return;
    backToRow.current = false;
    createRow.current?.focus();
  }, [naming]);
  const items = useMemo(() => options as SelectOption<V>[], [options]);
  const listName = rest["aria-label"] ?? placeholder;
  const trigIcon = cur?.icon ? <Icon name={cur.icon} size={16} color={cur.iconColor} /> : icon ? <Icon name={icon} size={16} /> : null;

  return (
    <Combobox.Root<SelectOption<V>>
      items={items}
      value={cur ?? null}
      onValueChange={(next) => {
        if (next && next.value !== value) onChange?.(next.value, next);
      }}
      itemToStringLabel={(o) => (o ? labelOf(o) : "")}
      isItemEqualToValue={(a, b) => a?.value === b?.value}
      open={pop.open && !busy}
      onOpenChange={handleOpenChange}
      onItemHighlighted={(_, details) => {
        if (details.reason !== "none") setQuietHighlight(false);
      }}
      modal={isSheet}
      disabled={disabled}
      // Busy: no pick by typeahead on the closed trigger either (Base UI's readOnly alone still opens the popup)
      readOnly={busy}
      filter={search ? undefined : null}
      onInputValueChange={create && search ? (text) => setQuery(text) : undefined}
      // Typing in the filter field highlights the first match, so ↵ picks it
      autoHighlight={search}
    >
      {anchorRef ? null : <Combobox.Trigger
        render={
          <Button variant={variant} size={size} iconAfter="chevron-down" disabled={disabled} aria-busy={busy || undefined} className="td-select-trigger" data-block={block ? "true" : undefined} aria-label={rest["aria-label"]} title={title} style={style}>
            {trigIcon}
            <span className="td-select-value" data-placeholder={cur && !cur.empty ? undefined : "true"}>
              {renderValue ? renderValue(cur) : cur ? labelOf(cur) : placeholder}
            </span>
          </Button>
        }
      />}
      <Combobox.Portal container={container ?? undefined}>
        {isSheet ? <Combobox.Backdrop className="td-sheet-backdrop" /> : null}
        <Combobox.Positioner
          className="td-popover-positioner"
          data-tier={tier}
          data-sheet={isSheet ? "true" : undefined}
          anchor={anchorRef}
          side={side}
          align={align}
          sideOffset={4}
          collisionPadding={8}
          positionMethod={tier === "detached" ? "fixed" : "absolute"}
        >
          <Combobox.Popup id={id} className={["td-popover", dragging ? "is-dragging" : "", className ?? ""].filter(Boolean).join(" ")} data-sheet={isSheet ? "true" : undefined} data-quiet-highlight={quietHighlight ? "true" : undefined} aria-label={listName} style={isSheet ? undefined : { width }} finalFocus={finalFocus}>
            {isSheet ? <div className="td-sheet-handle" aria-hidden {...handleProps} /> : null}
            {search ? (
              <div className="td-select-search">
                <Icon name="search" size={14} />
                <Combobox.Input className="td-select-input" placeholder={searchPlaceholder} aria-label={searchPlaceholder} />
              </div>
            ) : (
              // Without a filter field the list still needs something to take the keys: Base UI steers the highlight
              // from the Combobox input. Out of sight, first in the popup so it gets the opening focus (before any
              // footer button); inputMode "none" keeps a phone's keyboard down.
              <Combobox.Input className="td-sr-only" aria-label={listName} inputMode="none" readOnly />
            )}
            <Combobox.List className="td-select-list" aria-label={listName}>
              {(o: SelectOption<V>) => (
                <Combobox.Item key={String(o.value)} value={o} disabled={o.disabled} className="td-menu-item" title={o.title}>
                  {o.icon ? (
                    <span className="td-menu-item-icon">
                      <Icon name={o.icon} size={16} color={o.iconColor} />
                    </span>
                  ) : null}
                  <span className="td-menu-item-label">{labelOf(o)}</span>
                  {o.hint ? <span className="td-menu-item-trail">{o.hint}</span> : null}
                  <Combobox.ItemIndicator className="td-menu-item-check" data-after-trail={o.hint ? "true" : "false"}>
                    <Icon name="check" size={14} />
                  </Combobox.ItemIndicator>
                </Combobox.Item>
              )}
            </Combobox.List>
            <Combobox.Empty>{/* Base UI keeps this live region mounted; the note inside appears only when nothing matches */}<div className="td-menu-note">No matches</div></Combobox.Empty>
            {create ? (
              // A button after the listbox, not an option: it never stands for a value, and Tab reaches it
              naming === null ? (
                <button type="button" ref={createRow} className="td-menu-item td-select-create" onClick={() => setNaming(search ? query.trim().slice(0, create.maxLength) : "")}>
                  <span className="td-menu-item-icon"><Icon name="plus" size={16} /></span>
                  <span className="td-menu-item-label">{create.label}</span>
                </button>
              ) : (
                <div className="td-menu-item td-select-create" data-naming="true">
                  <span className="td-menu-item-icon"><Icon name="plus" size={16} /></span>
                  <input
                    className="td-select-create-input"
                    autoFocus
                    value={naming}
                    maxLength={create.maxLength}
                    placeholder={create.placeholder ?? "Name"}
                    aria-label={create.label}
                    enterKeyHint="done"
                    autoComplete="off"
                    onChange={(e) => setNaming(e.target.value)}
                    onKeyDown={onNameKey}
                  />
                </div>
              )
            ) : null}
            {footer}
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}
