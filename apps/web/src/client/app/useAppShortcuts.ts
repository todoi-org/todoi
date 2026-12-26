// The app-level keyboard model (DESIGN.md › Shortcut map): everything that is not a per-item key.
// Single keys pause while typing and while a dialog is open; the G sequence waits three seconds for its second key
// (`chordArmed` while it does, for the "G…" chip) and takes that key before anything else on the page sees it (so
// "G then L" never opens a card's Labels). Escape, a click or any other key lets it go.
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

import { DOCS_URL } from "../../shared/docs";
import { inLayer, isTyping, onItem, SHORTCUTS, type GoTarget } from "../design/core/shortcuts";
import { useFeedback } from "./feedback";
import { setPickedView } from "./lastProject";
import { useProjectNavigate } from "./projectNav";
import { addTrigger } from "./quickAddRequest";

/** The guide is outside the app (shared/docs.ts): it opens beside the workspace. */
export const openDocs = () => void window.open(DOCS_URL, "_blank", "noreferrer");

export interface AppShortcutHandlers {
  projectId?: string;
  openPalette: () => void;
  openHelp: () => void;
  /** N: the New Item window (NewItemHost), in the focused Item's List (its id) or the one used last */
  openNewItem?: (focusedItemId?: string) => void;
  /** Any modal is open: single keys must not fire */
  modalOpen: boolean;
  clearFilters?: () => void;
  openFilter?: () => void;
  openSort?: () => void;
  openMembers?: () => void;
  openShare?: () => void;
  addList?: () => void;
  toggleSidebar?: () => void;
  /** Put the caret in the search field at the top of the sidebar (showing the sidebar first) */
  focusSearch?: () => void;
  /** V / shift+V: the next / previous saved view */
  stepSavedView?: (step: 1 | -1) => void;
  /** G then ↑ / ↓: the previous / next project in sidebar order */
  stepProject?: (step: 1 | -1) => void;
  /** G then ←: back to the last project, on a page outside one */
  backToProject?: () => void;
  /** shift+G: collapse or expand all groups (grouped List view) */
  toggleGroups?: () => void;
  /** shift+L: light / dark */
  toggleMode?: () => void;
  /** Ctrl/Cmd+S: save the current filters and sort as a view (only while there is something to save) */
  saveView?: () => void;
}

/** The Item KeyNav keeps in the tab order (the one focus was last on, else the first) */
const ROVING = "[data-td-keynav] :is(.td-card, .td-list-row)[tabindex=\"0\"]";
/** The id of the Item focus is on, if any (cards, rows and calendar chips carry it as their drag id) */
/** How long G waits for its second key: long enough for someone who types slowly or with one hand (WCAG 2.2.1). */
export const CHORD_MS = 3000;
const MODIFIER = /^(Shift|Control|Meta|Alt|AltGraph|CapsLock)$/;

const focusedItemId = (target: EventTarget | null) => (target instanceof Element ? (target.closest<HTMLElement>("[data-drag-id]")?.dataset.dragId ?? undefined) : undefined);

