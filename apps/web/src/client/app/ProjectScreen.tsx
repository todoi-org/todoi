// ProjectScreen — one project in the view the URL names: List (default), Board, Calendar. The URL
// also carries the filters and sort; selection lives here so it survives a view switch.
// Spec: DESIGN.md › Views, Filtering, Selection.
import { replaceEqualDeep, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type SyntheticEvent } from "react";
import { shallow } from "zustand/shallow";

import { currentPath } from "../basePath";
import type { GroupKey, IconColor } from "../../shared/enums";
import { listRoleForName, type ItemStatus } from "../../shared/item-status";
import { PROJECT_TEMPLATES } from "../../shared/projects";
import { findItemByRef, itemKeyNumber, itemRef } from "../../shared/projectLinks";
import { ApiError, type Item, type Label, type ProjectDetail } from "../data/api";
import { itemByKeyQuery, keys, useGroups, useLabels, useProject, useProjectItems } from "../data/queries";
import { BoardView } from "../design/board/BoardView";
import { DeleteListDialog } from "../design/board/DeleteListDialog";
import { ItemCard, type CardMenuAction } from "../design/board/ItemCard";
import type { BulkOption } from "../design/core/BulkBar";
import { MakeSubitemDrill } from "../design/core/ItemPicker";
import { ListColumn } from "../design/board/ListColumn";
import { ColumnTints, inCreationOrder } from "../design/core/columnTints";
import { useItemDnd, type DropTarget, type GroupDndOptions, type ItemDnd } from "../design/board/useItemDnd";
import { useListReorder } from "../design/board/useListReorder";
import { isReadOnly } from "../design/auth/GuestBar";
import { CalendarView } from "../design/calendar/CalendarView";
import type { CalendarItem, CalendarPeriod } from "../design/calendar/calendar";
import { BulkBar } from "../design/core/BulkBar";
import { DateCalendar } from "../design/core/DateCalendar";
import { LabelForm } from "../design/core/LabelPicker";
import { MenuDrillHead, MenuGroup } from "../design/core/Menu";
import { shakeRefused } from "../design/core/arrival";
import { EmptyState } from "../design/core/EmptyState";
import type { IconName } from "../design/core/Icon";
import type { SelectMode } from "../design/core/KeyNav";
import { isTyping, SHORTCUTS, type ItemAction } from "../design/core/shortcuts";
import { ViewSkeleton } from "../design/core/Skeleton";
import { useTouchDrag } from "../design/core/touchDrag";
import { useViewport } from "../design/core/viewport";
import { useAppearanceStore } from "../design/core/appearance";
import { ListRow } from "../design/list/ListRow";
import { ListGroups, type GroupDropCue } from "../design/list/ListGroups";
import { ListSection } from "../design/list/ListSection";
import { ListFind } from "../design/list/ListFind";
import { VIRTUAL_FROM, VirtualRows } from "../design/list/VirtualRows";
import { ListView } from "../design/list/ListView";
import type { QuickAddResult } from "../design/core/quickAdd";
import { CALENDAR_PERIODS, nextViewSearch, type DecodedViewState } from "../design/navigation/viewState";
import { useBlockedItems } from "./blocked";
import { addedHiddenNotice, filterViewItems, hiddenReason, itemComparator, sortLists } from "./filters";
import { usePrefs } from "./prefs";
import { useFeedback } from "./feedback";
import { groupAddNotice, groupDrop, groupItems, groupPreset } from "./groups";
import { useCollapsedGroups, useGroupState } from "./groupState";
import { coverOf, itemRowMapper, keyOf, pickableItems, pickableMember, placeAmongAll, rowsByList, rowWithSubitems, type RowModel } from "./items";
import { useDraftItemIds } from "./drafts";
import { ConfirmDialog } from "../design/core/Dialog";
import { statusById } from "../design/core/statuses";
import { count } from "../design/core/text";
import { HiddenListsMenu } from "../design/board/HiddenListsMenu";
import { ProjectPicker } from "../design/core/ProjectPicker";
import { useFileDropTargets } from "../design/overlay/Attachments";
import { attachFiles, useAutoCover } from "./uploads";
import { CalendarSubscribe } from "./CalendarSubscribe";
import { ItemOverlayScreen } from "./ItemOverlayScreen";
import { CardQuickEdit, type QuickEditField } from "../design/board/CardQuickEdit";
import { formatDate } from "../design/core/dates";
import { useListToRename } from "./newList";
import { useProjectPicker } from "./useProjectPicker";
import { LoadFailed } from "./LoadFailed";
import { forgetProject, homeProject, isLanding, rememberSlug, useProjectNavigate, useRouteProject } from "./projectNav";
import { peopleOf, useCurrentUser, useProjectReadOnly } from "./session";
import { usePersistedFlag } from "./usePersistedFlag";
import { useToday } from "./today";
import { NEW_LABEL, PICK_DATE, useProjectActions, type ProjectActions } from "./useProjectActions";
import { useResolvedView } from "./useResolvedView";
import { addTrigger, requestQuickAdd, useQuickAddRequest } from "./quickAddRequest";
import { FirstProjectTour } from "./tour/FirstProjectTour";
import "./screens.css";

const projectRoute = getRouteApi("/app/$projectSlug");
const oldProjectRoute = getRouteApi("/app/p/$projectId");

/** A failed load of the project or of what its link names: a lost session goes to the login page, anything else says why. */
function ProjectLoadFailed({ error, onRetry, project }: { error: unknown; onRetry: () => void; project: { id?: string; slug?: string } }) {
  const navigate = useNavigate();
  const { user } = useCurrentUser();
  const status = error instanceof ApiError ? error.status : null;
  const login = useCallback(() => void navigate({ to: "/login", search: { next: currentPath() } }), [navigate]);
  // Not there (deleted forever, or never was). Where the app sent the tab by itself (a log-in's `next`, home's first
  // Project), it goes on to home without a word, as with a guest's untouched starter dropped as they logged in.
  const missing = status === 404;
  const [landing] = useState(() => isLanding(currentPath().split("?")[0]!));
  const { id, slug } = project;
  useEffect(() => {
    if (status === 401) login();
  }, [status, login]);
  useEffect(() => {
    if (!missing) return;
    forgetProject({ id, slug });
    if (landing) void navigate({ to: "/", replace: true });
  }, [missing, landing, id, slug, navigate]);
  if (status === 401) return null;
  if (missing) return landing ? <ViewSkeleton view="list" lists={3} /> : <ProjectNotFound />;
  // Not theirs to read: a Shared Project opens to anyone with an account, never to a guest.
  if (status === 403) {
    const guest = !user || user.isAnonymous;
    return (
      <div className="td-screen-canvas">
        {guest ? (
          <EmptyState icon="lock" title="Please log in to open this Project" hint="Log in with your Todoi account and we'll bring you right back here." action={{ label: "Log in", icon: "log-in", onClick: login }} footer="Still can't open it? The person who shared the link can invite you." />
        ) : (
          <EmptyState icon="lock" title="You can't open this Project" hint="Only its members can open it. Ask whoever sent the link to invite you." />
        )}
      </div>
    );
  }
  return <LoadFailed what="this Project" error={error} onRetry={onRetry} />;
}

/** A link that names no Project: what home opens instead, one click away. */
function ProjectNotFound() {
  const navigate = useNavigate();
  const groups = useGroups();
  const home = homeProject(groups.data);
  return (
    <div className="td-screen-canvas">
      <EmptyState icon="search-x" title="This Project doesn't exist" hint="It was deleted forever, or the link is incomplete." action={groups.data ? { label: home ? `Go to ${home.name}` : "Go to Inbox", icon: "arrow-right", onClick: () => void navigate({ to: "/" }) } : undefined} />
    </div>
  );
}

/** The project a link names by its slug (/epd5vjxy38). */
export function ProjectScreen() {
  const { projectId, slug, lookup } = useRouteProject();
  if (projectId) return <ProjectView projectId={projectId} />;
  if (lookup.isError) return <ProjectLoadFailed error={lookup.error} onRetry={() => void lookup.refetch()} project={{ slug }} />;
  return <ViewSkeleton view="list" lists={3} />;
}

/** /p/:id, the link from before slugs: once the project is known, the address becomes its own link. */
export function OldProjectLink() {
  const { projectId } = oldProjectRoute.useParams();
  const search = oldProjectRoute.useSearch();
  const project = useProject(projectId);
  const go = useProjectNavigate();
  // A copy kept on this device from before slugs has none; the refetch under way brings it.
  const found = project.data?.slug ? project.data : undefined;
  useEffect(() => {
    if (!found) return;
    rememberSlug(found);
    void go(found.id, search, { replace: true });
  }, [found, go, search]);
  if (project.isError) return <ProjectLoadFailed error={project.error} onRetry={() => void project.refetch()} project={{ id: projectId }} />;
  return <ViewSkeleton view="list" lists={3} />;
}

