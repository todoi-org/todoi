// ShortcutsDialog — the ? cheat sheet, rendered from the canonical SHORTCUTS registry so docs and
// behaviour never drift. Spec: DESIGN.md › Shortcut map.
import { useRef, useState } from "react";

import { Dialog } from "../core/Dialog";
import { EmptyState } from "../core/EmptyState";
import { Keys } from "../core/ShortcutHint";
import { SHORTCUTS, type ShortcutSection } from "../core/shortcuts";
import { TextField } from "../core/TextField";
import { filterShortcutSections } from "./shortcutSearch";
import "./ShortcutsDialog.css";

export interface ShortcutsDialogProps {
  open: boolean;
  onClose: () => void;
  sections?: ReadonlyArray<ShortcutSection>;
  note?: string;
}

export function ShortcutsDialog({ open, onClose, sections = SHORTCUTS.sections, note }: ShortcutsDialogProps) {
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const shown = filterShortcutSections(sections, query);
  const close = () => {
    onClose();
    setQuery("");
  };
  const search = (
    <div className="td-shortcuts-dialog-searchbox">
      <TextField
        ref={searchRef}
        icon="search"
        iconSize={14}
        className="td-shortcuts-dialog-search"
        value={query}
        placeholder="Search"
        aria-label="Search shortcuts"
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          // Esc empties the search first and closes the dialog only when it is already empty (as the icon picker's search does)
          if (e.key === "Escape" && query) {
            e.stopPropagation();
            setQuery("");
          }
        }}
      />
    </div>
  );
  // Focus starts in the search so typing right after ? works; a phone would pop its keyboard over the list instead
  const typeFirst = document.documentElement.dataset.device !== "phone";
  return (
    <Dialog open={open} onClose={close} title="Keyboard shortcuts" titleExtra={search} initialFocus={typeFirst ? searchRef : undefined} width={720}>
      <div className="td-shortcuts-dialog-grid">
        {shown.map((sec) => (
          <section key={sec.title} className="td-shortcuts-dialog-section">
            <h3>{sec.title}</h3>
            <div className="td-shortcuts-dialog-rows">
              {sec.rows.map((r, i) => (
                <div key={i} className="td-shortcuts-dialog-row">
                  <Keys keys={r[0]} />
                  <span className="td-shortcuts-dialog-description">{r[1]}</span>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
      {shown.length ? null : <EmptyState compact surface="card" title="No shortcuts match" />}
      <div className="td-shortcuts-dialog-note">{note ?? (SHORTCUTS.isMac ? "⌘ is Ctrl on Windows and Linux. " : "Cmd substitutes for Ctrl on macOS. ") + "Shortcuts pause while you’re typing in a field."}</div>
    </Dialog>
  );
}
