// ProjectDialog — "New project" / "New project group" on the shared Dialog. One screen: the icon /
// colour tile (with a pencil: tap to change) before a 36px name field, the Project group as a crumb
// under the name (as Project settings shows it), Start from (templates + copy an existing project),
// Visibility. Enter creates, Esc cancels. kind="group": name + Item ID prefix suggested from the
// name; with `editGroup` the same form renames a group or changes its prefix ("Edit project group",
// Save). Spec: DESIGN.md › Project lifecycle › Create.
import { useRef, useState, type Ref, type RefObject } from "react";

import type { IconColor, ProjectVisibility } from "../../../shared/enums";
import type { ItemStatus } from "../../../shared/item-status";
import { PROJECT_TEMPLATES, suggestKeyPrefix, type ProjectTemplateId } from "../../../shared/projects";
import { Button } from "../core/Button";
import { Dialog } from "../core/Dialog";
import { useProjectIcons } from "../core/appearance";
import { Icon, type IconName } from "../core/Icon";
import { InlineError } from "../core/InlineError";
import { Select } from "../core/Select";
import { TextField } from "../core/TextField";
import { ProjectIconPicker } from "./ProjectIconPicker";
import { projectIconColorVar } from "../board/listIcons";
import "./ProjectDialog.css";

/** `hint` is the short form (the create dialog's Visibility menu), `detail` the sentence the Members menu shows */
export const PROJECT_VISIBILITY: ReadonlyArray<{ value: ProjectVisibility; label: string; icon: IconName; hint: string; detail: string }> = [
  { value: "private", label: "Private", icon: "lock", hint: "Only members", detail: "Only Project members can see it" },
  { value: "shared", label: "Shared", icon: "users", hint: "Anyone with a Todoi account", detail: "Anyone with a Todoi account and the link can view" },
  { value: "public", label: "Public", icon: "globe", hint: "Anyone with the link", detail: "Anyone with the link can view" },
];
// The board glyph goes to Kanban; Three steps is a checklist of stages
// Blank is a page, not an unticked box
const TEMPLATE_ICONS: Record<string, IconName> = { blank: "file", simple: "list-checks", intake: "kanban" };
/** The Project tile follows the template until an icon is picked: a template glyph that is also a Project icon */
const templateTileIcon = (tpl: string): IconName | null => (tpl === "intake" ? "kanban" : tpl === "simple" ? "list-checks" : null);

export interface NewProject {
  name: string;
  icon: IconName;
  /** The icon color; null is Automatic (the plain ink) */
  color: IconColor | null;
  /** Null when the account has no Project group yet: the host makes one ("Projects") first */
  groupId: string | null;
  templateId: string;
  /** The template's own first view (Kanban → board) */
  defaultView?: "list" | "board" | "calendar";
  lists: ReadonlyArray<readonly [string, ItemStatus?]> | null;
  copyFrom: string | null;
  visibility: ProjectVisibility;
}
export interface NewGroup {
  name: string;
  keyPrefix: string;
}

export interface ProjectDialogProps {
  open: boolean;
  kind?: "project" | "group";
  groups?: Array<{ id: string; name: string }>;
  defaultGroupId?: string;
  /** Start from preselected (a template id) */
  defaultTemplate?: string;
  /** Existing projects to copy from */
  projects?: Array<{ id: string; name: string; icon?: IconName | null; color?: IconColor | string | null }>;
  /** The dialog waits on a returned promise: it stays open with the values and shows the reason when it rejects */
  onCreateProject?: (p: NewProject) => void | Promise<unknown>;
  onCreateGroup?: (g: NewGroup) => void | Promise<unknown>;
  /** kind="group": the group to edit, its fields filled in; Save calls `onSaveGroup` instead of creating one */
  editGroup?: NewGroup;
  onSaveGroup?: (g: NewGroup) => void | Promise<unknown>;
  /** kind="group": makes "Projects page" in the hint a link that goes there */
  onOpenProjects?: () => void;
  onClose: () => void;
}