function ProjectView({ projectId }: { projectId: string }) {
  const search = projectRoute.useSearch();
  const goTo = useProjectNavigate();
  const project = useProject(projectId);
  const items = useProjectItems(projectId);
  const labels = useLabels(projectId);
  const { state, view } = useResolvedView(projectId, search, project.data?.defaultView);
  // Selection is per project: a different project reads as an empty selection.
  const [sel, setSel] = useState<{ pid: string; ids: string[] }>({ pid: projectId, ids: [] });
  const selectedIds = sel.pid === projectId ? sel.ids : [];
  const setSelectedIds = useCallback((next: string[] | ((prev: string[]) => string[])) => setSel((cur) => ({ pid: projectId, ids: typeof next === "function" ? next(cur.pid === projectId ? cur.ids : []) : next })), [projectId]);
  // Keep card callbacks stable when only item data changes.
  const go = useCallback((next: Partial<typeof state>, opts?: { replace?: boolean }) => void goTo(projectId, nextViewSearch(state, next), opts), [goTo, projectId, state]);
  // The link names the open item by its key (?item=MP-102), or by its id while it has none.
  const keyPrefix = project.data?.keyPrefix;
  const qc = useQueryClient();
  // Opened with C: that item's comment field takes focus (this visit only; never in the link).
  const [commentFor, setCommentFor] = useState<string | null>(null);
  const openItem = useCallback(
    (id: string, edit?: boolean | "comment") => {
      // Read when called, so the callback stays the same while item data changes.
      const it = qc.getQueryData<Item[]>(keys.items({ projectId }))?.find((x) => x.id === id);
      setCommentFor(edit === "comment" ? id : null);
      go({ item: it ? itemRef(it, qc.getQueryData<ProjectDetail>(keys.project(projectId))?.keyPrefix) : id, edit: edit === true });
    },
    [go, projectId, qc],
  );
  const here = state.item && items.data ? findItemByRef(items.data, state.item, keyPrefix) : undefined;
  // A key none of the items here has now may be an old key (the Item moved and has another number), an old prefix,
  // or one of an archived or moved Item: the server knows which Item it names (services/itemKeys.ts), maybe one of
  // this project's under its new key, which then opens here. One elsewhere, or none, is MissingItem's to explain.
  const askServer = !here && !!state.item && !!items.data && keyPrefix !== undefined && itemKeyNumber(state.item) != null;
  const named = useQuery({ ...itemByKeyQuery(projectId, state.item ?? ""), enabled: askServer });
  const opened = here ?? (askServer && named.data ? items.data?.find((it) => it.id === named.data.id) : undefined);
  // A link that names the item another way (its id, an old prefix, lower case) is rewritten to its key.
  const openedRef = opened && keyPrefix !== undefined ? itemRef(opened, keyPrefix) : undefined;
  useEffect(() => {
    if (openedRef && openedRef !== state.item) go({ item: openedRef }, { replace: true });
  }, [openedRef, state.item, go]);
  // An Item whose adding is undone (a calendar day's, opened to be named) never existed: an overlay still open on it closes
  // rather than say it doesn't exist. Through a ref, since the Undo comes later than the render that set it up.
  const closeRef = useRef<(id: string) => void>(() => {});
  useLayoutEffect(() => {
    closeRef.current = (id) => {
      const it = items.data?.find((x) => x.id === id);
      if (state.item && (state.item === id || (it && state.item === itemRef(it, keyPrefix)))) go({ item: undefined, edit: undefined });
    };
  });
  const closeItem = useCallback((id: string) => closeRef.current(id), []);

  const failed = project.isError ? project : items.isError ? items : labels.isError ? labels : null;
  if (failed) return <ProjectLoadFailed error={failed.error} onRetry={() => void failed.refetch()} project={{ id: projectId }} />;
  if (!project.data || !items.data || !labels.data) return <ViewSkeleton view={view === "board" ? "board" : "list"} lists={project.data?.lists.length ?? 3} />;
  // A change to filters or sort leaves the saved view (the URL turns ad-hoc); opening an item keeps it.
  const props: ViewProps = {
    projectId,
    project: project.data,
    items: items.data,
    labels: labels.data,
    filters: state.filters,
    sort: state.sort,
    group: state.group,
    selectedIds,
    setSelectedIds,
    clearFilters: () => go({ filters: [] }),
    openItem,
    closeItem,
    period: state.period,
    setPeriod: (period) => go({ period }, { replace: true }),
  };
  const overlay = state.item ? <ItemOverlayScreen key={opened?.id ?? state.item} projectId={projectId} project={project.data} items={items.data} labels={labels.data} itemId={opened?.id ?? state.item} editTitle={state.edit} focusComment={!!opened && commentFor === opened.id} onClose={() => go({ item: undefined, edit: undefined })} onOpen={openItem} /> : null;
  const body = view === "board" ? <ProjectBoard {...props} /> : view === "calendar" ? <ProjectCalendar {...props} /> : <ProjectList {...props} />;
  return (
    <>
      {body}
      {overlay}
    </>
  );
}

/** What filters read: the project's labels and people, today's date (Overdue, age windows) and the blocked Items. */
function useFilterContext(project: ProjectDetail, labels: Label[], items: Item[]) {
  const today = useToday();
  const members = project.members;
  const blocked = useBlockedItems(items, project.keyPrefix);
  return useMemo(() => ({ labels, people: peopleOf({ members }), today, blocked }), [labels, members, today, blocked]);
}

interface ViewProps {
  projectId: string;
  project: ProjectDetail;
  items: Item[];
  labels: Label[];
  filters: DecodedViewState["filters"];
  sort: DecodedViewState["sort"];
  /** Group by (List view only) */
  group: GroupKey | null;
  selectedIds: string[];
  setSelectedIds: (next: string[] | ((prev: string[]) => string[])) => void;
  clearFilters: () => void;
  openItem: (id: string, edit?: boolean | "comment") => void;
  /** Close the overlay if it shows this Item */
  closeItem: (id: string) => void;
  /** Calendar: the URL's period (`cal`), and setting it */
  period?: CalendarPeriod;
  setPeriod: (period: CalendarPeriod) => void;
}

interface VisibleList {
  id: string;
  name: string;
  icon: IconName | null;
  color: IconColor | null;
  statusRole: ItemStatus | null;
  statusRolePinned: boolean;
  total: number;
  count: number;
  countLabel: number | string;
  /** The quiet line in a List the filters emptied: "3 items hidden by the filter" */
  filteredNote?: string;
  /** Top-level closed Items the filters let through that "Show closed Items" off keeps out ("3 closed items hidden") */
  closedHidden: number;
}

