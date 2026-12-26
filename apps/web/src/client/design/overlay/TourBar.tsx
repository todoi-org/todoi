// TourBar — the welcome tour's one surface, at the bottom centre like the BulkBar: it offers the tour in a new
// workspace (invite), says what the pointer is doing while it plays (one line per part, with Pause and Exit), and
// closes it with a check, “Tour complete” and Replay. The pointer itself is drawn by app/tour/pointer.ts with the classes in STAGE_CLASS; its
// styles live with the bar's. Spec: DESIGN.md › Welcome tour.
import { Icon } from "../core/Icon";
import "../core/BulkBar.css";
import "../core/text.css";
import "./TourBar.css";

/**
 * invite: the offer · note: one line and nothing to press · preparing, playing: a tour in progress ·
 * closing: its last words while the pointer hands the app back · done: the same words, with Replay and Close
 */
export type TourBarState = "invite" | "note" | "preparing" | "playing" | "closing" | "done";

export interface TourBarProps {
  state: TourBarState;
  /** One line: the offer, what the pointer is doing, or the closing words */
  caption: string;
  /** Said in the caption's place for a moment (playing): the person pressed something while the pointer has the app */
  aside?: string | null;
  /** The part of the story on screen (playing), from 1 */
  chapter?: number;
  chapters?: number;
  paused?: boolean;
  /** invite: Start tour · done: Replay */
  onStart?: () => void;
  onTogglePause?: () => void;
  /** invite: No thanks · preparing and playing: Exit · done: Close */
  onExit?: () => void;
}

/** The bar's root, for code that must tell the bar from the app (the tour keeps the person's clicks off the app, not off the bar) */
export const BAR_SELECTOR = ".td-tour";
/** The arrow the pointer is drawn as (its tip, at 3,2, is the hotspot) */
export const POINTER_ARROW = '<svg width="22" height="26" viewBox="0 0 22 26" aria-hidden="true"><path d="M3 2v19.2l4.9-4.6 3.5 8 3-1.3-3.4-7.8h6.8z"/></svg>';
/** The pointer's own elements, appended to the page by app/tour/pointer.ts */
export const STAGE_CLASS = { stage: "td-tour-stage", cursor: "td-tour-cursor", ring: "td-tour-ring", carried: "td-tour-carried" } as const;

export function TourBar({ state, caption, aside, chapter = 0, chapters = 0, paused = false, onStart, onTogglePause, onExit }: TourBarProps) {
  const running = state === "preparing" || state === "playing";
  const complete = state === "closing" || state === "done";
  const line = paused ? "Paused" : (aside ?? caption);
  return (
    <div className="td-tour" role="region" aria-label="Welcome tour" data-state={state} data-paused={paused || undefined}>
      {running ? (
        <span className="td-tour-step">
          Tour
          {chapter ? (
            <>
              <span className="td-tour-count" aria-hidden>{`${chapter}/${chapters}`}</span>
              <span className="td-sr-only">{`, part ${chapter} of ${chapters}`}</span>
            </>
          ) : null}
        </span>
      ) : null}
      {/* Keyed, so each new line fades in; polite, so a screen reader hears the story as it goes */}
      <p className="td-tour-caption" aria-live="polite">
        <span key={line} className={complete ? "td-tour-complete" : undefined}>
          {complete ? <Icon name="check" size={14} className="td-tour-check" /> : null}
          {line}
        </span>
      </p>
      {state === "note" ? null : (
        // Closing: Replay and Close keep their place before they can be used, so the bar does not change shape under its last words.
        <div className="td-tour-actions" inert={state === "closing"}>
          {state === "playing" ? (
            <button type="button" className="td-bulk-btn" aria-keyshortcuts="Space" onClick={onTogglePause}>
              <Icon name={paused ? "play" : "pause"} size={14} />
              {paused ? "Play" : "Pause"}
              <kbd className="td-bulk-kbd">Space</kbd>
            </button>
          ) : null}
          {state === "invite" ? (
            <button type="button" className="td-bulk-btn td-tour-primary" onClick={onStart}>
              <Icon name="play" size={14} />
              Start tour
            </button>
          ) : null}
          {complete ? (
            <button type="button" className="td-bulk-btn" onClick={onStart}>
              <Icon name="rotate-ccw" size={14} />
              Replay
            </button>
          ) : null}
          <button type="button" className="td-bulk-btn" aria-keyshortcuts={running ? "Escape" : undefined} onClick={onExit}>
            <Icon name="x" size={14} />
            {state === "invite" ? "No thanks" : running ? "Exit" : "Close"}
            {running ? <kbd className="td-bulk-kbd">Esc</kbd> : null}
          </button>
        </div>
      )}
    </div>
  );
}
