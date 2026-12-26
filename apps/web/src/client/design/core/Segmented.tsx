// Segmented — one-of-N picker for 2–4 short, equally likely options (Rounded / Minimal, Dark / Light). With `radio`
// its segments are native radios, so several Segmenteds can hold one choice (the welcome's looks).
import type { CSSProperties } from "react";

import { Icon, type IconName } from "./Icon";
import "./Segmented.css";

export interface SegmentedOption<T extends string = string> {
  id: T;
  label?: string;
  icon?: IconName;
  title?: string;
  disabled?: boolean;
}

export interface SegmentedProps<T extends string = string> {
  options: ReadonlyArray<SegmentedOption<T>>;
  value?: T;
  onChange?: (id: T) => void;
  /** "sm" = 24px segments, 12px type @default "md" */
  size?: "md" | "sm";
  /** Fills the container, segments share the width equally @default false */
  stretch?: boolean;
  disabled?: boolean;
  /** Native radios in the group `radio.name`, which other Segmenteds may share: one Tab stop for them all, the arrow keys
   *  move the pick, Enter submits the form around them. `inputId(id)` is a radio's id, for a label elsewhere that picks it */
  radio?: { name: string; inputId: (id: T) => string };
  "aria-label"?: string;
  style?: CSSProperties;
  className?: string;
}

export function Segmented<T extends string>({ options, value, onChange, size = "md", stretch = false, disabled = false, radio, style, className, ...rest }: SegmentedProps<T>) {
  return (
    <div
      role="group"
      aria-label={rest["aria-label"]}
      data-disabled={disabled ? "true" : undefined}
      className={["td-segmented", size === "sm" ? "td-segmented-sm" : "", stretch ? "td-segmented-stretch" : "", className ?? ""].filter(Boolean).join(" ")}
      style={style}
    >
      {options.map((o) => radio ? (
        <label key={o.id} className="td-segmented-btn" title={o.title}>
          <input type="radio" id={radio.inputId(o.id)} name={radio.name} aria-label={o.label ?? o.title} checked={o.id === value} disabled={disabled || o.disabled} onChange={() => onChange?.(o.id)} />
          {o.icon ? <Icon name={o.icon} size={size === "sm" ? 13 : 14} /> : null}
          {o.label}
        </label>
      ) : (
        <button
          key={o.id}
          type="button"
          className="td-segmented-btn"
          aria-pressed={o.id === value}
          aria-label={o.label ? undefined : o.title}
          disabled={disabled || o.disabled}
          title={o.title}
          onClick={() => {
            if (o.id !== value) onChange?.(o.id);
          }}
        >
          {o.icon ? <Icon name={o.icon} size={size === "sm" ? 13 : 14} /> : null}
          {o.label}
        </button>
      ))}
    </div>
  );
}