/** Everything a view needs beyond rendering: visible lists (filtered, sorted), actions, selection, drag. */
function useProjectView({ projectId, project, items, labels, filters, sort, selectedIds: selection, setSelectedIds, openItem }: ViewProps, root: React.RefObject<HTMLDivElement | null>, dndOpts: { listSelector: string; itemSelector: string; cardsSelector: string; rows?: boolean; subitems?: boolean; groups?: GroupDndOptions }) {
  const ctx = useFilterContext(project, labels, items);
  const showCompleted = usePrefs((s) => s.showCompleted);
  const { itemsById, totals, showable, closedHidden } = useMemo(() => {
    const byId = new Map<string, Item>();
    const counts = new Map<string, number>();
    /** Top-level Items "Show completed" lets through: what is left of them unshown, the filters hid */
    const open = new Map<string, number>();
    /** Closed top-level Items the filters would show, kept out by "Show closed Items" off */
    const closed = new Map<string, number>();
    for (const it of items) {
      byId.set(it.id, it);
      if (it.parentItemId) continue;
      counts.set(it.listId, (counts.get(it.listId) ?? 0) + 1);
      if (showCompleted || !it.done) open.set(it.listId, (open.get(it.listId) ?? 0) + 1);
      else if (!hiddenReason(it, filters, ctx, true)) closed.set(it.listId, (closed.get(it.listId) ?? 0) + 1);
    }
    return { itemsById: byId, totals: counts, showable: open, closedHidden: closed };
  }, [items, showCompleted, filters, ctx]);
  const actions = useProjectActions(projectId, project, items, labels, itemsById);
  const readOnly = useProjectReadOnly(project);
  const visibleItems = useMemo(() => filterViewItems(items, filters, ctx, showCompleted), [items, filters, ctx, showCompleted]);
  const selectable = useMemo(() => {
    const lists = new Set(actions.lists.map((list) => list.id));
    return new Set(visibleItems.filter((it) => lists.has(it.listId)).map((it) => it.id));
  }, [actions.lists, visibleItems]);
  // Use only visible Items immediately, and forget filtered-out selections when the view changes.
  useEffect(() => {
    if (selection.some((id) => !selectable.has(id))) {
      setSelectedIds((prev) => prev.filter((id) => selectable.has(id)));
    }
  }, [selectable, selection, setSelectedIds]);
  const { selected, selectedIds, selectedSet } = useMemo(() => {
    const live = selection.map((id) => itemsById.get(id)).filter((it): it is Item => !!it && selectable.has(it.id));
    const ids = live.map((it) => it.id);
    return { selected: live, selectedIds: ids, selectedSet: new Set(ids) };
  }, [selection, itemsById, selectable]);
  // Appearance › Show Item IDs, Show labels and (List view) Show Subitems (the Board's cards read them themselves: ProjectBoardItem)
  const showIds = useAppearanceStore((s) => s.showItemIds);
  const showLabels = useAppearanceStore((s) => s.showLabels);
  const showSubitems = useAppearanceStore((s) => s.showSubitems);
  // List view: subitem rows drag too — between an item's subitems, onto another item's row, or between items, where
  // they become items
  const { subitems: dragSubitems, ...dndSelectors } = dndOpts;
  // The drop counts the rows on the page; the ones this view hides keep their places among them
  const placed = (id: string, t: DropTarget): DropTarget => ({ ...t, position: placeAmongAll(items, t.listId, rowsOf(t.listId), id, t.position) });
  const dnd = useItemDnd(root, { ...dndSelectors, sorted: !!sort.items, onDrop: (id, t) => actions.move(id, placed(id, t)), onDropSubitem: dragSubitems ? (id, t) => actions.moveSubitem(id, t.parentId, t.index ?? undefined) : undefined, onPromoteSubitem: dragSubitems ? (id, t) => actions.promoteSubitem(id, placed(id, t)) : undefined });
  useTouchItemDrag(root, dnd, dndOpts.itemSelector, !!dragSubitems);
  // Files dropped on a card or row attach to that item; the first image becomes its cover when it has none.
  const autoCover = useAutoCover({ projectId });
  const fileDrop = useFileDropTargets((files, id) => void attachFiles(id, projectId, files, itemsById.get(id)?.title).then((made) => autoCover(id, made)), { selector: dndOpts.itemSelector });
  const rootProps = { ...dnd.rootProps, ...mergeDrag(dnd.rootProps, fileDrop) };
  // A new Status role on a list with items waits for the review: existing items, or future moves only.
  const [roleReview, setRoleReview] = useState<{ list: VisibleList; role: ItemStatus; rename?: string } | null>(null);
  // ⋯ › Delete list on a list with items asks where they go; an empty one goes at once, with Undo.
  const [deleting, setDeleting] = useState<{ list: VisibleList; busy: boolean } | null>(null);
  const [hiding, setHiding] = useState<VisibleList | null>(null);
  const picker = useProjectPicker(projectId);
  const anchor = useRef<string | null>(null);
  // Read by the click handler, which stays the same while the selection changes.
  const selectedRef = useRef(selectedSet);
  useLayoutEffect(() => {
    selectedRef.current = selectedSet;
  });
  // A new project's or a first list's quick-add request: it opens once the lists are on screen, as A does — in the list
  // or group of the item keyboard focus was last on (KeyNav's roving item: the first one until another is focused)
  const { itemSelector } = dndOpts;
  const openFirstAdd = useCallback(() => requestAnimationFrame(() => root.current && addTrigger(root.current, root.current.querySelector(`${itemSelector}[tabindex="0"]`))?.click()), [root, itemSelector]);
  useQuickAddRequest(projectId, project.id === projectId && actions.lists.length > 0, openFirstAdd);

  const order = useMemo(() => itemComparator(sort.items, ctx), [sort.items, ctx]);
  const drafts = useDraftItemIds();
  const rowOptions = useMemo(() => ({ prefix: project.keyPrefix, labels, people: actions.people, order, today: ctx.today, drafts }), [project.keyPrefix, labels, actions.people, order, ctx.today, drafts]);
  const toRow = useMemo(() => itemRowMapper(rowOptions), [rowOptions]);
  const groupedRows = useMemo(() => rowsByList(visibleItems, rowOptions, toRow), [visibleItems, rowOptions, toRow]);
  const lists: VisibleList[] = sortLists(
    actions.lists.map((l) => {
      const total = totals.get(l.id) ?? 0;
      const shown = groupedRows.get(l.id)?.length ?? 0;
      // A List the filters emptied says so, rather than looking like an empty List
      const filtered = filters.length && !shown ? (showable.get(l.id) ?? 0) : 0;
      const filteredNote = filtered ? `${count(filtered, "item")} hidden by the ${filters.length === 1 ? "filter" : "filters"}` : undefined;
      return { filteredNote, closedHidden: closedHidden.get(l.id) ?? 0, id: l.id, name: l.name, icon: (l.icon as IconName | null) ?? null, color: l.color ?? null, statusRole: l.statusRole, statusRolePinned: l.statusRolePinned, total, count: shown, countLabel: filters.length ? `${shown} of ${total}` : shown };
    }),
    sort.lists,
  );
  const rowsOf = (listId: string) => groupedRows.get(listId) ?? [];
  const hiddenCount = lists.reduce((n, l) => n + ((showable.get(l.id) ?? 0) - l.count), 0);
  const allFiltered = filters.length > 0 && hiddenCount > 0 && lists.every((l) => !l.count);
  /** Why this view leaves out an item (a new one, say), or null when it shows it: a hidden list, then filterViewItems' rules */
  const whyHidden = (it: Item) => {
    const hiddenList = actions.hiddenLists.find((l) => l.id === it.listId);
    return hiddenList ? `in ${hiddenList.name}, a hidden List` : hiddenReason(it, filters, ctx, showCompleted);
  };
  /** A list's or column's quick add: one toast with Undo only when the view won't show the new item */
  const addInList = (listId: string, title: string, parsed: QuickAddResult, position: "top" | "bottom") => actions.addItem(listId, title, parsed, position, { notice: (it) => addedHiddenNotice(whyHidden(it)) });

  // Selection: S / shift+arrows / Ctrl+A from KeyNav, Ctrl+click toggles, shift+click ranges within a list.
  const onItemSelect = useCallback((ids: string[], mode: SelectMode) => {
    if (mode === "toggle") setSelectedIds((prev) => (ids.every((id) => prev.includes(id)) ? prev.filter((id) => !ids.includes(id)) : [...new Set([...prev, ...ids])]));
    else if (mode === "extend") setSelectedIds((prev) => [...new Set([...prev, ...ids])]);
    else setSelectedIds(ids);
    anchor.current = ids[ids.length - 1] ?? null;
  }, [setSelectedIds]);
  // Modified clicks on Subitems select their parent, the Item the toolbar acts on.
  const onItemClick = useCallback((id: string, rows: RowModel[], e: SyntheticEvent, subitemId?: string) => {
    const me = e as unknown as { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean };
    if (me.ctrlKey || me.metaKey) {
      e.preventDefault();
      onItemSelect([id], "toggle");
    } else if (me.shiftKey) {
      e.preventDefault();
      // The range runs from the Item picked last, while it is still selected. With none (nothing selected yet, or the
      // selection was cleared), this click starts the selection and the next shift+click ranges from it.
      const from = anchor.current && selectedRef.current.has(anchor.current) ? anchor.current : null;
      // Virtualized Lists and columns only mount a fraction of the displayed order.
      const a = from ? rows.findIndex((r) => r.id === from) : -1, b = rows.findIndex((r) => r.id === id);
      if (selectedRef.current.has(id)) {
        // A shift+click on a selected Item takes it out, wherever it sits in the run. When the range started at
        // it, the range now starts at the nearest Item still selected, so the next shift+click goes on from there.
        setSelectedIds((prev) => prev.filter((x) => x !== id));
        if (from === id) {
          const left = rows.flatMap((r, i) => (r.id !== id && selectedRef.current.has(r.id) ? [{ id: r.id, away: Math.abs(i - b) }] : []));
          anchor.current = left.reduce<{ id: string; away: number } | null>((near, r) => (near && near.away <= r.away ? near : r), null)?.id ?? null;
        }
      } else if (a >= 0 && b >= 0) {
        const range = rows.slice(Math.min(a, b), Math.max(a, b) + 1).map((r) => r.id);
        setSelectedIds((prev) => [...new Set([...prev, ...range])]);
      } else onItemSelect([id], from ? "toggle" : "extend");
    } else openItem(subitemId ?? id);
  }, [onItemSelect, setSelectedIds, openItem]);
  // Single-key actions apply to the whole selection when the focused item is part of it. A List view subitem row is
  // keyed "parentId/subitemId" (KeyNav, drag): its keys act on the subitem itself.
  const onItemKey = (rowId: string, action: ItemAction) => {
    const id = rowId.includes("/") ? rowId.slice(rowId.indexOf("/") + 1) : rowId;
    if (action === "edit" || action === "comment") {
      openItem(id, action === "edit" ? true : "comment");
      return;
    }
    if (selectedIds.length > 1 && selectedSet.has(id)) {
      if (action === "done" || action === "delete") {
        if (actions.bulk(action, undefined, selectedIds)) setSelectedIds([]);
        return;
      }
      if (action.startsWith("priority-")) {
        const n = Number(action.slice(9));
        actions.bulk("priority", n === 0 ? null : (["URGENT", "HIGH", "MEDIUM", "LOW"] as const)[n - 1]!, selectedIds);
        return;
      }
    }
    // An archived or deleted card leaves the view: its neighbour takes focus (the next row, else the one before, else
    // the List's add row), as after the ⋯ menu's Archive, so J / K go on from there
    if (action === "archive" || action === "delete") keepFocus(rowId);
    actions.onItemKey(id, action);
  };
  useEffect(() => {
    if (!selectedIds.length) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) setSelectedIds([]);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [selectedIds.length, setSelectedIds]);

  // Keyboard users keep their place when a card leaves its column: its neighbour (next, else previous, else the column's
  // "Add Item") takes focus once the board has re-rendered; `follow` keeps focus on the card in its new list.
  const keepFocus = (id: string, follow = false) => {
    const sel = `${dndOpts.itemSelector}[data-drag-id="${CSS.escape(id)}"]`;
    const card = root.current?.querySelector<HTMLElement>(sel);
    const column = card?.closest(dndOpts.listSelector);
    const cards = column ? [...column.querySelectorAll<HTMLElement>(dndOpts.itemSelector)] : [];
    const at = card ? cards.indexOf(card) : -1;
    const neighbour = cards[at + 1] ?? cards[at - 1] ?? column?.querySelector<HTMLElement>("[data-add-item]") ?? null;
    setTimeout(() => (follow ? root.current?.querySelector<HTMLElement>(sel) : neighbour?.isConnected ? neighbour : null)?.focus(), 120);
  };
  // Move / Copy to another project: the "__move" / "__copy" Move to options of the selection (BulkBar) or one card
  // (its ⋯ › Move to) drill into the ProjectPicker inside that menu. Through a ref so the options stay stable per card.
  const transferPanelRef = useRef<(copy: boolean, ids: string[], close: () => void, back: () => void) => React.ReactNode>(() => null);
  useLayoutEffect(() => {
    transferPanelRef.current = (copy, ids, close, back) => (
      <ProjectPicker
        projects={picker.projects}
        loadLists={picker.loadLists}
        action={copy ? "copy" : "move"}
        count={ids.length}
        onBack={back}
        onPick={(proj, list) => {
          close();
          if (!copy && ids.length === 1) keepFocus(ids[0]!);
          void actions.transfer(ids, proj, list, copy);
          if (!copy) setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
        }}
      />
    );
  });
  // A card's ⋯ › Make subitem of… drills into the parent picker inside that menu, through a ref as above.
  const subitemPanelRef = useRef<(id: string, close: () => void, back: () => void) => React.ReactNode>(() => null);
  useLayoutEffect(() => {
    subitemPanelRef.current = (id, close, back) => {
      const it = itemsById.get(id);
      if (!it) return null;
      return (
        <MakeSubitemDrill
          items={pickableItems(items, project).filter((p) => p.id !== id)}
          onBack={back}
          onPick={(parent) => {
            close();
            keepFocus(id);
            actions.makeSubitemOf(it, parent);
          }}
        />
      );
    };
  });
  const subitemPanel = useCallback((id: string, close: () => void, back: () => void) => subitemPanelRef.current(id, close, back), []);
  const transferOptions = useCallback(
    (options: BulkOption[], ids: string[]): BulkOption[] =>
      options.map((o) => (o.value === "__move" || o.value === "__copy" ? { ...o, panel: (close, back) => transferPanelRef.current(o.value === "__copy", ids, close, back) } : o)),
    [transferPanelRef],
  );
  // The bulk Label menu's "New label…": the Item picker's form, in the menu; the new label goes on the whole selection
  const labelOptions = (options: BulkOption[], ids: string[]): BulkOption[] =>
    options.map((o) =>
      o.value === NEW_LABEL
        ? {
            ...o,
            panel: (close, back) => (
              <LabelForm
                initial={{}}
                labels={labels}
                onCancel={back}
                onSave={(draft) => {
                  void Promise.resolve(actions.labelHandlers.onCreateLabel(draft)).then(
                    (made) => {
                      close();
                      if (made && actions.labelMany(ids, made)) setSelectedIds([]);
                    },
                    () => undefined,
                  );
                }}
              />
            ),
          }
        : o,
    );
  // The bulk Due date menu's "Pick a date…": the month grid in the menu; a day goes on the whole selection
  const dueOptions = (options: BulkOption[], ids: string[]): BulkOption[] =>
    options.map((o) =>
      o.value === PICK_DATE
        ? {
            ...o,
            panel: (close, back) => (
              <MenuGroup>
                <MenuDrillHead title="Due date" onBack={back} />
                <DateCalendar
                  today={ctx.today}
                  onChange={(iso) => {
                    close();
                    actions.bulk("due", iso, ids);
                  }}
                />
              </MenuGroup>
            ),
          }
        : o,
    );
  const bulkBar = (
    <>
      {selectedIds.length ? (
        <BulkBar
          count={selectedIds.length}
          actions={actions.bulkActions(selected).map((a) => (a.id === "move" && a.options ? { ...a, options: transferOptions(a.options, selectedIds) } : a.id === "label" && a.options ? { ...a, options: labelOptions(a.options, selectedIds) } : a.id === "due" && a.options ? { ...a, options: dueOptions(a.options, selectedIds) } : a))}
          onAction={(id, value) => {
            if (actions.bulk(id, value, selectedIds)) setSelectedIds([]);
          }}
          onClear={() => setSelectedIds([])}
        />
      ) : null}
    </>
  );
  const requestRole = (list: VisibleList, role: ItemStatus | null) => {
    if (role === list.statusRole) return;
    // Removing a role, or a role on an empty list, rewrites nothing: no review needed.
    if (role && list.total) setRoleReview({ list, role });
    else actions.setListRole(list.id, role);
  };
  // A new name that reads as a Status links the list to it (listRoleForName); with items in the list, the same review.
  const requestRename = (list: VisibleList, name: string) => {
    const role = listRoleForName(list, name);
    if (role && role !== list.statusRole && list.total) setRoleReview({ list: { ...list, name }, role, rename: name });
    else actions.renameList(list.id, name);
  };
  const requestDelete = (list: VisibleList) => {
    if (list.total) setDeleting({ list, busy: false });
    else void actions.deleteList(list.id).catch(() => undefined);
  };
  // Hiding a List hides it for everyone: in a Project shared with others, say how many first.
  const memberCount = project.members.length;
  const requestHide = (list: VisibleList) => {
    if (memberCount > 1) setHiding(list);
    else actions.hideList(list.id);
  };
  const hideDialog = (
    <ConfirmDialog
      open={!!hiding}
      title={hiding ? `Hide “${hiding.name}” for all ${memberCount} people in this Project?` : ""}
      body="It and its Items disappear from everyone's Board and List view until someone shows it again."
      confirmLabel="Hide List"
      onConfirm={() => {
        if (hiding) actions.hideList(hiding.id);
        setHiding(null);
      }}
      onClose={() => setHiding(null)}
    />
  );
  const deleteDialog = deleting ? (
    <DeleteListDialog
      name={deleting.list.name}
      items={deleting.list.total}
      archived={project.lists.find((l) => l.id === deleting.list.id)?.archived ?? 0}
      lists={project.lists.filter((l) => l.id !== deleting.list.id).map((l) => ({ id: l.id, name: l.hidden ? `${l.name} (hidden)` : l.name, icon: (l.icon as IconName | null) ?? null }))}
      busy={deleting.busy}
      onConfirm={(choice) => {
        setDeleting({ ...deleting, busy: true });
        void actions.deleteList(deleting.list.id, "itemsTo" in choice ? { itemsTo: choice.itemsTo } : { withItems: true }).catch(() => undefined).finally(() => setDeleting(null));
      }}
      onClose={() => setDeleting(null)}
    />
  ) : null;
  const review = roleReview;
  const reviewItems = review?.list.total === 1 ? ["this Item", "it"] : ["these Items", "them"];
  const settleReview = (applyToExisting: boolean) => {
    setRoleReview(null);
    if (!review) return;
    if (review.rename !== undefined) actions.renameList(review.list.id, review.rename, applyToExisting);
    else actions.setListRole(review.list.id, review.role, applyToExisting);
  };
  const roleDialog = (
    <ConfirmDialog
      open={!!review}
      title={review ? `Apply ${statusById(review.role)?.name ?? review.role} to the ${count(review.list.total, "item")} already in “${review.list.name}”?` : ""}
      body={`${review?.rename !== undefined ? "A List named like a Status takes it as its Status role, which never rewrites Items on its own." : "Changing a List's Status role never rewrites Items on its own."} Apply it to ${reviewItems[0]} in one action, or leave ${reviewItems[1]} as they are and use the role for future moves only.`}
      confirmLabel="Apply to existing Items"
      cancelLabel="Future moves only"
      onConfirm={() => settleReview(true)}
      // Esc, the backdrop and "Future moves only" all keep the role (and the new name) and leave every item as it is.
      onClose={() => settleReview(false)}
    />
  );
  // After "Add List": the way back to hidden Lists, and in a first, empty Project the way into the tour
  const after = (
    <>
      {!readOnly && <HiddenListsMenu lists={actions.hiddenLists.map((l) => ({ id: l.id, name: l.name, count: totals.get(l.id) ?? 0 }))} onShow={actions.showLists} />}
      <FirstProjectTour projectId={projectId} empty={!items.length} />
    </>
  );
  const isSelected = (id: string) => selectedSet.has(id);
  // A board card's ⋯ menu, on the existing item actions: Rename opens the item with its title in edit (the E key),
  // Move to reuses the BulkBar's list move and project transfer, Duplicate / Archive / Make subitem of the overlay's.
  const cardMenuRef = useRef<(id: string, action: CardMenuAction, value?: string) => void>(() => {});
  useLayoutEffect(() => {
    cardMenuRef.current = (id, action, value) => {
      const it = itemsById.get(id);
      if (!it) return;
      if (action === "Rename") openItem(it.id, true);
      else if (action === "Move to" && value && value !== it.listId) {
        keepFocus(it.id, true);
        actions.bulk("move", value, [it.id]);
      }
      else if (action === "Duplicate") void actions.copyItems([it.id], { projectId, listId: it.listId, name: null });
      else if (action === "Cancel Item") actions.cancelItem(it.id);
      else if (action === "Reopen") actions.setDone(it.id, false);
      else if (action === "Archive") {
        keepFocus(it.id);
        actions.archive(it);
      } else if (action === "Delete") {
        keepFocus(it.id);
        void actions.remove(it.id);
      }
    };
  });
  /** The M key's pick: the focused item goes to the end of that list (the whole selection when it is part of one); focus follows */
  const moveToList = (id: string, listId: string) => {
    keepFocus(id, true);
    if (selectedIds.length > 1 && selectedSet.has(id)) {
      if (actions.bulk("move", listId, selectedIds)) setSelectedIds([]);
    } else actions.quickEdit.moveToList(id, listId);
  };
  const parentsWithSubitems = useMemo(() => new Set(items.flatMap((it) => (it.parentItemId ? [it.parentItemId] : []))), [items]);
  const onCardMenu = useCallback((id: string, action: CardMenuAction, value?: string) => cardMenuRef.current(id, action, value), []);
  // From the memoized lists (ids, names, icons), not the view's per-render lists with counts: a stable array per list
  // lets unchanged cards skip a board update (item-performance.spec › acknowledging a new item)
  const { moveOptions, lists: projectLists } = actions;
  const moveOptionsByList = useMemo(() => new Map(projectLists.map((l) => [l.id, moveOptions(l.id)])), [projectLists, moveOptions]);
  return { readOnly, showIds, showLabels, showSubitems, dragSubitems, actions, ctx, order, dnd: { ...dnd, rootProps }, lists, rowsOf, rowsByListId: groupedRows, itemsById, toRow, allFiltered, hiddenCount, whyHidden, addInList, onItemSelect, onItemClick, onItemKey, onCardMenu, moveToList, moveOptionsByList, transferOptions, subitemPanel, parentsWithSubitems, bulkBar: <>{bulkBar}{roleDialog}{deleteDialog}{hideDialog}</>, isSelected, requestRole, requestRename, requestDelete, requestHide, after };
}

