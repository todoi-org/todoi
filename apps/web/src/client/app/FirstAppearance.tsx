import { createContext, useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { flushSync } from "react-dom";

import type { ProjectTemplateId } from "../../shared/projects";
import { useProjectMutations } from "../data/projects";
import { useAppearance } from "../design/core/appearance";
import { Button } from "../design/core/Button";
import { Dialog } from "../design/core/Dialog";
import { Segmented } from "../design/core/Segmented";
import { FirstProjectChoices } from "../design/project/ProjectDialog";
import { APPEARANCE_STORAGE_KEY, defaultBackground, foregroundsOf, MODES, THEMES, type ModeId, type ThemeId } from "../design/core/themes";
import { APPEARANCE_ACCOUNT_KEY } from "./appearanceSync";
import { usePrefs, type Prefs } from "./prefs";
import "./FirstAppearance.css";

// Read before appearance sync claims this browser. A returning guest who signs up has already had the offer.
function newBrowser() {
  try {
    return !localStorage.getItem(APPEARANCE_ACCOUNT_KEY) && !localStorage.getItem(APPEARANCE_STORAGE_KEY) && !localStorage.getItem("td-prefs");
  } catch {
    return true;
  }
}

// An Item link opens its own modal. Keep its URL and let it take focus once the picker is out of the way.
export const DeferItemOverlay = createContext(false);

export function useFirstAppearance(prefs: Prefs | undefined, loading: boolean, signedIn: boolean) {
  const [eligible] = useState(newBrowser);
  const [dismissed, setDismissed] = useState(false);
  const open = !!prefs?.offerAppearance && eligible && !prefs.appearance && !dismissed;
  useEffect(() => {
    // A guest is local to this browser. Never queue a preference edit just because an offline
    // reload returned the old offer. For a new account, retire it on other devices too.
    if (prefs?.offerAppearance && !open && (dismissed || signedIn)) usePrefs.getState().set({ offerAppearance: false });
  }, [prefs?.offerAppearance, open, dismissed, signedIn]);
  return { open, dismiss: () => setDismissed(true), deferOverlay: open || (eligible && loading) };
}

const SAMPLE_LISTS: ReadonlyArray<{ status: "todo" | "doing"; name: string; items: ReadonlyArray<{ title: string; label?: string; color?: string }> }> = [
  { status: "todo", name: "To-do", items: [{ title: "Book flights", label: "travel", color: "teal" }, { title: "Call Sam", label: "family", color: "orange" }, { title: "Plan dinner" }] },
  { status: "doing", name: "Doing", items: [{ title: "Pack", label: "travel", color: "teal" }, { title: "Buy map" }] },
];

/** A look's picture: the corner of a Board where it meets the sidebar, in the theme's own colors and type. */
function BoardPreview({ theme, mode }: { theme: ThemeId; mode: ModeId }) {
  const canvas = defaultBackground(theme, mode);
  const foreground = foregroundsOf(theme, mode)[0];
  const style = {
    "--chrome-canvas": canvas,
    "--surface-list": foreground?.list ?? (theme === "minimal" ? canvas : undefined),
    "--surface-card": foreground?.card ?? (theme === "minimal" ? canvas : undefined),
  } as CSSProperties;
  return (
    <span aria-hidden="true" className="td-look-board" data-theme={theme} data-mode={mode} style={style}>
      <span className="td-look-page">
        {SAMPLE_LISTS.map((list) => (
          <span key={list.status} className={`td-look-list td-look-${list.status}`}>
            <span className="td-look-list-name">{list.name}</span>
            {list.items.map((item) => (
              <span key={item.title} className="td-look-item">
                {item.title}
                {item.label ? <span className="td-look-label" style={{ "--look-label": `var(--label-${item.color})` } as CSSProperties}>{item.label}</span> : null}
              </span>
            ))}
          </span>
        ))}
      </span>
      <span className="td-look-sidebar" />
    </span>
  );
}

/** Light first: it is the one picked when the step opens. */
const LOOK_MODES = [...MODES].reverse();

/**
 * The welcome (DESIGN.md › Welcome): how the person's first Project starts, then their look. `starter` is their untouched
 * starter Project; without one only the look is asked. What they picked (the template, the look) is applied when they
 * leave the look step, by Get started or by closing it, so Back changes nothing yet. Blank keeps the starter's one List
 * as it is, and a look left alone saves nothing.
 */
export function FirstAppearance({ starter: opened, onClose }: { starter: string | null; onClose: () => void }) {
  const [starter] = useState(opened);
  const appearance = useAppearance();
  const { shapeStarter } = useProjectMutations();
  const [step, setStep] = useState<"project" | "look">(starter ? "project" : "look");
  const [templateId, setTemplateId] = useState<ProjectTemplateId>("blank");
  const [look, setLook] = useState<{ theme: ThemeId; mode: ModeId }>({ theme: appearance.theme, mode: appearance.mode });
  const formId = useId();
  const lookId = (theme: ThemeId, mode: ModeId) => `${formId}-${theme}-${mode}`;
  // The welcome opens by itself, so it starts on its sentence: on a control, a first visit would open with Close outlined
  // and Enter closing it. Tab goes on to the first choice.
  const lead = useRef<HTMLParagraphElement>(null);
  // The button that moved on is gone: the next step's first choice, or the look that is picked, takes focus
  const firstTemplate = useRef<HTMLButtonElement>(null);
  const pickedLook = useRef<HTMLInputElement>(null);
  const go = (next: typeof step) => {
    flushSync(() => setStep(next));
    (next === "project" ? firstTemplate : pickedLook).current?.focus();
  };
  const finish = () => {
    appearance.set(look);
    if (starter && templateId !== "blank") shapeStarter.mutate({ projectId: starter, templateId });
    onClose();
  };

  if (step === "project")
    return (
      <Dialog open title="Welcome to Todoi" onClose={onClose} width={560} className="td-first-look" initialFocus={lead}>
        <p ref={lead} tabIndex={-1} className="td-welcome-lead">Let's set up your first Project. How should it start?</p>
        <FirstProjectChoices firstRef={firstTemplate} onPick={(id) => {
          setTemplateId(id);
          go("look");
        }} />
      </Dialog>
    );
  return (
    <Dialog
      open
      title={starter ? "Choose your look" : "Welcome to Todoi"}
      onClose={finish}
      width={560}
      className="td-first-look"
      initialFocus={lead}
      footerLead={starter ? <Button variant="ghost" icon="arrow-left" onClick={() => go("project")}>Back</Button> : undefined}
      footer={<Button variant="primary" type="submit" form={formId}>Get started</Button>}
    >
      <p ref={lead} tabIndex={-1} className="td-welcome-lead">{starter ? null : "Choose how Todoi looks. "}You can change it later in Settings.</p>
      <form
        id={formId}
        className="td-looks"
        ref={(form) => {
          pickedLook.current = form?.querySelector<HTMLInputElement>("input:checked") ?? null;
        }}
        onSubmit={(e) => {
          e.preventDefault();
          finish();
        }}
      >
        {THEMES.map(({ id: theme, label }) => (
          <div key={theme} className="td-look" data-picked={look.theme === theme ? "true" : undefined}>
            <label className="td-look-pick" htmlFor={lookId(theme, look.mode)}>
              <BoardPreview theme={theme} mode={look.mode} />
              <span>{label}</span>
            </label>
            <Segmented stretch aria-label={label} radio={{ name: formId, inputId: (mode) => lookId(theme, mode) }} value={look.theme === theme ? look.mode : undefined} options={LOOK_MODES} onChange={(mode) => setLook({ theme, mode })} />
          </div>
        ))}
      </form>
    </Dialog>
  );
}
