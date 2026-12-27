// Choice — one choice of a group: a native radio in a card, so arrow keys and the group's name come from the browser.
// Put several in a <fieldset className="td-choices"> with a <legend>. Used by Delete list (move the items, or delete them too)
// and by Import's Review (which of two creators a file names is right).
import { useId, type ReactNode } from "react";

import { Icon, type IconName } from "./Icon";
import "./Choice.css";

export interface ChoiceProps {
  /** The radio group's name, shared by the choices of one group */
  name: string;
  checked: boolean;
  onChange: () => void;
  icon?: IconName;
  /** The choice's name (its radio is named by this alone) */
  title: string;
  disabled?: boolean;
  /** A quiet "Recommended" at the card's top right, read as part of its description */
  recommended?: boolean;
  /** The sentence under the title: the radio's description */
  children?: ReactNode;
  /** What the chosen one still asks, shown under it while it is checked */
  detail?: ReactNode;
}

export function Choice({ name, checked, onChange, icon, title, disabled, recommended, children, detail }: ChoiceProps) {
  const titleId = useId(),
    hintId = useId(),
    badgeId = useId();
  const describedBy = [recommended ? badgeId : null, children ? hintId : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className="td-choice" data-checked={checked ? "true" : undefined} data-disabled={disabled ? "true" : undefined}>
      <label className="td-choice-head">
        <input type="radio" name={name} checked={checked} disabled={disabled} aria-labelledby={titleId} aria-describedby={describedBy} onChange={onChange} />
        {icon ? <Icon name={icon} size={16} /> : null}
        <span className="td-choice-text">
          <span className="td-choice-title">
            <b id={titleId}>{title}</b>
            {recommended ? (
              <span className="td-choice-badge" id={badgeId}>
                <Icon name="thumbs-up" size={12} />
                Recommended
              </span>
            ) : null}
          </span>
          {children ? <span id={hintId}>{children}</span> : null}
        </span>
      </label>
      {checked && detail ? <div className="td-choice-detail">{detail}</div> : null}
    </div>
  );
}