const template = (id: string) => PROJECT_TEMPLATES.find((t) => t.id === id)?.lists ?? [];

function NoLists({ projectId, actions, readOnly }: { projectId: string; actions: ProjectActions; readOnly: boolean }) {
  const hidden = actions.hiddenLists;
  if (readOnly) return <div className="td-screen-canvas"><EmptyState icon="list" title={hidden.length ? "No visible Lists" : "No Lists yet"} /></div>;
  if (hidden.length)
    return (
      <div className="td-screen-canvas">
        <EmptyState icon="eye-off" title={hidden.length === 1 ? `“${hidden[0]!.name}” is hidden` : `All ${hidden.length} lists are hidden`} hint="Hidden Lists keep their Items and are hidden for everyone in this Project. Show them again, or add a new List." action={{ label: hidden.length === 1 ? "Show the List" : "Show all Lists", icon: "eye", onClick: () => actions.showLists(hidden.map((l) => l.id)) }} secondary={{ label: "Add a List", onClick: () => actions.addList() }} />
      </div>
    );
  // Either way the cursor lands in the first list's add row, ready for the first item (as after a new project).
  const start = (lists: ReadonlyArray<readonly [string, ItemStatus?]>) => {
    for (const [name, role] of lists) actions.addList(name, role);
    requestQuickAdd(projectId);
  };
  return (
    <div className="td-screen-canvas">
      <EmptyState icon="list" title="No Lists yet" action={{ label: "Add a List", icon: "plus", shortcut: "shift N", onClick: () => start(template("blank")) }} secondary={{ label: "Add To-do, Doing, Done", onClick: () => start(template("simple")) }} />
    </div>
  );
}

