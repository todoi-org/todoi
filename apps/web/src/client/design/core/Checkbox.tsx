// Checkbox — a button with role="checkbox" (never nest it inside another button: make the row a
// div[role=button] instead). `recurring` holds the check for 650ms while the consumer reopens the
// item on its next due (DESIGN.md › Recurring item completion).
import { useEffect, useRef, useState, type ComponentPropsWithRef } from "react";

import { Icon } from "./Icon";
import "./Checkbox.css";

// Native button props (ref, id, aria-*, data-*, focus/pointer handlers) pass through to the <button>, so it composes
// through Base UI `render` like IconButton; the checkbox semantics and onChange(next) stay owned here.
export interface CheckboxProps extends Omit<ComponentPropsWithRef<"button">, "type" | "role" | "onChange" | "children" | "aria-checked"> {
  checked?: boolean;
  onChange?: (next: boolean) => void;
  /** square (blue, checklist rows) or circle (green, item complete toggle) @default "square" */
  shape?: "square" | "circle";
  /** The item repeats: hold the checked state for 650ms after checking */
  recurring?: boolean;
  /** Checked as Canceled rather than done: a neutral cross instead of the check (circle shape) */
  canceled?: boolean;
  /** Optional inline label text */
  label?: string;
  /** Required when there is no visible label */
  "aria-label"?: string;
}

export const RECURRING_HOLD_MS = 650;

/** The box alone: for a row that shows a value without being a checkbox (the row itself is the control). */
export function CheckboxBox({ on, shape = "square", canceled }: { on: boolean; shape?: CheckboxProps["shape"]; canceled?: boolean }) {
  const cross = on && canceled;
  return (
    <span className={["td-check-box", shape === "circle" ? "td-check-circle" : "", on ? "td-check-box-on" : "", cross ? "td-check-canceled" : ""].filter(Boolean).join(" ")}>
      <Icon name={cross ? "x" : "check"} size={shape === "circle" ? 12 : 11} strokeWidth={3.5} className="td-check-icon" />
    </span>
  );
}

export function Checkbox({ checked, onChange, shape = "square", label, recurring, canceled, className, onClick, ...rest }: CheckboxProps) {
  const [flash, setFlash] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={!!checked}
      className={["td-check", className ?? ""].join(" ").trim()}
      {...rest}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented) return;
        if (recurring && !checked) {
          setFlash(true);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => setFlash(false), RECURRING_HOLD_MS);
        }
        onChange?.(!checked);
      }}
    >
      <CheckboxBox on={!!checked || flash} shape={shape} canceled={canceled && !!checked} />
      {label ? <span>{label}</span> : null}
    </button>
  );
}
