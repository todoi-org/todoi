// NewItemDialog — N: a new Item from anywhere in the app, in the focused Item's List or the one used last. Built on the
// item overlay's shell (Modal) so it reads as the Item it makes: the title field in the
// title row (the A field's quick-add syntax, #label @assignee !priority due… >List), Description and Subitems in the main
// column, and an aside with what the create request carries: List, Status, Priority, Project (the ProjectPicker) │
// Dates, Labels, Assignees. What the title's syntax names wins for one value (priority, due, >List); labels and
// assignees add up. ↵ in the title (or Add Item, or ctrl+↵ anywhere) adds it; the app then opens it in the item overlay,
// where files, cover, relations and Repeat follow. alt + M, S, P, D, L or A opens a field's picker, from the title
// too, and Suggest shortcuts names them. Spec: DESIGN.md › Interaction & keyboard (N).
import { useRef, useState, type KeyboardEvent } from "react";

import type { ItemPriority } from "../../../shared/enums";
import type { ItemStatus } from "../../../shared/item-status";
import { listOption } from "../board/listIcons";
import { Button } from "../core/Button";
import { DatesPicker, type DatesValue } from "../core/DatesPicker";
import { Icon, type IconName } from "../core/Icon";
import { IconButton } from "../core/IconButton";
import { NO_VALUE, PRIORITY_OPTIONS, STATUS_OPTIONS, priorityOf, priorityValue } from "../core/itemFields";
import { LabelPicker, type PickableLabel } from "../core/LabelPicker";
import { MemberPicker, type PickableMember } from "../core/MemberPicker";
import { Popover } from "../core/Popover";
import { ProjectPicker, type PickableList, type PickableProject } from "../core/ProjectPicker";
import { parseQuickAdd, type QuickAddOptions, type QuickAddResult } from "../core/quickAdd";
import { QuickAddInput } from "../core/QuickAddInput";
import { Select } from "../core/Select";
import { isComposing, SHORTCUTS, type NewItemField } from "../core/shortcuts";
import { Checklist, ChecklistAddRow, type ChecklistItem } from "./Checklist";
import { DescriptionEditor } from "./DescriptionEditor";
import { Modal } from "./Modal";
import "./ItemOverlay.css";
import "./NewItemDialog.css";

export interface NewItemDestination {
  project: string;
  projectIcon?: IconName | null;
  projectColor?: string;
  /** Unset while the Project's Lists load */
  list?: string;
}

export interface NewItemList {
  id: string;
  name: string;
  icon?: IconName | null;
  statusRole?: ItemStatus | null;
}

/** What the window's fields hold besides the title, for the create request */
export interface NewItemFields {
  /** undefined: as the List gives it (its Status role, else none) */
  status?: ItemStatus | null;
  priority: ItemPriority | null;
  start: string | null;
  due: string | null;
  dueTime: string | null;
  labelIds: string[];
  assigneeIds: string[];
  description: string;
  subitems: Array<{ title: string; done: boolean }>;
}

export interface NewItemDialogProps {
  open: boolean;
  onClose: () => void;
  destination: NewItemDestination;
  /** The destination Project's shown Lists, and the one it goes to: the List field (unset while they load) */
  lists?: NewItemList[];
  listId?: string;
  onPickList?: (listId: string) => void;
  /** The Project's "Status follows List": a List with a Status role then stands for the Status field */
  linkStatuses?: boolean;
  labels?: ReadonlyArray<PickableLabel>;
  members?: ReadonlyArray<PickableMember>;
  /** Settings › Default priority: the Priority field's start */
  defaultPriority?: ItemPriority | null;
  today?: string;
  /** The destination's labels, members and Lists for the quick-add syntax */
  quickAdd?: QuickAddOptions;
  /** Enter, ctrl+↵ or Add Item with a title */
  onSubmit: (parsed: QuickAddResult, fields: NewItemFields) => void;
  /** Projects to file it in instead (the ProjectPicker); without them the destination is fixed */
  projects?: PickableProject[];
  loadLists?: (projectId: string) => Promise<PickableList[]>;
  onPickDestination?: (project: PickableProject, list: PickableList) => void;
}

const NONE: never[] = [];
/** Each aside field's trigger, which its alt key presses */
const FIELD_TRIGGER: Record<NewItemField, string> = {
  list: 'button[aria-label^="List"]',
  status: 'button[aria-label="Status"]',
  priority: 'button[aria-label="Priority"]',
  dates: 'button[aria-label^="Dates"]',
  labels: 'button[aria-label^="Labels"]',
  assignees: 'button[aria-label^="Assignees"]',
};