function NoMatches({ hidden, onReset }: { hidden: number; onReset: () => void }) {
  return (
    <div className="td-screen-canvas">
      <EmptyState icon="filter" title="No Items match these filters" hint={`${hidden} item${hidden === 1 ? " is" : "s are"} hidden by the current filters.`} action={{ label: "Reset filters", icon: "x", shortcut: "X", onClick: onReset }} />
    </div>
  );
}

/** Item drag handlers and file-drop handlers on one root: files go to the file layer, in-app drags to the item layer. */
function mergeDrag(items: ItemDnd["rootProps"], files: ReturnType<typeof useFileDropTargets>): Partial<ItemDnd["rootProps"]> {
  const isFiles = (e: React.DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
  return {
    onDragEnter: (e: React.DragEvent) => (isFiles(e) ? files.onDragEnter?.(e) : items.onDragEnter(e)),
    onDragOver: (e: React.DragEvent) => (isFiles(e) ? files.onDragOver?.(e) : items.onDragOver(e)),
    onDragLeave: (e: React.DragEvent) => (isFiles(e) ? files.onDragLeave?.(e) : items.onDragLeave(e)),
    onDrop: (e: React.DragEvent) => (isFiles(e) ? files.onDrop?.(e) : items.onDrop(e)),
  } as Partial<ItemDnd["rootProps"]>;
}

/** A header's requests that may open the role review first (useProjectView) */
interface ListRequests {
  requestRole: (list: VisibleList, role: ItemStatus | null) => void;
  requestRename: (list: VisibleList, name: string) => void;
  requestDelete: (list: VisibleList) => void;
  requestHide: (list: VisibleList) => void;
}

/** ⋯ › Move left / right (up / down in List view): swap with the visible neighbour. None at all while
 * the lists are sorted by a view setting or the project is read-only (`reorder` null), none past either end. */
function listMoves(ids: string[], index: number, reorder: ((ids: string[], moved: string) => void) | null) {
  if (!reorder) return {};
  const swap = (j: number) => () => {
    const next = [...ids];
    [next[index], next[j]] = [next[j]!, next[index]!];
    reorder(next, ids[index]!);
  };
  return { onMoveEarlier: index > 0 ? swap(index - 1) : undefined, onMoveLater: index < ids.length - 1 ? swap(index + 1) : undefined };
}

/** Reordering the Lists, in both views: by dragging the space around a List's name (`axis`), or with ⋯ › Move …. Returns the header props of the List at an index. */
function useListMoves(root: React.RefObject<HTMLDivElement | null>, axis: "x" | "y", { lists, allFiltered, actions }: ProjectViewModel, props: ViewProps, readOnly: boolean) {
  const order = lists.map((list) => list.id);
  const canReorder = !readOnly && !props.sort.lists;
  // Bound anew when the view comes back from "No matches", as its root is a new one then
  const enabled = canReorder && order.length > 1 && !allFiltered;
  const onReorder = (ids: string[], moved: string) => actions.reorderLists(ids, moved, axis, (id) => remember(id));
  const { remember } = useListReorder(root, { axis, enabled, order, onReorder });
  const reorder = canReorder ? (ids: string[], moved: string) => { remember(moved); onReorder(ids, moved); } : null;
  return (index: number) => ({ reorderable: enabled, ...listMoves(order, index, reorder) });
}

/** Section / column header callbacks shared by both views. */
function listCallbacks(actions: ProjectActions, list: VisibleList, selectAll: () => void, { requestRole, requestRename, requestDelete, requestHide }: ListRequests) {
  const listId = list.id;
  return {
    onRename: (name: string) => requestRename(list, name),
    onIconChange: (icon: IconName | null) => actions.updateList.mutate({ id: listId, icon }),
    onColorChange: (color: IconColor | null) => actions.updateList.mutate({ id: listId, color }),
    onStatusRoleChange: (role: ItemStatus | null) => requestRole(list, role),
    onHide: () => requestHide(list),
    onDelete: () => requestDelete(list),
    onSelectAll: selectAll,
  };
}

/** The touch long-press layer drives the same slot cue and drop as native drag-and-drop. */
function useTouchItemDrag(root: React.RefObject<HTMLDivElement | null>, dnd: ItemDnd, selector: string, subitems: boolean) {
  useTouchDrag(root, {
    selector,
    onLift: (el) => (isReadOnly(el) || (!subitems && el.getAttribute("data-drag-id")?.includes("/")) ? false : undefined),
    onMove: (p, d) => {
      dnd.cueAt(p.x, p.y, d.dragId, d.el);
    },
    onDrop: (p, d) => {
      const t = dnd.cueAt(p.x, p.y, d.dragId, d.el);
      dnd.end();
      if (t && d.dragId) dnd.drop(d.dragId, t);
    },
    onCancel: dnd.end,
  });
}

function ProjectList(props: ViewProps) {
  return props.group ? <ProjectGroupedList {...props} group={props.group} /> : <ProjectListSections {...props} />;
}

type ProjectViewModel = ReturnType<typeof useProjectView>;

const NO_LABELS: RowModel["labels"] = [];

/** One List view row and its subitems (the list sections and the groups render the same row) */
function projectListRow(v: ProjectViewModel, rows: RowModel[], r: RowModel, key: string = r.id, rowRef?: (el: HTMLElement | null) => void, findState?: "hit" | "current") {
  const { actions } = v;
  return (
    <ListRow
      key={key}
      rowRef={rowRef}
      findState={findState}
      dragId={r.id}
      grip
      title={r.title}
      itemId={r.itemId}
      showId={v.showIds}
      done={r.done}
      canceled={r.canceled}
      onDone={(done) => actions.setDone(r.id, done)}
      onRename={(title) => actions.rename(r.id, title)}
      labels={v.showLabels ? r.labels : NO_LABELS}
      due={r.due}
      dueState={r.dueState}
      blocked={v.ctx.blocked.get(r.id)}
      repeat={r.repeat}
      priority={r.priority}
      assignees={r.assignees}
      attachments={r.attachments}
      draft={r.draft}
      selected={v.isSelected(r.id)}
      onClick={(e) => v.onItemClick(r.id, rows, e)}
      subitemCount={v.showSubitems ? undefined : { done: r.subitems.filter((s) => s.done).length, total: r.subitems.length }}
      subitems={!v.showSubitems ? undefined : r.subitems.map((s) => ({ title: s.title, itemId: s.itemId, done: s.done, blocked: v.ctx.blocked.get(s.id), dragId: `${r.id}/${s.id}`, grip: v.dragSubitems, onClick: (e: SyntheticEvent) => v.onItemClick(r.id, rows, e, s.id), onDone: (done: boolean) => actions.setDone(s.id, done), onRename: (title: string) => actions.rename(s.id, title) }))}
    />
  );
}

const LIST_DND = { listSelector: ".td-list-section", itemSelector: ".td-list-row[data-drag-id]", cardsSelector: ".td-list-section-body", rows: true };

/**
 * todoi's own find while a list is long enough to draw only the rows near the screen (design/list/ListFind):
 * Ctrl/⌘F opens it, a second Ctrl/⌘F inside it is left to the browser's find. It matches every row (title, key, or a
 * subitem's title), in list order.
 */
function useListFind(enabled: boolean, rows: RowModel[]) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (!SHORTCUTS.is("find", e) || (input.current && document.activeElement === input.current)) return;
      e.preventDefault();
      setOpen(true);
      requestAnimationFrame(() => input.current?.select());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
  const q = query.trim().toLowerCase();
  const matches = useMemo(() => {
    if (!q) return [];
    const has = (text: string | undefined) => !!text && text.toLowerCase().includes(q);
    return rows.filter((r) => has(r.title) || has(r.itemId) || r.subitems.some((s) => has(s.title))).map((r) => r.id);
  }, [rows, q]);
  const hits = useMemo(() => new Set(matches), [matches]);
  const found = matches.length;
  const index = found ? Math.min(at, found - 1) : 0;
  return {
    open: open && enabled,
    query,
    setQuery: (next: string) => { setQuery(next); setAt(0); },
    count: found,
    at: index,
    hits,
    current: found ? matches[index] : undefined,
    next: () => setAt(found ? (index + 1) % found : 0),
    previous: () => setAt(found ? (index - 1 + found) % found : 0),
    close: () => { setOpen(false); setQuery(""); },
    input,
  };
}

