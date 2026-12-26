// BlockedBadge — the red ban before the due date on a Board card, a List row or a Calendar chip: the Item waits on
// another that is still open. Its hint names the blocker ("Blocked by HE-115 · Prepare the helicopter
// quote") or counts them ("Blocked by 2 items"), and is the badge's accessible name. Minimal sets the word "Blocked" in
// red instead, like its other text-only metadata; a Calendar chip (`glyph`) keeps the glyph there too, next to the
// overdue clock. Spec: DESIGN.md › Relations.
import { Icon } from "./Icon";
import { Tooltip } from "./Tooltip";
import "./BlockedBadge.css";

export interface BlockedBadgeProps {
  /** "Blocked by HE-115 · Prepare the helicopter quote" or "Blocked by 2 items" (app/blocked.ts › blockedHint) */
  hint: string;
  /** @default 14 */
  size?: number;
  /** The glyph in every theme (a Calendar chip) */
  glyph?: boolean;
  className?: string;
}

export function BlockedBadge({ hint, size = 14, glyph, className }: BlockedBadgeProps) {
  return (
    // Portaled: a card clips its overflow. The empty title keeps a chip's own title from showing over the hint.
    <Tooltip text={hint} portal>
      <span className={"td-blocked" + (glyph ? " td-blocked-glyph" : "") + (className ? ` ${className}` : "")} role="img" aria-label={hint} title="" data-badge="blocked">
        <Icon name="ban" size={size} color="var(--danger)" />
        {glyph ? null : (
          <span className="td-blocked-word" aria-hidden>
            Blocked
          </span>
        )}
      </span>
    </Tooltip>
  );
}