/**
 * An account with no Project yet: the three templates as big choices (the dialog's own rows), each opening New
 * Project with it picked. The host puts them in its empty state; the welcome asks with them too.
 */
export function FirstProjectChoices({ onPick, firstRef }: { onPick: (templateId: ProjectTemplateId) => void; firstRef?: Ref<HTMLButtonElement> }) {
  return (
    <div className="td-project-dialog-template-list td-first-project" role="list" aria-label="Start your first Project">
      {PROJECT_TEMPLATES.map((t, i) => (
        <div key={t.id} role="listitem">
          <button type="button" ref={i === 0 ? firstRef : undefined} className="td-project-dialog-template-row" onClick={() => onPick(t.id)}>
            <Icon name={TEMPLATE_ICONS[t.id] ?? "kanban"} size={16} color="var(--ink-600)" />
            <span className="td-project-dialog-template-name">
              <b>{t.name}</b>
              <span>{t.hint}</span>
            </span>
            <span className="td-project-dialog-template-check">
              <Icon name="chevron-right" size={16} />
            </span>
          </button>
        </div>
      ))}
    </div>
  );
}

export function ProjectDialog({ open, kind = "project", groups = [], defaultGroupId, defaultTemplate, projects = [], onCreateProject, onCreateGroup, editGroup, onSaveGroup, onOpenProjects, onClose }: ProjectDialogProps) {
  const nameRef = useRef<HTMLInputElement>(null);
  const editing = kind === "group" && !!editGroup;
  return (
    <Dialog open={open} onClose={onClose} title={kind === "group" ? (editing ? "Edit Project group" : "New Project group") : "New Project"} width={480} initialFocus={nameRef}>
      {open ? <ProjectForm nameRef={nameRef} kind={kind} groups={groups} defaultGroupId={defaultGroupId} defaultTemplate={defaultTemplate} projects={projects} onCreateProject={onCreateProject} onCreateGroup={onCreateGroup} editGroup={editing ? editGroup : undefined} onSaveGroup={onSaveGroup} onOpenProjects={onOpenProjects} onClose={onClose} /> : null}
    </Dialog>
  );
}