function ProjectListSections(props: ViewProps) {
  const root = useRef<HTMLDivElement | null>(null);
  const v = useProjectView(props, root, { ...LIST_DND, subitems: true });
  const qe = useItemQuickEdit(root, ".td-list-row");
  const { actions } = v;
  const readOnly = useProjectReadOnly(props.project);
  const renameId = useListToRename(v.lists);
  const listMovesOf = useListMoves(root, "y", v, props, readOnly);
  // Every row in list order; the same array until the rows or the lists' order change, so find matches once per query.
  const { rowsByListId } = v;
  const listIds = v.lists.map((list) => list.id).join(",");
  const allRows = useMemo(() => (listIds ? listIds.split(",").flatMap((id) => rowsByListId.get(id) ?? []) : []), [listIds, rowsByListId]);
  const find = useListFind(v.lists.some((list) => v.rowsOf(list.id).length > VIRTUAL_FROM), allRows);
  const findState = (id: string) => (!find.open ? undefined : id === find.current ? "current" as const : find.hits.has(id) ? "hit" as const : undefined);
  // A match in a list that draws every row is scrolled to here; a long list brings its own into view (VirtualRows reveal).
  const currentMatch = find.current;
  useEffect(() => {
    if (currentMatch) root.current?.querySelector(`.td-list-row[data-drag-id="${CSS.escape(currentMatch)}"]`)?.scrollIntoView({ block: "center" });
  }, [currentMatch]);
  const folded = useGroupState((s) => s.folded);
  if (!v.lists.length) return <NoLists projectId={props.projectId} actions={actions} readOnly={v.readOnly} />;
  if (v.allFiltered) return <NoMatches hidden={v.hiddenCount} onReset={props.clearFilters} />;
  return (
    <>
      <ListView ref={root} onAddList={() => actions.addList()} showAddList={!readOnly} after={v.after} onItemKey={v.onItemKey} onMoveItem={actions.onMoveItemKey} onItemSelect={v.onItemSelect} onKeyDown={qe.onKey} rootProps={v.dnd.rootProps}>
        {find.open ? <ListFind query={find.query} onQuery={find.setQuery} count={find.count} at={find.at} onNext={find.next} onPrevious={find.previous} onClose={find.close} inputRef={find.input} /> : null}
        {v.lists.map((list, index) => {
          const rows = v.rowsOf(list.id);
          const reveal = find.current ? rows.findIndex((r) => r.id === find.current) : -1;
          const callbacks = listCallbacks(actions, list, () => v.onItemSelect(rows.map((r) => r.id), "all"), v);
          return (
            <ListSection key={list.id} listId={list.id} collapsed={!!folded["list:" + list.id]} onCollapsedChange={(closed) => useGroupState.getState().setFolded("list", list.id, closed)} name={list.name} count={list.countLabel} icon={list.icon} color={list.color} statusRole={list.statusRole} quickAdd={actions.quickAdd} onAddItem={(title, parsed, position) => v.addInList(list.id, title, parsed, position)} {...callbacks} onRename={readOnly ? undefined : callbacks.onRename} onDelete={readOnly ? undefined : callbacks.onDelete} {...listMovesOf(index)} renaming={list.id === renameId} empty={list.filteredNote}>
              {rows.length > VIRTUAL_FROM ? <VirtualRows count={rows.length} keyOf={(i) => rows[i]!.id} reveal={reveal >= 0 ? reveal : undefined} renderRow={(i, ref) => projectListRow(v, rows, rows[i]!, rows[i]!.id, ref, findState(rows[i]!.id))} /> : rows.map((r) => projectListRow(v, rows, r, r.id, undefined, findState(r.id)))}
            </ListSection>
          );
        })}
      </ListView>
      <QuickEditHost qe={qe} v={v} project={props.project} labels={props.labels} />
      {v.bulkBar}
    </>
  );
}

/**
 * The List view grouped by one field (Group by): the visible lists' rows, in list order or the item sort, regrouped by
 * Status, priority, assignee, label or Due bucket (app/groups.ts). Collapsed groups and "Show empty groups" are per device
 * (app/groupState.ts). No manual order here (Ctrl/Cmd+↑↓←→ moves are off); a group's + adds an item to the first list
 * with the group's value (groupPreset), N and Create › New item open it in the focused item's group. No toast when the
 * new item shows where it was typed; one with Undo when it lands in another group, a collapsed one, or out of view (groupAddNotice).
 */
function ProjectGroupedList(props: ViewProps & { group: GroupKey }) {
  const root = useRef<HTMLDivElement | null>(null);
  const { group, projectId } = props;
  // A row dragged onto another group (or moved there with Ctrl/Cmd+Shift+↑↓) changes that one field (groupDrop).
  // The drag layer reads the current rules through a ref, as the card menus above do.
  const [cue, setCue] = useState<GroupDropCue | null>(null);
  // A refused move says why in the toast slot (a status, so screen readers hear it once) and the row shakes: the reason
  // used to be in the live region only, so sighted keyboard users saw nothing
  const announce = useFeedback((s) => s.announce);
  const notify = useFeedback((s) => s.notify);
  // A drag names the Item it carried (focus may be on another row); a keyboard move shakes the focused row
  const refuse = useCallback((reason: string, id?: string) => {
    notify({ message: reason, icon: "ban" });
    shakeRefused(id ? document.querySelector(`[data-drag-id="${CSS.escape(id)}"]`) : undefined);
  }, [notify]);
  const dropRules = useRef<Pick<GroupDndOptions, "canDrop" | "onDrop">>({ canDrop: () => ({ ok: false }), onDrop: () => {} });
  const groupDnd = useMemo<GroupDndOptions>(() => ({ selector: ".td-list-section[data-group-id]", canDrop: (id, from, to) => dropRules.current.canDrop(id, from, to), onDrop: (id, from, to) => dropRules.current.onDrop(id, from, to), onCue: setCue, onRefuse: refuse }), [refuse]);
  const v = useProjectView(props, root, { ...LIST_DND, groups: groupDnd });
  const qe = useItemQuickEdit(root, ".td-list-row");
  const showEmpty = useGroupState((s) => s.showEmpty);
  const collapsed = useCollapsedGroups(projectId, group);
  const setCollapsed = useGroupState((s) => s.setCollapsed);
  const { rowsByListId, itemsById, order, ctx } = v;
  // The visible lists in display order (a fresh array every render, so the memo keys on their ids)
  const listIds = v.lists.map((l) => l.id).join(",");
  const groups = useMemo(() => {
    const rows = listIds ? listIds.split(",").flatMap((id) => rowsByListId.get(id) ?? []) : [];
    // A sort orders the rows across lists; without one they keep list order, then board order.
    const ordered = order ? [...rows].sort((a, b) => order(itemsById.get(a.id)!, itemsById.get(b.id)!)) : rows;
    const rowById = new Map(ordered.map((r) => [r.id, r]));
    return groupItems(ordered.map((r) => itemsById.get(r.id)!), group, { ...ctx, showEmpty }).map((g) => ({ ...g, items: g.items.map((it) => rowById.get(it.id)!) }));
  }, [listIds, rowsByListId, itemsById, order, ctx, showEmpty, group]);
  const { actions } = v;
  const canDrop = (id: string, from: string | null, to: string) => {
    const it = itemsById.get(id);
    return it ? groupDrop(group, it, from, to, ctx) : { ok: false, reason: null };
  };
  const onGroupDrop = (id: string, from: string | null, to: string) => {
    const it = itemsById.get(id);
    const r = it ? groupDrop(group, it, from, to, ctx) : null;
    if (r?.ok) actions.groupMove(id, r.patch, r.message);
  };
  useLayoutEffect(() => {
    dropRules.current = { canDrop, onDrop: onGroupDrop };
  });
  if (!v.lists.length) return <NoLists projectId={props.projectId} actions={actions} readOnly={v.readOnly} />;
  if (v.allFiltered) return <NoMatches hidden={v.hiddenCount} onReset={props.clearFilters} />;
  return (
    <>
      <ListGroups ref={root} groups={groups} collapsed={collapsed} onCollapsedChange={(ids) => setCollapsed(projectId, group, ids)} renderRow={(r, g, ref) => projectListRow(v, g.items, r, `${g.id}:${r.id}`, ref)} rowKey={(r) => r.id} drop={cue} canDrop={canDrop} onGroupDrop={onGroupDrop} onAnnounce={announce} onRefuse={refuse} quickAdd={actions.quickAdd} canAdd={(g) => !!groupPreset(group, g.id, ctx)} onAddItem={(g, title, parsed, position) => actions.addItem(v.lists[0]!.id, title, parsed, position, { preset: groupPreset(group, g.id, ctx), notice: (it) => groupAddNotice(it, group, g.id, { ctx, collapsed, hidden: v.whyHidden(it) }) })} onItemKey={v.onItemKey} onItemSelect={v.onItemSelect} onKeyDown={qe.onKey} rootProps={v.dnd.rootProps} />
      <QuickEditHost qe={qe} v={v} project={props.project} labels={props.labels} />
      {v.bulkBar}
    </>
  );
}

