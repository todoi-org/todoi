// N (and Create › New Item, the palette's New Item): the New Item dialog on real data. It files the Item in newItemTarget's Project and List (the
// one on screen, else the last open or last used, in the List last used there), lets the person pick another, adds it
// as quick-add would (Settings' default priority, #labels, @people, >List) with what the window's fields hold (Status,
// Priority, dates, Labels, Assignees, Description, Subitems), and opens it in the item overlay.
import { useMemo, useState } from "react";

import type { GroupWithProjects, Item, Label } from "../data/api";
import { useLabels, useProject, useProjectItems } from "../data/queries";
import type { IconName } from "../design/core/Icon";
import type { PickableProject } from "../design/core/ProjectPicker";
import { NewItemDialog } from "../design/overlay/NewItemDialog";
import { getLastProject } from "./lastProject";
import { newItemTarget } from "./lastList";
import { useProjectNavigate } from "./projectNav";
import { useProjectActions } from "./useProjectActions";
import { useProjectPicker } from "./useProjectPicker";
import type { ItemContainer } from "./session";
import { useToday } from "./today";
import { projectIconColorVar } from "../design/board/listIcons";
import { pickableMember } from "./items";

const NO_LABELS: Label[] = [];
const NO_ITEMS: Item[] = [];
/** Stands in for the destination while it loads: nothing can be added until it is there */
const LOADING: ItemContainer = { keyPrefix: "", linkStatuses: false, lists: [], members: [] };

/** The Projects a new Item can go to, in sidebar order: those the account may change (not a viewer's) */
export function writableProjects(groups: ReadonlyArray<GroupWithProjects> | undefined) {
  return (groups ?? []).flatMap((g) => g.projects.filter((p) => p.role && p.role !== "viewer").map((p) => ({ ...p, group: g.name })));
}

/** Where the window starts: a Project (else the one on screen, the last open, the last used or the first), and in it a List (else the one last used there) */
export interface NewItemStart {
  projectId?: string;
  listId?: string;
}

export interface NewItemHostProps {
  /** The sidebar's groups, in its order */
  groups: ReadonlyArray<GroupWithProjects> | undefined;
  /** The Project on screen */
  projectId?: string;
  /** The Project on screen is in Board view */
  fromBoard?: boolean;
  start?: NewItemStart;
  onClose: () => void;
}

/** Mount while open: where the Item goes is settled when it opens. */
export function NewItemHost({ groups, projectId, fromBoard, start, onClose }: NewItemHostProps) {
  const projects = useMemo(() => writableProjects(groups), [groups]);
  const [chosen, setChosen] = useState(() => {
    const at = newItemTarget({ onScreen: start?.projectId ?? projectId, lastOpen: getLastProject(), projects });
    return at && start?.listId && at.projectId === start.projectId ? { ...at, listId: start.listId } : at;
  });
  const target = chosen?.projectId ?? "";
  const project = useProject(target);
  const items = useProjectItems(target);
  const labels = useLabels(target);
  const picker = useProjectPicker("");
  const goToProject = useProjectNavigate();
  const today = useToday();
  const lists = useMemo(() => project.data?.lists.filter((l) => !l.hidden), [project.data]);
  // The List chosen if it is still there and shown, else the one last used in that Project, else its first.
  const listId = lists ? (newItemTarget({ onScreen: target, projects: [{ id: target, lists }] })?.listId ?? null) : null;
  const list = chosen?.listId && lists?.some((l) => l.id === chosen.listId) ? lists.find((l) => l.id === chosen.listId) : lists?.find((l) => l.id === listId);
  const summary = projects.find((p) => p.id === target);
  const pickable: PickableProject[] = useMemo(() => {
    const writable = new Set(projects.map((p) => p.id));
    return picker.projects.filter((p) => writable.has(p.id));
  }, [picker.projects, projects]);
  const actions = useProjectActions(target, project.data ?? LOADING, items.data ?? NO_ITEMS, labels.data ?? NO_LABELS);
  const quickAdd = useMemo(() => ({ ...actions.quickAdd, today }), [actions.quickAdd, today]);
  const ready = !!(project.data && items.data && labels.data && list);
  const shownLists = useMemo(() => lists?.map((l) => ({ id: l.id, name: l.name, icon: l.icon as IconName | null, statusRole: l.statusRole })), [lists]);
  const members = useMemo(() => actions.people.map(pickableMember), [actions.people]);
  if (!chosen || !summary) return null;
  return (
    <NewItemDialog
      open
      onClose={onClose}
      destination={{ project: summary.name, projectIcon: (summary.icon as IconName | null) ?? null, projectColor: projectIconColorVar(summary.color), list: ready ? list?.name : undefined }}
      lists={ready ? shownLists : undefined}
      listId={list?.id}
      onPickList={(id) => setChosen({ projectId: target, listId: id })}
      linkStatuses={!!project.data?.linkStatuses}
      labels={labels.data ?? NO_LABELS}
      members={members}
      defaultPriority={actions.priorityOf() ?? null}
      today={today}
      quickAdd={quickAdd}
      onSubmit={(parsed, form) => {
        if (!ready || !list) return;
        const id = actions.addItem(list.id, parsed.title, parsed, fromBoard && target === projectId ? "top" : "bottom", { form });
        onClose();
        // On the same Project the view stays as it is; another opens in its default view.
        void goToProject(target, target === projectId ? (prev) => ({ ...prev, item: id, edit: undefined }) : { item: id });
      }}
      projects={pickable}
      loadLists={picker.loadLists}
      onPickDestination={(p, l) => setChosen({ projectId: p.id, listId: l.id })}
    />
  );
}