export function NewItemDialog({ open, onClose, destination, lists, listId, onPickList, linkStatuses, labels = NONE, members = NONE, defaultPriority = null, today, quickAdd, onSubmit, projects, loadLists, onPickDestination }: NewItemDialogProps) {
  const input = useRef<HTMLInputElement>(null);
  const [picking, setPicking] = useState(false);
  const [status, setStatus] = useState<ItemStatus | null | undefined>(undefined);
  const [priority, setPriority] = useState<ItemPriority | null>(defaultPriority);
  const [dates, setDates] = useState<DatesValue>({ start: null, due: null, time: null });
  const [labelIds, setLabelIds] = useState<string[]>([]);
  const [assigneeIds, setAssigneeIds] = useState<string[]>([]);
  const [subitems, setSubitems] = useState<ChecklistItem[]>([]);
  const [subDraft, setSubDraft] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  // The description as saved in its editor, and what is typed there and not saved yet: both are the Item's
  const description = useRef("");
  const [descriptionShown, setDescriptionShown] = useState("");
  const descriptionDraft = useRef<string | null>(null);
  const ready = !!destination.list;
  const list = lists?.find((l) => l.id === listId);
  // Labels and people belong to a Project: picks from another one (before the Project changed) are left out
  const shownLabels = labelIds.filter((id) => labels.some((l) => l.id === id));
  const shownAssignees = assigneeIds.filter((id) => members.some((m) => m.id === id));
  // A List that sets the Status stands for the Status field, as in the item overlay (statusLock)
  const byList = !!(linkStatuses && list?.statusRole);
  const statusShown = status === undefined ? (list?.statusRole ?? NO_VALUE) : (status ?? NO_VALUE);
  const statusName = STATUS_OPTIONS.find((o) => o.value === statusShown)?.label ?? "No status";

  const submit = (parsed: QuickAddResult) => {
    if (!ready || !parsed.title) return;
    onSubmit(parsed, {
      status: byList ? undefined : status,
      priority,
      start: dates.start,
      due: dates.due,
      dueTime: dates.time,
      labelIds: shownLabels,
      assigneeIds: shownAssignees,
      description: (descriptionDraft.current ?? description.current).trim(),
      subitems: [...subitems.map((s) => ({ title: s.text, done: s.done })), ...(subDraft.trim() ? [{ title: subDraft.trim(), done: false }] : [])],
    });
  };
  const submitTyped = () => {
    const parsed = parseQuickAdd(input.current?.value ?? "", quickAdd);
    if (parsed.title) submit(parsed);
    else input.current?.focus();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !isComposing(e)) {
      e.preventDefault();
      submitTyped();
    }
  };
  // alt + a letter: that field's picker, caught on the way down so the title field (which keeps its keys to itself)
  // doesn't take it; not from inside an open picker, whose keys are its own
  const onFieldKey = (e: KeyboardEvent) => {
    if (isComposing(e)) return;
    const field = SHORTCUTS.newItemField(e);
    if (!field || (e.target as Element).closest?.('.td-popover, [role="listbox"], [role="menu"]')) return;
    e.preventDefault();
    const aside = (e.currentTarget as HTMLElement).querySelector(".td-new-item-aside");
    // A List that sets the Status stands for the Status field
    const trigger = aside?.querySelector<HTMLElement>(FIELD_TRIGGER[field === "status" && byList ? "list" : field]);
    if (!trigger || trigger.matches(":disabled")) return;
    trigger.focus();
    trigger.click();
  };

  const label = destination.list ? `${destination.project} › ${destination.list}` : destination.project;
  const projectButton = (
    <Button variant="outline" data-block="true" className="td-aside-btn td-new-item-to" iconAfter={onPickDestination ? "chevron-down" : undefined} aria-label={`Project: ${label}${onPickDestination ? ", change" : ""}`} title="Project" disabled={!onPickDestination}>
      <Icon name={destination.projectIcon ?? "kanban"} size={16} color={destination.projectColor} />
      <span className="td-new-item-to-text">Project: {destination.project}</span>
    </Button>
  );
  const addSubitem = (text: string) => {
    setSubitems((all) => [...all, { id: `new-${all.length}-${Date.now()}`, text, done: false }]);
    setSubDraft("");
    setAddOpen(true);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      aria-label="New Item"
      initialFocus={input}
      // Suggest shortcuts: the window's keys while focus is in it, the title included (ShortcutHint › new-item-window)
      rootProps={{ onKeyDown, onKeyDownCapture: onFieldKey, "data-td-hint": "new-item-window" }}
      title={<QuickAddInput {...quickAdd} className="td-new-item-title" autoFocus={false} inputRef={input} aria-label="Item title" placeholder="Item title" onSubmit={submit} onCancel={onClose} />}
      corner={
        <>
          <span className="td-modal-key td-new-item-key">New Item</span>
          <IconButton name="x" label="Close" variant="ghost" onClick={onClose} />
        </>
      }
      aside={
        <div className="td-aside-stack td-new-item-aside">
          <Select
            block
            tier="detached"
            aria-label={byList ? `List. Sets Status, now ${statusName}` : "List"}
            title={byList ? "List · sets Status" : "List"}
            value={listId ?? ""}
            options={(lists ?? []).map(listOption)}
            busy={!lists}
            placeholder="List"
            renderValue={list ? () => <span className="td-overlay-select-value">List: {list.name}</span> : undefined}
            width={200}
            onChange={(v) => onPickList?.(v)}
          />
          {byList ? null : (
            <Select
              block
              tier="detached"
              aria-label="Status"
              title="Status"
              value={statusShown}
              options={STATUS_OPTIONS}
              renderValue={() => <span className="td-overlay-select-value">{statusShown === NO_VALUE ? statusName : `Status ${statusName}`}</span>}
              width={200}
              onChange={(v) => setStatus(v === NO_VALUE ? null : (v as ItemStatus))}
            />
          )}
          <Select block tier="detached" aria-label="Priority" title="Priority" placeholder="Priority" icon="flag" value={priorityValue(priority)} width={184} options={PRIORITY_OPTIONS} onChange={(v) => setPriority(priorityOf(v))} />
          {onPickDestination ? (
            <Popover open={picking} onOpenChange={setPicking} trigger={projectButton} tier="detached" placement="bottom-start" width={280} role="dialog" aria-label="Add to Project" block>
              <ProjectPicker
                projects={projects ?? []}
                loadLists={loadLists}
                heading="Add to Project"
                note={null}
                onPick={(project, l) => {
                  setPicking(false);
                  onPickDestination(project, l);
                  input.current?.focus();
                }}
              />
            </Popover>
          ) : (
            projectButton
          )}
          <div className="td-aside-divider" />
          <DatesPicker block tier="detached" start={dates.start} due={dates.due} time={dates.time} today={today} onChange={setDates} />
          <LabelPicker block tier="detached" labels={labels} value={shownLabels} onChange={setLabelIds} />
          <MemberPicker block tier="detached" members={members} value={shownAssignees} onChange={setAssigneeIds} />
        </div>
      }
    >
      <div className="td-overlay-main td-new-item-main">
        <div className="td-overlay-description">
          <DescriptionEditor
            value={descriptionShown}
            members={members}
            saveLabel="Done"
            onChange={(md) => {
              description.current = md;
              descriptionDraft.current = null;
              setDescriptionShown(md);
            }}
            onDraft={(d) => {
              descriptionDraft.current = d;
            }}
          />
        </div>
        {subitems.length ? (
          <div className="td-overlay-subitems">
            <Checklist
              items={subitems}
              onToggle={(id, done) => setSubitems((all) => all.map((s) => (s.id === id ? { ...s, done } : s)))}
              onReorder={(id, index) =>
                setSubitems((all) => {
                  const moved = all.find((s) => s.id === id);
                  if (!moved) return all;
                  const rest = all.filter((s) => s.id !== id);
                  return [...rest.slice(0, index), moved, ...rest.slice(index)];
                })
              }
              onAddItem={addSubitem}
              addOpen={addOpen}
              addDraft={subDraft}
              onAddDraft={setSubDraft}
              onAddClose={() => setAddOpen(false)}
              onDeleteItem={(id) => setSubitems((all) => all.filter((s) => s.id !== id))}
              onDelete={() => setSubitems([])}
            />
          </div>
        ) : (
          <div className="td-overlay-addsub">
            <ChecklistAddRow onCommit={addSubitem} onDraft={setSubDraft} />
          </div>
        )}
        <div className="td-new-item-foot">
          <span className="td-new-item-hint">↵ adds it and opens it · esc cancels</span>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!ready} onClick={submitTyped}>
            Add Item
          </Button>
        </div>
      </div>
    </Modal>
  );
}