/** How an item's quick picker was opened: its details-row icon, its due pill, or a key (A, L, Shift+D, M) */
type QuickVia = "icon" | "badge" | "key";
type OpenQuick = (id: string, field: QuickEditField, anchor: HTMLElement, source: QuickVia) => void;

/**
 * The inline quick pickers: a card's quick-action icon or due pill opens that field's
 * picker at it, and A, L, Shift+D and M open one on the focused card or List row; the view stays in sight. One picker
 * at a time; `rowId` is the card whose details row stays open (through the picker, and after a pick so the next icon is
 * one Tab away) until a press lands outside it.
 */
function useItemQuickEdit(root: React.RefObject<HTMLDivElement | null>, itemSelector: string) {
  const [quick, setQuick] = useState<{ id: string; field: QuickEditField; via: QuickVia } | null>(null);
  const [rowId, setRowId] = useState<string | null>(null);
  const quickRef = useRef(quick);
  useEffect(() => {
    quickRef.current = quick;
  });
  const anchor = useRef<HTMLElement | null>(null);
  const focusAfter = useRef<{ id: string; field?: QuickEditField } | null>(null);
  const cardOf = useCallback((id: string) => root.current?.querySelector<HTMLElement>(`${itemSelector}[data-drag-id="${CSS.escape(id)}"]`) ?? null, [root, itemSelector]);
  const open: OpenQuick = useCallback((id, field, el, via) => {
    const q = quickRef.current;
    // The pressed icon toggles its picker closed
    if (q && q.id === id && q.field === field) {
      quickRef.current = null;
      setQuick(null);
      return;
    }
    anchor.current = el;
    // The details row opens for the fields that have an icon in it
    if (via !== "badge" && el.matches(".td-card-qa")) setRowId(id);
    quickRef.current = { id, field, via };
    setQuick({ id, field, via });
  }, []);
  const close = (reason?: string) => {
    const q = quickRef.current;
    if (!q) return;
    quickRef.current = null;
    setQuick(null);
    // Esc steps back one level: to the ⋯ menu when the picker came from its row, else closed with focus on the card
    if (reason === "escape" && q.via !== "badge") {
      setRowId(null);
      if (q.via === "icon") {
        cardOf(q.id)?.querySelector<HTMLElement>(".td-card-more")?.click();
        return;
      }
    }
    // A pick from the row hands focus back to its icon (the row stays); a key or the pill, to the card
    if (reason !== "outside") focusAfter.current = { id: q.id, field: q.via === "icon" && reason !== "escape" ? q.field : undefined };
  };
  useEffect(() => {
    const f = focusAfter.current;
    if (quick || !f) return;
    focusAfter.current = null;
    const card = cardOf(f.id);
    const icon = f.field ? card?.querySelector<HTMLElement>(`.td-card-qa[data-field="${f.field}"]`) : null;
    (icon ?? card)?.focus();
  }, [quick, cardOf]);
  // A press outside the held row's card (and outside any picker) collapses it
  useEffect(() => {
    if (!rowId) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (!t?.closest || cardOf(rowId)?.contains(t) || t.closest(".td-popover, .td-sheet-backdrop")) return;
      setRowId(null);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [rowId, cardOf]);
  // A, L, Shift+D and M on a focused card or row open Assignees, Labels, Dates and Move to list: at the field's icon
  // where the card shows one, else at the item itself. Runs before KeyNav (its onKeyDown), so Shift+D never reaches
  // "done". The second key of a G sequence never arrives here (useAppShortcuts takes it first).
  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const t = e.target as HTMLElement;
    if (isTyping(t)) return;
    const k = SHORTCUTS.itemQuickEdit(e);
    const card = k ? t.closest<HTMLElement>(`${itemSelector}[data-drag-id]`) : null;
    const id = card?.dataset.dragId;
    if (!k || !card || !id || id.includes("/") || isReadOnly(card)) return;
    const field: QuickEditField = k === "dates" ? "due" : k;
    e.preventDefault();
    open(id, field, card.querySelector<HTMLElement>(`.td-card-qa[data-field="${field}"]`) ?? card, "key");
  };
  return { quick, rowId, anchor, open, close, onKey };
}

/** The one quick picker of a view, on the item its hook names */
function QuickEditHost({ qe, v, project, labels }: { qe: ReturnType<typeof useItemQuickEdit>; v: ProjectViewModel; project: ProjectDetail; labels: Label[] }) {
  const today = useToday();
  const { actions } = v;
  const members = useMemo(() => actions.people.map(pickableMember), [actions.people]);
  const it = qe.quick ? v.itemsById.get(qe.quick.id) : undefined;
  if (!qe.quick || !it) return null;
  return (
    <CardQuickEdit
      key={`${qe.quick.id}:${qe.quick.field}`}
      field={qe.quick.field}
      anchorRef={qe.anchor}
      item={{ id: it.id, itemId: keyOf(it, project.keyPrefix), title: it.title, listId: it.listId, start: it.startDate, due: it.dueDate, time: it.dueTime, labelIds: it.labelIds, assigneeIds: it.assigneeIds, priority: it.priority, status: it.status, done: it.done }}
      labels={labels}
      members={members}
      lists={actions.lists}
      linkStatuses={project.linkStatuses}
      today={today}
      onClose={qe.close}
      onSetDates={actions.quickEdit.setDates}
      onSetPriority={actions.quickEdit.setPriority}
      onSetStatus={actions.quickEdit.setStatus}
      onMoveToList={v.moveToList}
      onSetLabels={actions.quickEdit.setLabels}
      onSetAssignees={actions.quickEdit.setAssignees}
      onSessionEnd={actions.quickEdit.endSession}
      {...actions.labelHandlers}
    />
  );
}

/** A List's order is rendered by its column. Renumbering it can update every Item's saved metadata. */
function boardItemContent({ position: _position, updatedAt: _updatedAt, version, ...item }: Item) {
  return { ...item, pending: version === 0 };
}

const ProjectBoardItem = memo(function ProjectBoardItem({ item, toRow, blocked, subitemTotal, subitemDone, hasSubitems, selected, onClick, onMenu, moveOptions, transferOptions, subitemPanel, onQuickAction, quick, detailsOpen, cardRef }: {
  item: Item;
  toRow: ReturnType<typeof itemRowMapper>;
  /** The hint of its red ban, while an open Item blocks it (app/blocked.ts) */
  blocked?: string;
  subitemTotal: number;
  subitemDone: number;
  selected: boolean;
  onClick: (id: string, listId: string, e: SyntheticEvent) => void;
  onMenu: (id: string, action: CardMenuAction, value?: string) => void;
  hasSubitems: boolean;
  moveOptions?: BulkOption[];
  /** Binds the another-project options to this card (their ProjectPicker panel) */
  transferOptions: (options: BulkOption[], ids: string[]) => BulkOption[];
  /** This card's ⋯ › Make subitem of… panel, by item id */
  subitemPanel: (id: string, close: () => void, back: () => void) => React.ReactNode;
  onQuickAction: OpenQuick;
  /** This card's open quick picker */
  quick: { field: QuickEditField; via: QuickVia } | null;
  detailsOpen: boolean;
  /** For a column that measures its cards (VirtualRows) */
  cardRef?: (el: HTMLElement | null) => void;
}) {
  const r = toRow(item);
  const showId = useAppearanceStore((s) => s.showItemIds);
  const showLabels = useAppearanceStore((s) => s.showLabels);
  const options = useMemo(() => moveOptions && transferOptions(moveOptions, [item.id]), [moveOptions, transferOptions, item.id]);
  const subitemDrill = useCallback((close: () => void, back: () => void) => subitemPanel(item.id, close, back), [subitemPanel, item.id]);
  return <ItemCard
    cardRef={cardRef}
    dragId={item.id}
    title={r.title}
    itemId={r.itemId}
    showId={showId}
    pendingId={item.version === 0 && item.projectId !== null && item.keyNumber === null}
    done={r.done}
    canceled={r.canceled}
    labels={showLabels ? r.labels : NO_LABELS}
    due={r.due}
    dueState={r.dueState}
    blocked={blocked}
    repeat={r.repeat}
    priority={r.priority}
    assignees={r.assignees}
    selected={selected}
    onClick={(e) => onClick(item.id, item.listId, e)}
    cover={coverOf(item)}
    badges={{ description: !!item.description, attachments: r.attachments, draft: r.draft, checklist: subitemTotal ? { done: subitemDone, total: subitemTotal } : undefined }}
    onMenuAction={(action, _id, value) => onMenu(item.id, action, value)}
    moveOptions={options}
    hasSubitems={hasSubitems}
    subitemPanel={subitemDrill}
    created={formatDate(item.createdAt, { year: "auto" })}
    onQuickAction={(field, anchor, source) => onQuickAction(item.id, field, anchor, source)}
    activeQuickAction={quick && quick.field !== "list" ? quick.field : null}
    quickActionAnchor={quick?.via === "badge" ? "badge" : "icon"}
    detailsOpen={detailsOpen}
  />;
}, ({ item: previous, ...previousProps }, { item: next, ...nextProps }) => {
  if (!shallow(previousProps, nextProps)) return false;
  if (previous === next) return true;
  const content = boardItemContent(previous);
  return replaceEqualDeep(content, boardItemContent(next)) === content;
});

