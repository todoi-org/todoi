// todoi's own find for long lists: a list that draws only the rows near the screen (VirtualRows) hides
// the rest from the browser's find, so Ctrl/⌘F opens this bar, which searches every row. Enter and Shift+Enter step
// through the matches, Escape closes it, and Ctrl/⌘F pressed inside it is left to the browser's own find.
import { type KeyboardEvent, type Ref } from "react";

import { IconButton } from "../core/IconButton";
import { TextField } from "../core/TextField";
import "./ListFind.css";

export interface ListFindProps {
  query: string;
  onQuery: (query: string) => void;
  /** How many rows match */
  count: number;
  /** The current match, 0-based */
  at: number;
  onNext: () => void;
  onPrevious: () => void;
  onClose: () => void;
  inputRef?: Ref<HTMLInputElement>;
}

export function ListFind({ query, onQuery, count, at, onNext, onPrevious, onClose, inputRef }: ListFindProps) {
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (e.shiftKey) onPrevious();
      else onNext();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  };
  const status = !query.trim() ? "" : count ? `${at + 1} of ${count}` : "No matches";
  return (
    <div className="td-list-find" role="search" aria-label="Find in this Project">
      <TextField ref={inputRef} icon="search" value={query} onChange={(e) => onQuery(e.target.value)} onKeyDown={onKeyDown} placeholder="Find in this Project" aria-label="Find in this Project" autoFocus />
      <span className="td-list-find-count" aria-live="polite">{status}</span>
      <IconButton name="chevron-up" label="Previous match" onClick={onPrevious} disabled={!count} size={28} />
      <IconButton name="chevron-down" label="Next match" onClick={onNext} disabled={!count} size={28} />
      <IconButton name="x" label="Close find" onClick={onClose} size={28} />
    </div>
  );
}