/** Installs the app's keys; returns whether G waits for its second key. */
export function useAppShortcuts(h: AppShortcutHandlers): { chordArmed: boolean } {
  const navigate = useNavigate();
  const [armed, setArmed] = useState(false);
  const goToProject = useProjectNavigate();
  const undo = useFeedback((s) => s.undo);
  const latest = useRef(h);
  useEffect(() => {
    latest.current = h;
  });
  useEffect(() => {
    let chord: ReturnType<typeof setTimeout> | null = null;
    let chordArmed = false;
    const go = (t: GoTarget) => {
      const c = latest.current;
      if (t.view && c.projectId) {
        // A view picked by its keys sticks like one picked by its button (lastProject.ts › setPickedView)
        setPickedView(t.view);
        void goToProject(c.projectId, (prev) => ({ ...prev, v: t.view, view: undefined }));
      }
      else if (t.nav === "docs") openDocs();
      else if (t.nav) void navigate({ to: `/${t.nav}` });
      else if (t.project === "back") c.backToProject?.();
      else if (t.project) c.stepProject?.(t.project === "next" ? 1 : -1);
    };
    const disarm = () => {
      chordArmed = false;
      if (chord) clearTimeout(chord);
      chord = null;
      setArmed(false);
    };
    // The G sequence, in the capture phase: its second key belongs to the sequence alone.
    const onChord = (e: KeyboardEvent) => {
      if (chordArmed && MODIFIER.test(e.key)) return;
      if (latest.current.modalOpen || isTyping()) {
        if (chordArmed) disarm();
        return;
      }
      if (chordArmed) {
        disarm();
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        const t = SHORTCUTS.goTarget(e.key);
        if (t && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          e.stopPropagation();
          go(t);
          return;
        }
      }
      if (SHORTCUTS.is("chord-g", e)) {
        chordArmed = true;
        setArmed(true);
        chord = setTimeout(disarm, CHORD_MS);
      }
    };
    const onPointer = () => {
      if (chordArmed) disarm();
    };
    const onKey = (e: KeyboardEvent) => {
      const c = latest.current;
      // Ctrl/Cmd+K works everywhere except inside a field; Ctrl+Z always.
      if (SHORTCUTS.is("palette", e)) {
        if (isTyping()) return;
        e.preventDefault();
        c.openPalette();
        return;
      }
      if (c.modalOpen || isTyping()) return;
      if (SHORTCUTS.is("chord-g", e)) return;
      if (SHORTCUTS.is("undo", e)) {
        e.preventDefault();
        undo();
      } else if (SHORTCUTS.is("help", e)) {
        e.preventDefault();
        c.openHelp();
      } else if (SHORTCUTS.is("search", e)) {
        e.preventDefault();
        c.focusSearch?.();
      } else if (SHORTCUTS.is("new-list", e)) {
        e.preventDefault();
        c.addList?.();
      } else if (SHORTCUTS.is("clear-filters", e)) {
        e.preventDefault();
        c.clearFilters?.();
      } else if (SHORTCUTS.is("filter", e)) {
        e.preventDefault();
        c.openFilter?.();
      } else if (inLayer(e.target) || e.defaultPrevented) {
        // The keys below act on the page; an open item, picker or menu keeps them for itself.
      } else if (SHORTCUTS.is("new-item", e) && c.openNewItem) {
        e.preventDefault();
        c.openNewItem(focusedItemId(e.target));
      } else if (SHORTCUTS.is("add-item", e) && !onItem(e.target)) {
        // A (with no Item focused; on one it is Assignees) opens quick-add in place: in the list or group of the Item
        // focus was last on (KeyNav's roving Item), else the first visible add trigger; a page without one (Settings,
        // the Calendar) gets the New Item window instead.
        const trigger = addTrigger(document, document.activeElement?.closest("[data-add-item], .td-list-section, .td-list-column") ? document.activeElement : document.querySelector(ROVING));
        if (trigger || c.openNewItem) e.preventDefault();
        if (trigger) trigger.click();
        else c.openNewItem?.();
      } else if (SHORTCUTS.is("sort", e) && c.openSort) {
        e.preventDefault();
        c.openSort();
      } else if (SHORTCUTS.is("sidebar", e) && c.toggleSidebar) {
        e.preventDefault();
        c.toggleSidebar();
      } else if (SHORTCUTS.is("collapse-groups", e) && c.toggleGroups) {
        e.preventDefault();
        c.toggleGroups();
      } else if (SHORTCUTS.is("mode", e) && c.toggleMode) {
        e.preventDefault();
        c.toggleMode();
      } else if (SHORTCUTS.is("save-view", e) && c.saveView) {
        e.preventDefault();
        c.saveView();
      } else if (SHORTCUTS.is("members", e) && c.openMembers) {
        e.preventDefault();
        c.openMembers();
      } else if (SHORTCUTS.is("share", e) && c.openShare) {
        e.preventDefault();
        c.openShare();
      } else {
        const step = c.stepSavedView ? SHORTCUTS.savedViewStep(e) : null;
        if (step) {
          e.preventDefault();
          c.stepSavedView!(step);
        }
      }
    };
    document.addEventListener("keydown", onChord, true);
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer, true);
    return () => {
      document.removeEventListener("keydown", onChord, true);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer, true);
      if (chord) clearTimeout(chord);
    };
  }, [navigate, goToProject, undo]);
  return { chordArmed: armed };
}