function ProjectBoard(props: ViewProps) {
  const root = useRef<HTMLDivElement | null>(null);
  const v = useProjectView(props, root, { listSelector: ".td-list-column", itemSelector: ".td-card[data-drag-id]", cardsSelector: ".td-list-column-cards" });
  // Keep the memoized cards' callback stable as the column order changes.
  const { rowsByListId, onItemClick } = v;
  const columns = useRef(rowsByListId);
  useLayoutEffect(() => { columns.current = rowsByListId; }, [rowsByListId]);
  const onCardClick = useCallback((id: string, listId: string, e: SyntheticEvent) => onItemClick(id, columns.current.get(listId) ?? [], e), [onItemClick]);
  const { actions } = v;
  const qe = useItemQuickEdit(root, ".td-card");
  /** A column's "3 closed items hidden" turns on Show closed Items, the account preference */
  const showClosed = () => usePrefs.getState().set({ showCompleted: true });
  // A read-only board shows the list name as plain text: clicking it would otherwise start a rename
  const readOnly = useProjectReadOnly(props.project);
  const renameId = useListToRename(v.lists);
  const listMovesOf = useListMoves(root, "x", v, props, readOnly);
  // Colorize pool: lists with no Status role take tints in the order they were made (hidden lists count), so neither moving
  // nor hiding one moves a colour. Derived here on the device, not stored.
  const tints = useMemo(() => ColumnTints.assign(inCreationOrder(props.project.lists)), [props.project.lists]);
  if (!v.lists.length) return <NoLists projectId={props.projectId} actions={actions} readOnly={v.readOnly} />;
  if (v.allFiltered) return <NoMatches hidden={v.hiddenCount} onReset={props.clearFilters} />;
  return (
    <>
      <BoardView ref={root} onAddList={() => actions.addList()} showAddList={!readOnly} after={v.after} onItemKey={v.onItemKey} onMoveItem={actions.onMoveItemKey} onItemSelect={v.onItemSelect} onKeyDown={qe.onKey} rootProps={v.dnd.rootProps}>
        {v.lists.map((list, index) => {
          const rows = v.rowsOf(list.id);
          const callbacks = listCallbacks(actions, list, () => v.onItemSelect(rows.map((r) => r.id), "all"), v);
          return (
            <ListColumn key={list.id} listId={list.id} name={list.name} count={list.countLabel} icon={list.icon} color={list.color} statusRole={list.statusRole} quickAdd={actions.quickAdd} onAddItem={(title, parsed, position) => v.addInList(list.id, title, parsed, position)} {...callbacks} onRename={readOnly ? undefined : callbacks.onRename} onDelete={readOnly ? undefined : callbacks.onDelete} {...listMovesOf(index)} renaming={list.id === renameId} tint={tints[list.id]} empty={list.filteredNote} closedHidden={list.closedHidden} onShowClosed={showClosed}>
              {rows.length > VIRTUAL_FROM ? <VirtualRows count={rows.length} scroller=".td-list-column-cards" estimate={88} keyOf={(i) => rows[i]!.id} renderRow={(i, ref) => card(rows[i]!, ref)} /> : rows.map((r) => card(r))}
            </ListColumn>
          );
        })}
      </BoardView>
      <QuickEditHost qe={qe} v={v} project={props.project} labels={props.labels} />
      {v.bulkBar}
    </>
  );
  // A card; a long column (more than VIRTUAL_FROM) draws only those near its viewport and measures them (`ref`).
  function card(r: RowModel, ref?: (el: HTMLElement | null) => void) {
    const it = v.itemsById.get(r.id)!;
    return (
      <ProjectBoardItem
        key={r.id}
        cardRef={ref}
        item={it}
        toRow={v.toRow}
        blocked={v.ctx.blocked.get(r.id)}
        subitemTotal={r.subitems.length}
        subitemDone={r.subitems.filter((s) => s.done).length}
        hasSubitems={v.parentsWithSubitems.has(r.id)}
        selected={v.isSelected(r.id)}
        onClick={onCardClick}
        onMenu={v.onCardMenu}
        moveOptions={v.moveOptionsByList.get(it.listId)}
        transferOptions={v.transferOptions}
        subitemPanel={v.subitemPanel}
        onQuickAction={qe.open}
        quick={qe.quick?.id === r.id ? qe.quick : null}
        detailsOpen={qe.rowId === r.id}
      />
    );
  }
}

/** The "No date" tray's open state, per device (it starts closed on a phone) */
const CALENDAR_TRAY_KEY = "td-calendar-tray";
/** The last Calendar period per Project on this device: { [projectId]: "week" } */
const CALENDAR_PERIOD_KEY = "td-calendar-period";
const readPeriods = (): Record<string, CalendarPeriod> => {
  try {
    const v = JSON.parse(localStorage.getItem(CALENDAR_PERIOD_KEY) ?? "{}") as unknown;
    return v && typeof v === "object" ? (v as Record<string, CalendarPeriod>) : {};
  } catch {
    return {};
  }
};
const lastCalendarPeriod = (projectId: string): CalendarPeriod | undefined => {
  const p = readPeriods()[projectId];
  return (CALENDAR_PERIODS as readonly string[]).includes(p ?? "") ? p : undefined;
};
const rememberCalendarPeriod = (projectId: string, period: CalendarPeriod) => {
  try {
    localStorage.setItem(CALENDAR_PERIOD_KEY, JSON.stringify({ ...readPeriods(), [projectId]: period }));
  } catch {
    /* private mode: the link still carries it */
  }
};

/**
 * Calendar: dated items (filters apply) on the grid; drag a chip to reschedule; "+" adds an item due that day.
 * Open items without a due date (filters apply) sit in the "No date" tray: a day sets their date, a chip
 * dropped there loses it. Viewers only look.
 */
function ProjectCalendar({ projectId, project, items, labels, filters, openItem, closeItem, period: urlPeriod, setPeriod }: ViewProps) {
  const actions = useProjectActions(projectId, project, items, labels);
  const ctx = useFilterContext(project, labels, items);
  const { today } = ctx;
  const showCompleted = usePrefs((s) => s.showCompleted);
  const readOnly = useProjectReadOnly(project);
  const phone = useViewport().device === "phone";
  const [trayOpen, setTrayOpen] = usePersistedFlag(CALENDAR_TRAY_KEY, !phone);
  // The period is in the link (`cal`); without one, this Project's last choice on this device, else Month.
  const period = urlPeriod ?? lastCalendarPeriod(projectId) ?? "month";
  const [subscribing, setSubscribing] = useState(false);
  const { calItems, trayCount } = useMemo(() => {
    const listName = new Map(actions.lists.map((l) => [l.id, l.name]));
    const subs = new Map<string, Item[]>();
    for (const it of items) {
      if (!it.parentItemId) continue;
      const siblings = subs.get(it.parentItemId);
      if (siblings) siblings.push(it);
      else subs.set(it.parentItemId, [it]);
    }
    const toRow = itemRowMapper({ prefix: project.keyPrefix, labels, people: actions.people, today });
    // Top-level items in visible lists; the tray holds the open ones without a due date.
    const shown = (it: Item) => !it.parentItemId && listName.has(it.listId);
    const undated = (it: Item) => shown(it) && !it.dueDate && !it.done;
    const out = filterViewItems(items, filters, ctx, showCompleted)
      .filter((it) => shown(it) && (it.dueDate || !it.done))
      .map((it): CalendarItem => {
        const row = rowWithSubitems(it, subs.get(it.id), toRow);
        return { id: it.id, title: it.title, itemId: row.itemId, listName: listName.get(it.listId), labels: row.labels.map((l) => (typeof l === "string" ? { color: l } : l)), done: it.done, canceled: row.canceled, due: it.dueDate, time: it.dueTime, start: it.startDate, repeat: it.repeatRule, repeatCount: it.repeatCount, priority: row.priority, assignees: row.assignees.map((a) => (typeof a === "string" ? { name: a } : a)), subitems: row.subitems.map((s) => ({ id: s.id, title: s.title, itemId: s.itemId, done: s.done })), dueState: row.dueState, blocked: ctx.blocked.get(it.id) };
      });
    // While filters hide some, the count says so: "1 of 5".
    const total = items.filter(undated).length;
    const n = out.filter((it) => !it.due).length;
    return { calItems: out, trayCount: filters.length && n !== total ? `${n} of ${total}` : undefined };
  }, [items, filters, ctx, showCompleted, actions.lists, actions.people, project.keyPrefix, labels, today]);
  const showItemIds = useAppearanceStore((s) => s.showItemIds);
  const showLabels = useAppearanceStore((s) => s.showLabels);
  if (!actions.lists.length) return <NoLists projectId={projectId} actions={actions} readOnly={readOnly} />;
  return (
    <>
      <CalendarView
        items={calItems}
        today={today}
        period={period}
        onPeriodChange={(p) => {
          rememberCalendarPeriod(projectId, p);
          setPeriod(p);
        }}
        onOpenItem={(id) => openItem(id)}
        onReschedule={actions.reschedule}
        // The new Item opens with its title selected, so it is named straight away
        onAddItem={readOnly ? undefined : (iso) => {
          const id = actions.addItemOn(iso, closeItem);
          if (id) openItem(id, true);
        }}
        onToggleDone={actions.setDone}
        onToggleSubitem={(_item, sub, done) => actions.setDone(sub, done)}
        trayOpen={trayOpen}
        onTrayOpenChange={setTrayOpen}
        trayCount={trayCount}
        onSchedule={actions.schedule}
        onClearDate={actions.clearDue}
        onSubscribe={() => setSubscribing(true)}
        readOnly={readOnly}
        showItemIds={showItemIds}
        showLabels={showLabels}
      />
      {/* Every signed-in person, guests and viewers too, has their own feed */}
      <CalendarSubscribe open={subscribing} onClose={() => setSubscribing(false)} projectName={project.name} />
    </>
  );
}