function ProjectForm({ nameRef, kind, groups, defaultGroupId, defaultTemplate, projects, onCreateProject, onCreateGroup, editGroup, onSaveGroup, onOpenProjects, onClose }: { nameRef: RefObject<HTMLInputElement | null> } & Required<Pick<ProjectDialogProps, "kind" | "groups" | "projects">> & Pick<ProjectDialogProps, "defaultGroupId" | "defaultTemplate" | "onCreateProject" | "onCreateGroup" | "editGroup" | "onSaveGroup" | "onOpenProjects" | "onClose">) {
  const isGroup = kind === "group";
  // Minimal shows no project glyphs anywhere, so it has no icon tile here either: the name leads (as Project settings does)
  const projectIcons = useProjectIcons();
  const [name, setName] = useState(editGroup?.name ?? "");
  const [pickedIcon, setIcon] = useState<IconName | null>(null);
  const [color, setColor] = useState<IconColor | null>("blue");
  const [groupId, setGroupId] = useState<string | null>(defaultGroupId ?? groups[0]?.id ?? null);
  const [tpl, setTpl] = useState<string>(defaultTemplate ?? PROJECT_TEMPLATES[0].id);
  const [copyFrom, setCopyFrom] = useState<string | null>(projects[0]?.id ?? null);
  const [vis, setVis] = useState<ProjectVisibility>("private");
  // An edited group keeps its prefix until it is typed over; a new one follows the name
  const [abbr, setAbbr] = useState(editGroup?.keyPrefix ?? "");
  const [abbrTouched, setAbbrTouched] = useState(!!editGroup);
  const finalAbbr = (abbrTouched ? abbr : suggestKeyPrefix(name)).toUpperCase();
  const nameMissing = !name.trim();
  const abbrBad = isGroup && !/^[A-Z0-9]{2,5}$/.test(finalAbbr);
  // No group yet is fine: the host makes a "Projects" group first
  const valid = !nameMissing && !abbrBad;
  // Create stays pressable; pressed (or Enter) before the form is ready, it marks what's missing and
  // goes there. The mark clears as soon as the field is filled in.
  const [tried, setTried] = useState(false);
  const abbrRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const icon = pickedIcon ?? templateTileIcon(tpl) ?? "kanban";
  const nameError = tried && nameMissing ? (isGroup ? "Give the group a name" : "Give the Project a name") : null;
  // The prefix's own hint says the rule; a refused prefix turns it red rather than repeating it
  const abbrError = tried && abbrBad;
  /** Nothing is cleared until the server has it; a failure keeps every value and says why. */
  const submit = async () => {
    if (pending) return;
    if (!valid) {
      setTried(true);
      (nameMissing ? nameRef : abbrBad ? abbrRef : null)?.current?.focus();
      return;
    }
    const t = PROJECT_TEMPLATES.find((x) => x.id === tpl);
    setPending(true);
    setError(null);
    try {
      await (isGroup
        ? (editGroup ? onSaveGroup : onCreateGroup)?.({ name: name.trim(), keyPrefix: finalAbbr })
        : onCreateProject?.({ name: name.trim(), icon, color, groupId, templateId: tpl, defaultView: t && "view" in t ? t.view : undefined, lists: tpl === "copy" ? null : (t?.lists ?? []), copyFrom: tpl === "copy" ? copyFrom : null, visibility: vis }));
    } catch (err) {
      { const what = `${editGroup ? "save" : "create"} the ${isGroup ? "Project group" : "Project"}`; setError(err instanceof Error && err.message ? `Couldn't ${what}: ${err.message}` : `Couldn't ${what}. Your entries are still here. Try again.`); }
    } finally {
      setPending(false);
    }
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void submit();
    } else if (e.key.length === 1) e.stopPropagation();
  };
  const row = (label: string, hint: React.ReactNode, ctl: React.ReactNode, hintId?: string, hintError?: boolean) => (
    <div className="td-project-dialog-row">
      <div className="td-project-dialog-rowtext">
        <span className="td-project-dialog-label">{label}</span>
        {hint ? (
          <span id={hintId} className="td-project-dialog-hint" data-error={hintError || undefined}>
            {hint}
          </span>
        ) : null}
      </div>
      {ctl}
    </div>
  );
  const tplRows = [
    ...PROJECT_TEMPLATES.map((t) => ({ id: t.id, name: t.name, hint: t.hint, icon: TEMPLATE_ICONS[t.id] ?? "kanban" })),
    ...(projects.length ? [{ id: "copy", name: "Copy an existing Project", hint: "Lists and settings, not the Items", icon: "copy" as IconName }] : []),
  ];
  return (
    <>
      <div className="td-project-dialog-name" data-tile={isGroup || projectIcons ? undefined : "none"}>
        {isGroup ? (
          <span className="td-project-icon-picker-tile td-project-dialog-grouptile" aria-hidden>
            <Icon name="folders" size={18} color="var(--ink-600)" />
          </span>
        ) : projectIcons ? (
          <ProjectIconPicker icon={icon} color={color} size={36} iconSize={18} editBadge onChange={(v) => {
            setIcon(v.icon);
            setColor(v.color);
          }} />
        ) : null}
        <TextField ref={nameRef} className="td-project-dialog-namefield" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={onKey} placeholder={isGroup ? "Group name" : "Project name"} aria-label={isGroup ? "Group name" : "Project name"} aria-invalid={nameError ? true : undefined} aria-describedby={nameError ? "td-project-dialog-name-error" : undefined} />
        {nameError ? (
          <p id="td-project-dialog-name-error" className="td-project-dialog-fielderror" role="alert">
            {nameError}
          </p>
        ) : null}
        {!isGroup && groups.length ? (
          <span className="td-project-dialog-group">
            <Select aria-label="Project group" title="Project group" variant="ghost" value={groupId} options={groups.map((g) => ({ value: g.id, label: g.name, icon: "folders" as IconName }))} onChange={(v) => setGroupId(v)} tier="detached" width={220} />
          </span>
        ) : null}
      </div>
      {isGroup ? (
        <>
          {row("Item ID prefix", `Items in this group get keys like ${finalAbbr || "ABC"}-1. 2–5 letters or digits.`, <input ref={abbrRef} className="td-field td-project-dialog-mono" value={finalAbbr} maxLength={5} aria-label="Item ID prefix" aria-invalid={abbrError || undefined} aria-describedby="td-project-dialog-abbr-hint" onChange={(e) => {
            setAbbrTouched(true);
            setAbbr(e.target.value.replace(/[^A-Za-z0-9]/g, ""));
          }} onKeyDown={onKey} />, "td-project-dialog-abbr-hint", abbrError)}
          {editGroup
            ? null
            : row(
                "Projects",
                <>
                  Add Projects to the group afterwards from the sidebar or the{" "}
                  {onOpenProjects ? (
                    <button type="button" className="td-project-dialog-link" onClick={onOpenProjects}>
                      Projects page
                    </button>
                  ) : (
                    "Projects page"
                  )}
                  .
                </>,
                null,
              )}
        </>
      ) : (
        <>
          <div className="td-project-dialog-template">
            <div className="td-project-dialog-template-head">Start from</div>
            <div className="td-project-dialog-template-list" role="radiogroup" aria-label="Template">
              {tplRows.map((t) => (
                <div key={t.id}>
                  <button type="button" className="td-project-dialog-template-row" role="radio" aria-checked={tpl === t.id} tabIndex={tpl === t.id ? 0 : -1} onClick={() => setTpl(t.id)} onKeyDown={(e) => {
                    // One Tab stop; the arrow keys move and select, as a radio group does
                    const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
                    if (!step) return onKey(e);
                    e.preventDefault();
                    const i = (tplRows.findIndex((r) => r.id === t.id) + step + tplRows.length) % tplRows.length;
                    setTpl(tplRows[i]!.id);
                    e.currentTarget.closest('[role="radiogroup"]')?.querySelectorAll<HTMLElement>(':scope > div > [role="radio"]')[i]?.focus();
                  }}>
                    <Icon name={t.icon} size={16} color="var(--ink-600)" />
                    <span className="td-project-dialog-template-name">
                      <b>{t.name}</b>
                      {t.hint ? <span>{t.hint}</span> : null}
                    </span>
                    <span className="td-project-dialog-template-check">{tpl === t.id ? <Icon name="check" size={16} /> : null}</span>
                  </button>
                  {t.id === "copy" && tpl === "copy" ? (
                    <div className="td-project-dialog-copyrow">
                      <Select aria-label="Project to copy" value={copyFrom} options={projects.map((p) => ({ value: p.id, label: p.name, icon: p.icon ?? "kanban", iconColor: projectIconColorVar(p.color) }))} onChange={(v) => setCopyFrom(v)} tier="detached" width={260} />
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
          {row("Visibility", null, <Select aria-label="Visibility" value={vis} options={PROJECT_VISIBILITY.map((v) => ({ value: v.value, label: v.label, icon: v.icon, hint: v.hint }))} onChange={(v) => setVis(v)} placement="bottom-end" tier="detached" width={260} />)}
        </>
      )}
      <InlineError message={error} className="td-project-dialog-error" />
      <div className="td-project-dialog-foot">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="primary" disabled={pending} onClick={() => void submit()}>
          {editGroup ? (pending ? "Saving…" : "Save") : pending ? "Creating…" : isGroup ? "Create Project group" : "Create Project"}
        </Button>
      </div>
    </>
  );
}
