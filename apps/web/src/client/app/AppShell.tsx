// AppShell — the frame around every app screen: the Sidebar (Create, account, sidebar toggle and search in its first
// rows) beside the page, which starts with the PageHeader (title row, then the project's SubNavbar), then the content, the one Toast, the ? dialog and the Ctrl+K palette. The URL is
// the single source of truth for the current project and view. Spec: DESIGN.md › Responsive.
import { Outlet, useLocation, useNavigate, useRouter } from "@tanstack/react-router";
import { Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";

import { atBase } from "../basePath";
import { movesOnCheck } from "../../shared/completion";
import { newId, useCreateList } from "../data/mutations";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { downloadWorkspace, listItemsQuery, prefetchProject, projectsOf, useGroups, useLabels, useProject, useProjectItems } from "../data/queries";
import { ApiError, errorMessage, explain, type Item, type SearchHit } from "../data/api";
import { inviteLinkFull } from "../../shared/inviteLimits";
import { roleName } from "../design/project/ProjectPanel";
import { isListDrag } from "../design/board/useListReorder";
import { useAppearance, useThemePreference } from "../design/core/appearance";
import { SHORTCUTS } from "../design/core/shortcuts";
import { pageHintId } from "../design/core/pageShortcuts";
import { ChordChip, hintPillFits, ShortcutHint, useShortcutHints } from "../design/core/ShortcutHint";
import { SkipLink } from "../design/core/SkipLink";
import { Toast } from "../design/core/Toast";
import { ToastPortalProvider } from "../design/core/ToastPortal";
import { useContentCenter } from "./contentCenter";
import { useViewport } from "../design/core/viewport";
import { FilterBar } from "../design/navigation/FilterBar";
import { FilterMenu } from "../design/navigation/FilterMenu";
import { GroupOptions } from "../design/navigation/GroupOptions";
import { MembersMenu } from "../design/navigation/MembersMenu";
import { DEFAULT_NAV, Sidebar } from "../design/navigation/Sidebar";
import { SortBar } from "../design/navigation/SortBar";
import { SortMenu } from "../design/navigation/SortMenu";
import { SubNavbar, type SubNavbarMenu } from "../design/navigation/SubNavbar";
import { AccountMenu, CreateMenu, NavSearch, SidebarClose, SidebarToggle } from "../design/navigation/NavControls";
import { PageHeader } from "../design/navigation/PageHeader";
import { SidebarTop } from "../design/navigation/SidebarTop";
import { projectBackgroundProps } from "../design/project/projectBackground";
import { encodeViewState, GROUP_OPTIONS, nextViewSearch, sameDefinition, type GroupKey, type ViewDefinition } from "../design/navigation/viewState";
import { SavedViewTabs } from "../design/navigation/SavedViewTabs";
import { useSavedViewMutations } from "../data/savedViews";
import { useMe } from "../data/account";
import { useResolvedView } from "./useResolvedView";
import { usePersistedFlag } from "./usePersistedFlag";
import { projectUrl } from "./links";
import { homeProject, isLanding, useProjectNavigate, useRouteProject } from "./projectNav";
import { EXPORT_FORMATS, type ExportFormatId } from "../design/core/ExportMenu";
import { count } from "../design/core/text";
import { CommandPalette, type PaletteCommand } from "../design/overlay/CommandPalette";
import { ShortcutsDialog } from "../design/overlay/ShortcutsDialog";
import { copyAndNotify, quote, useFeedback } from "./feedback";
import { downloadDoc, downloadText, fetchProjectFile, fileSlug, itemsToCsv, runDownload, selectionDoc } from "./exportData";
import { useBlockedItems } from "./blocked";
import { availableFilters, FILTER_SECTIONS, filterKey, filterViewItems, itemComparator, matchesFilters, nextSort, sameFilter, sortLists, SORT_OPTS, type SortDim } from "./filters";
import { groupItems } from "./groups";
import { useCollapsedGroups, useGroupState } from "./groupState";
import { avatarColorVar, itemOrder, keyOf } from "./items";
import { useLifecycle, useRemoveProject } from "./lifecycle";
import { LifecycleDialogs } from "./LifecycleDialogs";
import { copyText } from "../design/core/clipboard";
import { NewItemHost, writableProjects, type NewItemStart } from "./NewItemHost";
import { useProjectInvites, useProjectMutations } from "../data/projects";
import { useSidebarOrder } from "./useSidebarOrder";
import { getLastLists } from "./lastList";
import { getLastProject, getLastProjectView, getPickedView, setLastProject, setPickedView, useLastProject } from "./lastProject";
import { peopleOf, useCurrentUser } from "./session";
import { authClient, forgetBrowserSession, SIGN_UP_NOTICE_TEXT, signUpClosed, takeSignUpNotice } from "../auth";
import { GuestBar } from "../design/auth/GuestBar";
import { openDocs, useAppShortcuts } from "./useAppShortcuts";
import { hitContext, hitKey, useItemSearch, useOpenResult } from "./search";
import { useInbox, useInboxUnread } from "./inbox";
import { useDateConventionsKey, usePrefs, usePrefsSync } from "./prefs";
import { useLeaveGuard, useReconnectReport, useSaveState } from "./saveState";

import { useFreshness } from "./freshness";
import { addNewList } from "./newList";
import { useToday } from "./today";
import { useTour } from "./tour/store";
import { DeferItemOverlay, FirstAppearance, useFirstAppearance } from "./FirstAppearance";
import { TourHost, untouchedStarter } from "./tour/TourHost";
import { ConnectionStatus } from "../design/core/ConnectionStatus";
import "./AppShell.css";

import { projectIconColorVar } from "../design/board/listIcons";

const SIDEBAR_KEY = "td-sidebar-open";
const SAVED_VIEWS_KEY = "td-saved-views-open";
const SORT_DIMS: ReadonlyArray<[string, SortDim]> = [
  ["Lists", "lists"],
  ["Items", "items"],
];

/** The pages outside a project whose title leads with Back */
const BACK_SECTIONS = new Set(["inbox", "projects", "groups", "search", "settings", "account", "archive", "import", "admin"]);

export function AppShell() {
  const qc = useQueryClient();
  // The account, upload limits included: known before anyone attaches a file (app/uploads.ts checks with them).
  useMe();
  // Bars pinned to the bottom (toast, bulk bar) centre on the content area, between the sidebar and the window's edge
  const [contentEl, setContentEl] = useState<HTMLElement | null>(null);
  useContentCenter(contentEl);
  const navigate = useNavigate();
  // The path, the Archive's tab and Settings' section are all the frame renders from the address. A view, filter or open Item changes only
  // the query: selecting these keeps the frame from rendering again while the router is still loading that change
  // (the Project's own match brings it to the frame a moment later). A link back here reads the address when it is used.
  const location = useLocation({ select: (l) => ({ pathname: l.pathname, tab: (l.search as { tab?: string }).tab, s: (l.search as { s?: string }).s }), structuralSharing: true });
  const router = useRouter();
  const hereNow = () => router.state.location.href;
  const vp = useViewport();
  const sidebarLeft = useThemePreference("sidebarLeft");
  const suggestShortcuts = useThemePreference("suggestShortcuts");
  const groups = useGroups();
  const { match: projectMatch, projectId, slug: projectSlug, lookup: projectLookup } = useRouteProject();
  const goToProject = useProjectNavigate();
  const project = useProject(projectId ?? "");
  const projectItems = useProjectItems(projectId ?? "");
  const projectLabels = useLabels(projectId ?? "");
  const createList = useCreateList(projectId ?? "");
  const lifecycle = useLifecycle();
  const { user } = useCurrentUser();
  // The tour's temporary project isn't one of the person's: it stays out of the sidebar while it exists
  const tourProject = useTour((s) => s.projectId);
  const sidebarSource = useMemo(() => (tourProject && groups.data ? groups.data.map((g) => ({ ...g, projects: g.projects.filter((p) => p.id !== tourProject) })) : groups.data), [groups.data, tourProject]);
  const sidebarOrder = useSidebarOrder(sidebarSource, user?.id);
  const signedIn = !!user && !user.isAnonymous;
  const accountPrefs = usePrefsSync(user?.id);
  const picker = useFirstAppearance(accountPrefs.data, accountPrefs.isLoading, signedIn);
  useFreshness(!!user);
  const today = useToday();
  const conventions = useDateConventionsKey();
  const save = useSaveState();
  useReconnectReport();
  useLeaveGuard(save.unsafeToLeave);
  const myRole = user ? project.data?.members.find((m) => m.userId === user.id)?.role : undefined;
  const canManageProject = myRole === "owner" || myRole === "admin";
  // Project members can edit unless their role is Viewer; nonmembers read only.
  const readonly = !!projectId && !!project.data && (!myRole || myRole === "viewer");
  const guestReason: "public" | "viewer" | null = !readonly ? null : myRole === "viewer" ? "viewer" : "public";
  const pm = useProjectMutations();
  // The Members menu's Pending invites row (admins), the list Project settings › Members shows
  const invites = useProjectInvites(projectId ?? "", !!projectId && canManageProject);
  const removeProject = useRemoveProject();
  const toast = useFeedback((s) => s.toast);
  const dismiss = useFeedback((s) => s.dismiss);
  const announcement = useFeedback((s) => s.announcement);
  const setUndoScope = useFeedback((s) => s.setScope);
  const [desktopSidebar, setDesktopSidebar] = usePersistedFlag(SIDEBAR_KEY, true);
  const [overlaySidebar, setOverlaySidebar] = useState(false);
  const sidebarOpen = vp.desktop ? desktopSidebar : overlaySidebar;
  const setSidebarOpen = vp.desktop ? setDesktopSidebar : setOverlaySidebar;
  // Search lives at the top of the sidebar: its key shows a hidden sidebar first, then puts the caret in the field
  // (a sheet mounts a moment later, so the field is looked for over a few frames).
  const focusSearch = () => {
    if (!sidebarOpen) {
      setSidebarOpen(true);
      // A hidden desktop sidebar is only borrowed for the search: it hides again when the search is left
      searchPeek.current = vp.desktop;
    }
    let tries = 0;
    const go = () => {
      const field = document.querySelector<HTMLInputElement>('.td-nav-search input[aria-label="Search"]');
      // A sidebar that was hidden is inert until it has rendered open: asked again until the field takes the caret
      if (field && !field.closest('[aria-hidden="true"], [inert]')) field.focus();
      if (document.activeElement !== field && ++tries < 30) requestAnimationFrame(go);
    };
    go();
  };
  const searchPeek = useRef(false);
  // Each borrowed search starts empty: the field is a new one once the sidebar has been given back, so the next / does
  // not reopen the last query's suggestions over the sidebar's first rows
  const [searchRun, setSearchRun] = useState(0);
  // A result opened from a borrowed sidebar: the sidebar goes back to hidden
  const endSearchPeek = () => {
    if (!searchPeek.current) return;
    searchPeek.current = false;
    setDesktopSidebar(false);
    setSearchRun((n) => n + 1);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  };
  useEffect(() => {
    const field = (t: EventTarget | null) => (t instanceof HTMLInputElement && t.closest(".td-nav-search") ? t : null);
    const hide = () => {
      searchPeek.current = false;
      setDesktopSidebar(false);
      setSearchRun((n) => n + 1);
    };
    // Focus left the sidebar (a result opened, a click on the page, Tab out): give the sidebar back
    const onFocusOut = (e: FocusEvent) => {
      if (!searchPeek.current || !field(e.target)) return;
      const to = e.relatedTarget instanceof Element ? e.relatedTarget : null;
      if (to?.closest(".td-sidebar, .td-search-dropdown")) {
        // Staying in the sidebar is using it: it stays
        if (!to.closest(".td-nav-search, .td-search-dropdown")) searchPeek.current = false;
        return;
      }
      hide();
    };
    // Escape with no suggestions to close leaves the search
    const onKeyDown = (e: KeyboardEvent) => {
      const input = field(e.target);
      if (!searchPeek.current || e.key !== "Escape" || !input || input.getAttribute("aria-expanded") === "true") return;
      input.blur();
    };
    document.addEventListener("focusout", onFocusOut);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [setDesktopSidebar]);
  const [helpOpen, setHelpOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  // N, Create › New Item and the palette's New Item: the New Item window (NewItemHost), from where it starts
  const [newItemAt, setNewItemAt] = useState<NewItemStart | null>(null);
  const newItemOpen = newItemAt !== null;
  const [paletteQuery, setPaletteQuery] = useState("");
  const [navSearch, setNavSearch] = useState({ query: "", open: false });
  const navHits = useItemSearch(navSearch.query, navSearch.open);
  const paletteHits = useItemSearch(paletteQuery, paletteOpen);
  // The Inbox section of the dropdown before anything is typed.
  const inboxPreview = useQuery({ ...listItemsQuery(), enabled: navSearch.open && !navSearch.query.trim() });
  const openResult = useOpenResult();
  // The whole workspace on this device, in the background once the first view is up (data/queries.ts).
  const ownProjects = projectsOf(groups.data).map((p) => p.id).join(",");
  useEffect(() => {
    if (!ownProjects) return;
    // A few seconds after the first view: what is on screen and the first edits go first; a hover still loads a
    // project at once (Sidebar onIntent).
    const handle = setTimeout(() => void downloadWorkspace(qc, ownProjects.split(",")).catch(() => undefined), 4000);
    return () => clearTimeout(handle);
  }, [ownProjects, qc]);

  // A new account's first page load (auth.ts › markSignUpNotice): one line about confirming the email.
  useEffect(() => {
    if (takeSignUpNotice()) useFeedback.getState().notify({ message: SIGN_UP_NOTICE_TEXT, icon: "mail" });
  }, []);

  // The undo history is per project / screen.
  const undoScope = projectId ?? location.pathname;
  useEffect(() => setUndoScope(undoScope), [undoScope, setUndoScope]);

  const section = location.pathname.split("/")[1] ?? "";
  // On the Inbox, a row dropped on a sidebar project is filed there.
  const inbox = useInbox(section === "inbox");
  const inboxUnread = useInboxUnread(!!user);
  const navItems = useMemo(() => DEFAULT_NAV.map((n) => (n.id === "inbox" ? { ...n, unread: inboxUnread } : n)), [inboxUnread]);
  const capture = () => void navigate({ to: "/inbox", search: { capture: true } });
  const projectSearch = projectMatch?.search;
  useEffect(() => {
    if (projectId) setLastProject(projectId, projectSearch);
  }, [projectId, projectSearch]);
  // N, Create › New Item and the palette's New Item open the New Item window. N on a focused Item starts in its List;
  // otherwise Settings › General › Default destination decides: the current Project (NewItemHost: the one on screen,
  // else the last open in the tab, else the last used; with none of them the Inbox), a chosen one (in the List last
  // used there), or the Inbox, whose quick-add opens instead. With no Project the account may change, the Inbox too.
  const destination = usePrefs((s) => s.defaultDestination);
  const newItem = (focusedItemId?: string) => {
    const writable = writableProjects(sidebarOrder.groups);
    if (!writable.length) return capture();
    const focused = focusedItemId && projectId && !readonly ? projectItems.data?.find((it) => it.id === focusedItemId) : undefined;
    if (focused) return setNewItemAt({ projectId: focused.projectId ?? projectId, listId: focused.listId });
    if (destination === "inbox") return capture();
    if (writable.some((p) => p.id === destination)) return setNewItemAt({ projectId: destination });
    const current = [projectId, getLastProject(), getLastLists().project].some((id) => !!id && writable.some((p) => p.id === id));
    if (!current) return capture();
    setNewItemAt({});
  };
  const activeId = projectId ?? (section === "inbox" || section === "projects" || section === "groups" ? section : undefined);
  // Back on the pages outside a project: to the last project in this tab, in the view it was left in; else the first
  // project in sidebar order; with none at all, no Back (a chevron back to nowhere; the Inbox then
  // offers the first Project itself).
  // Read only off a project page (Back, and G ↑ / ↓ from there): on one, entering a Project sets it without a render here
  const lastProjectId = useLastProject(!projectId);
  const backTarget = !projectId && BACK_SECTIONS.has(section) && groups.data ? (sidebarOrder.projects.find((p) => p.id === lastProjectId) ?? sidebarOrder.projects[0] ?? null) : undefined;
  const onBack = backTarget ? () => void goToProject(backTarget.id, backTarget.id === lastProjectId ? getLastProjectView() : {}) : undefined;
  // A Project link still being looked up is a Project on its way: no name yet, rather than "Todoi" first.
  const title = projectId || (projectSlug && !projectLookup.isError) ? (project.data?.name ?? "") : section === "inbox" ? "Inbox" : section === "projects" ? "Projects" : section === "groups" ? "Project groups" : section === "search" ? "Search" : section === "settings" ? "Settings" : section === "account" ? "Account" : section === "archive" ? (location.tab === "trash" ? "Trash" : "Archive") : section === "import" ? "Import" : section === "admin" ? "Operator console" : "Todoi";

  // The browser tab names the project on screen ("Todoi - Project"); every other page keeps the app's name.
  const projectName = projectId ? project.data?.name : undefined;
  useEffect(() => {
    if (!projectName) return;
    const base = document.title;
    document.title = `${base} - ${projectName}`;
    return () => {
      document.title = base;
    };
  }, [projectName]);

  const resolved = useResolvedView(projectId ?? "", projectMatch?.search ?? {}, project.data?.defaultView);
  const state = projectMatch ? resolved.state : null;
  const view = resolved.view;
  // "Suggest shortcuts": nudges after pointer actions a key could have done, the keys of where keyboard focus is, and
  // five of the page's own keys on each arrival on a page or Project view (the next five each time; pageShortcuts.ts).
  // The pill is for desktop widths on a device that isn't touch-first; elsewhere it pauses (its budget stays).
  const hintPage = pageHintId(projectMatch ? view : null, location.pathname);
  const hintArrival = projectMatch
    ? `${location.pathname}|${view}|${state?.savedView ?? ""}`
    : `${location.pathname}|${location.tab ?? ""}|${location.s ?? ""}`;
  const hints = useShortcutHints(suggestShortcuts, { paused: !hintPillFits(vp), page: { id: hintPage, arrival: hintArrival, ready: !!groups.data && (!projectMatch || !!project.data), readOnly: readonly, back: !!onBack } });
  const suggest = hints.suggest;
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t?.closest) return;
      if (t.closest("[data-add-item]")) suggest("add-item");
      else if (t.closest(".td-list-view-addlist, .td-board-addlist")) suggest("add-list");
    };
    const onDrop = (e: DragEvent) => {
      if (!isListDrag(e) && (e.target as HTMLElement | null)?.closest?.(".td-board, .td-list-view")) suggest("move-item");
    };
    document.addEventListener("click", onClick);
    document.addEventListener("drop", onDrop);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("drop", onDrop);
    };
  }, [suggest]);
  const svm = useSavedViewMutations(projectId ?? "");
  // The saved-views row: remembered per device; opens by itself when a saved-view link loads.
  const [savedViewsOpen, setSavedViewsOpen] = usePersistedFlag(SAVED_VIEWS_KEY, false);
  // The saved-views row and the SubNavbar's Views toggle (its aria-controls) share this id.
  const savedViewsId = useId();
  const linkedView = resolved.raw.savedView;
  useEffect(() => {
    if (linkedView) setSavedViewsOpen(true);
  }, [linkedView, setSavedViewsOpen]);
  // The SubNavbar's one open dropdown: the Filter / Sort rows list every option while theirs is open.
  const [openMenu, setOpenMenu] = useState<SubNavbarMenu | null>(null);
  const closeMenu = (m: SubNavbarMenu) => setOpenMenu((cur) => (cur === m ? null : cur));
  // The Filter by / Sort by rows. A row shows only while its filters / sort are on. Opening
  // the Filter or Sort menu then lists all its chips (to pick from), and they stay after the menu closes, until "Hide" —
  // which hides the row; changing a filter or the sort brings it back. Per project, for this session.
  type Row = "filter" | "sort";
  const [rows, setRows] = useState<{ pid: string | null; open: Record<Row, boolean>; hidden: Record<Row, boolean> }>({ pid: null, open: { filter: false, sort: false }, hidden: { filter: false, sort: false } });
  const here = rows.pid === (projectId ?? null);
  const rowOpen = (row: Row) => openMenu === row || (here && rows.open[row]);
  const rowHidden = (row: Row) => openMenu !== row && here && rows.hidden[row];
  const setRow = (row: Row, open: boolean, hidden: boolean) =>
    setRows((r) => {
      const base = r.pid === (projectId ?? null) ? r : { pid: projectId ?? null, open: { filter: false, sort: false }, hidden: { filter: false, sort: false } };
      return { pid: projectId ?? null, open: { ...base.open, [row]: open }, hidden: { ...base.hidden, [row]: hidden } };
    });
  const showRow = (row: Row) => here && rows.hidden[row] && setRow(row, rows.open[row], false);
  const hideRow = (row: Row) => {
    setRow(row, false, true);
    closeMenu(row);
  };
  /** Opening the Filter or Sort menu lists every chip in its row (and brings back a hidden one) */
  const changeMenu = (m: SubNavbarMenu | null) => {
    if (m === "filter" || m === "sort") setRow(m, true, false);
    setOpenMenu(m);
  };
  // The tab stays active (with a dot) while the live state drifts from its definition.
  const [lastSaved, setLastSaved] = useState<{ projectId: string; id: string } | null>(null);
  const activeSavedId = resolved.raw.savedView ?? (lastSaved && lastSaved.projectId === projectId ? lastSaved.id : null);
  const activeSaved = resolved.savedViews.find((v) => v.id === activeSavedId) ?? null;
  const currentDef: ViewDefinition = { filters: state?.filters ?? [], sort: state?.sort ?? {}, group: state?.group ?? null };
  const svDirty = !!activeSaved && !sameDefinition(activeSaved.definition, currentDef);
  const goSaved = (id: string | null) => {
    if (!projectId) return;
    setLastSaved(id ? { projectId, id } : null);
    void goToProject(projectId, id ? { view: id, v: view, item: state?.item } : { item: state?.item });
  };
  const setView = (v: string) => {
    if (!projectId || !state) return;
    suggest(`view-${v}`);
    setPickedView(v as typeof view);
    void goToProject(projectId, encodeViewState({ ...state, view: v as typeof view }));
  };
  const setViewState = (patch: Partial<typeof state & object>) => {
    if (!projectId || !state) return;
    if (resolved.raw.savedView) setLastSaved({ projectId, id: resolved.raw.savedView });
    void goToProject(projectId, nextViewSearch(state, patch));
  };
  const clearFilters = () => setViewState({ filters: [] });
  const toggleFilter = (f: { type: string; value: string }) => (showRow("filter"), setViewState({ filters: state!.filters.some((a) => sameFilter(a, f)) ? state!.filters.filter((a) => !sameFilter(a, f)) : [...state!.filters, { type: f.type, value: f.value }] }));
  const selectSort = (dim: string, key: string) => {
    showRow("sort");
    setViewState({ sort: nextSort(state!.sort, dim as SortDim, key) });
  };

  // Filter options and their match counts over the project's top-level items.
  const topItems = useMemo(() => (projectItems.data ?? []).filter((it) => !it.parentItemId), [projectItems.data]);
  const members = project.data?.members;
  const blocked = useBlockedItems(projectItems.data, project.data?.keyPrefix ?? "");
  const filterCtx = useMemo(() => ({ labels: projectLabels.data ?? [], people: peopleOf(members ? { members } : null), today, blocked }), [projectLabels.data, members, today, blocked]);
  const available = useMemo(() => availableFilters(filterCtx.labels, filterCtx.people), [filterCtx]);
  const counts = useMemo(() => Object.fromEntries(available.map((f) => [filterKey(f), topItems.filter((it) => matchesFilters(it, [f], filterCtx)).length])), [available, topItems, filterCtx]);
  const filters = resolved.state.filters;
  const sort = resolved.state.sort;
  const showCompleted = usePrefs((s) => s.showCompleted);
  const projectLists = project.data?.lists;
  const visibleTop = useMemo(() => filterViewItems(topItems, filters, filterCtx, showCompleted), [topItems, filters, filterCtx, showCompleted]);
  // The menu note, download and outcome use the same visible, sorted collection.
  const exportLists = useMemo(() => {
    const byList = new Map<string, Item[]>();
    for (const it of visibleTop) {
      if (view === "calendar" && !it.dueDate) continue;
      const siblings = byList.get(it.listId);
      if (siblings) siblings.push(it);
      else byList.set(it.listId, [it]);
    }
    const order = itemOrder(itemComparator(sort.items, filterCtx));
    return sortLists((projectLists ?? []).filter((l) => !l.hidden).map((l) => {
      const items = (byList.get(l.id) ?? []).sort(order);
      return { listId: l.id, name: l.name, items, count: items.length };
    }), sort.lists);
  }, [visibleTop, filterCtx, view, projectLists, sort]);
  const exportCount = exportLists.reduce((total, l) => total + l.count, 0);
  // The whole Project: every live Item, done ones and those in hidden Lists too, in List order.
  const projectTop = useMemo(() => {
    const listOrder = new Map((projectLists ?? []).map((l, i) => [l.id, i]));
    return (projectItems.data ?? []).filter((it) => !it.parentItemId).sort((a, b) => (listOrder.get(a.listId) ?? 0) - (listOrder.get(b.listId) ?? 0) || a.position - b.position);
  }, [projectItems.data, projectLists]);
  const sortActive = Boolean(sort.lists || sort.items);
  // The Filter row offers the quick filters (labels, Overdue) plus whatever else is active.
  const quickFilters = available.filter((f) => f.type === "label" || f.type === "due");
  const barAvailable = [...quickFilters, ...filters.filter((f) => !quickFilters.some((a) => sameFilter(a, f))).map((f) => available.find((a) => sameFilter(a, f)) ?? f)];
  const resetSort = () => setViewState({ sort: { lists: null, items: null } });
  // Group by (List view): the key travels in the URL and saved views; "Show empty groups" and collapsed groups are per
  // device. The groups the List view shows (app/groups.ts over the visible lists) answer "Collapse all groups".
  const group = resolved.state.group;
  const showEmptyGroups = useGroupState((s) => s.showEmpty);
  const setShowEmptyGroups = useGroupState((s) => s.setShowEmpty);
  const setFolded = useGroupState((s) => s.setFolded);
  const foldSidebarGroup = useCallback((id: string, closed: boolean) => setFolded("sidebar", id, closed), [setFolded]);
  const foldedSidebar = useGroupState((s) => s.folded);
  const setCollapsedGroups = useGroupState((s) => s.setCollapsed);
  const collapsedGroups = useCollapsedGroups(projectId ?? "", group);
  const groupIds = useMemo(() => {
    if (!group) return [];
    const shown = new Set((projectLists ?? []).filter((l) => !l.hidden).map((l) => l.id));
    return groupItems(visibleTop.filter((it) => shown.has(it.listId)), group, { ...filterCtx, showEmpty: showEmptyGroups }).map((g) => g.id);
  }, [group, projectLists, visibleTop, filterCtx, showEmptyGroups]);
  const selectGroup = (key: "none" | GroupKey) => setViewState({ group: key === "none" ? null : key });
  const notify = useFeedback((s) => s.notify);
  const logout = () => void authClient.signOut().then(({ error }) => {
    if (error) notify({ message: `Couldn't log out: ${error.message ?? "the server refused the request"}`, icon: "circle-alert" });
    else {
      forgetBrowserSession();
      window.location.assign(atBase("/"));
    }
  });
  const exportView = (format: ExportFormatId) => {
    const p = project.data;
    if (!p) return;
    if (format === "pdf") {
      window.print();
      return;
    }
    const ctx = { prefix: p.keyPrefix, labels: filterCtx.labels, people: filterCtx.people, listName: (id: string) => p.lists.find((l) => l.id === id)?.name ?? "" };
    const slug = fileSlug(`${p.name} ${view}`);
    const exported = () => notify({ message: `Exported “${p.name}” ${view} view as ${format.toUpperCase()} — ${count(exportCount, "item")}`, icon: "check" });
    if (format === "csv") {
      downloadText(`${slug}.csv`, itemsToCsv(exportLists.flatMap((l) => l.items), ctx), "text/csv");
      exported();
    } else runDownload(format, () => fetchProjectFile(p.id).then((file) => downloadDoc(slug, format, selectionDoc(file, exportLists, ctx, projectItems.data, format !== "md"))), exported);
  };
  /** `minor`: the newest version of the JSON project file it may be (JSON 1.0, for tools that don't read later ones). */
  const exportProject = (format: ExportFormatId, minor?: number) => {
    const p = project.data;
    if (!p || format === "pdf") return;
    const slug = fileSlug(p.name);
    const exported = () => notify({ message: `Exported “${p.name}” as ${format.toUpperCase()}${minor === undefined ? "" : ` 1.${minor}`} — ${count(projectTop.length, "item")}`, icon: "check" });
    if (format === "csv") {
      const ctx = { prefix: p.keyPrefix, labels: filterCtx.labels, people: filterCtx.people, listName: (id: string) => p.lists.find((l) => l.id === id)?.name ?? "" };
      downloadText(`${slug}.csv`, itemsToCsv(projectTop, ctx), "text/csv");
      exported();
    } else runDownload(format, () => fetchProjectFile(p.id).then((file) => downloadDoc(slug, format, file.doc, minor)), exported);
  };
  const canSaveView = !!projectId && (filters.length > 0 || sortActive || !!group) && (!activeSaved || svDirty);
  const savedViewsRow =
    projectId && savedViewsOpen ? (
      <SavedViewTabs
        id={savedViewsId}
        view={view}
        onHide={() => setSavedViewsOpen(false)}
        views={resolved.savedViews}
        activeId={activeSavedId}
        dirty={svDirty}
        canSave={canSaveView}
        currentDef={currentDef}
        onSelect={goSaved}
        onSave={async (name, shared) => {
          const id = newId();
          await svm.create.mutateAsync({ id, name, shared, definition: currentDef, quiet: true }).catch(explain);
          notify({ message: `Saved the view ${quote(name)}`, icon: "check" });
          goSaved(id);
        }}
        onAction={(id, action, value) => {
          const v = resolved.savedViews.find((x) => x.id === id);
          if (!v) return;
          if (action === "copy-link") {
            void copyAndNotify(projectUrl({ slug: projectSlug! }, `?view=${id}`), `Copied the link to ${quote(v.name)}`);
          } else if (action === "update") {
            svm.update.mutate({ id, definition: currentDef }, { onSuccess: () => {
              goSaved(id);
              notify({ message: `Updated ${quote(v.name)} with the current filters, sort and grouping`, icon: "check" });
            } });
          } else if (action === "rename" && typeof value === "string") svm.update.mutate({ id, name: value });
          else if (action === "share" && typeof value === "boolean") {
            svm.update.mutate({ id, shared: value }, { onSuccess: () => notify({ message: value ? `${quote(v.name)} is now shared with the Project` : `${quote(v.name)} is now only yours`, icon: value ? "users" : "lock" }) });
          } else if (action === "delete") {
            svm.remove.mutate({ id }, { onSuccess: () => {
              if (activeSavedId === id) goSaved(null);
              notify({ message: `Deleted the view ${quote(v.name)}`, icon: "trash-2", restore: () => svm.create.mutateAsync({ id: v.id, name: v.name, shared: v.shared, definition: v.definition, quiet: true }) });
            } });
          }
        }}
      />
    ) : null;
  // Views · Filter by · Sort by, stacked under the toolbar; in List view they match the list column.
  const viewRows = projectId ? (
    <div className="td-app-rows" data-view={view}>
      <div className="td-app-rows-inner">
        {savedViewsRow}
        <FilterBar
          open={rowOpen("filter")}
          available={barAvailable}
          filters={filters}
          onToggle={toggleFilter}
          onClear={() => {
            clearFilters();
            closeMenu("filter");
            suggest("clear-filters");
          }}
          hidden={rowHidden("filter")}
          onHide={() => hideRow("filter")}
        />
        <SortBar
          open={rowOpen("sort")}
          dims={SORT_DIMS}
          options={SORT_OPTS}
          sort={sort}
          onSelect={selectSort}
          onReset={() => {
            resetSort();
            closeMenu("sort");
          }}
          hidden={rowHidden("sort")}
          onHide={() => hideRow("sort")}
        />
      </div>
    </div>
  ) : null;

  const addList = !readonly && projectId && project.data ? () => addNewList(createList.mutate, project.data!.lists.length) : undefined;
  /** V / shift+V: through "All items" and the saved views, in tab order; the row opens so the active tab shows */
  const stepSavedView = (step: 1 | -1) => {
    const ids = [null, ...resolved.savedViews.map((v) => v.id)];
    if (!projectId || ids.length < 2) return;
    setSavedViewsOpen(true);
    goSaved(ids[(Math.max(0, ids.indexOf(activeSavedId)) + step + ids.length) % ids.length] ?? null);
  };
  /** A Project the sidebar (or G ↑ / ↓) opens: in the view the person picked in this tab, else its default view */
  const openFromSidebar = (id: string) => {
    const v = getPickedView();
    if (v) void goToProject(id, { v });
    else openResult.project(id);
  };
  /** G then ↑ / ↓: the neighbouring project in sidebar order (from the last project, on a page outside one) */
  const stepProject = (step: 1 | -1) => {
    const all = sidebarOrder.projects;
    const at = all.findIndex((p) => p.id === (projectId ?? lastProjectId));
    const next = at < 0 ? all[0] : all[(at + step + all.length) % all.length];
    if (next && next.id !== projectId) openFromSidebar(next.id);
  };
  const appearance = useAppearance();
  const toggleMode = () => appearance.set({ mode: appearance.mode === "dark" ? "light" : "dark" });
  const groupsAllShut = groupIds.length > 0 && groupIds.every((id) => collapsedGroups.includes(id));
  const toggleGroups = projectId && view === "list" && group && groupIds.length > 0 ? () => setCollapsedGroups(projectId, group, groupsAllShut ? [] : groupIds) : undefined;
  // Save view: the row opens, then its own Save control (the name field) as a press on it would
  const saveView = canSaveView
    ? () => {
        setSavedViewsOpen(true);
        setTimeout(() => {
          const button = document.querySelector<HTMLElement>(".td-saved-view-save");
          button?.focus();
          button?.click();
        }, 60);
      }
    : undefined;
  const { chordArmed } = useAppShortcuts({
    projectId,
    modalOpen: helpOpen || paletteOpen || newItemOpen,
    openPalette: () => setPaletteOpen(true),
    openHelp: () => setHelpOpen(true),
    // With no Project it may change, the Inbox's quick-add takes the Item instead
    openNewItem: groups.data ? newItem : undefined,
    clearFilters,
    openFilter: projectId ? () => changeMenu("filter") : undefined,
    openSort: projectId ? () => changeMenu("sort") : undefined,
    openMembers: projectId && project.data ? () => changeMenu("members") : undefined,
    openShare: projectId ? () => changeMenu("share") : undefined,
    addList,
    toggleSidebar: () => setSidebarOpen(!sidebarOpen),
    focusSearch,
    stepSavedView: projectId ? stepSavedView : undefined,
    stepProject,
    backToProject: onBack,
    toggleGroups,
    toggleMode,
    saveView,
  });

  const grouping =
    view === "list" ? (
      <GroupOptions
        group={group}
        onSelect={selectGroup}
        showEmpty={showEmptyGroups}
        onShowEmptyChange={setShowEmptyGroups}
        allCollapsed={groupIds.length > 0 && groupIds.every((id) => collapsedGroups.includes(id))}
        onCollapseAll={(shut) => projectId && group && setCollapsedGroups(projectId, group, shut ? groupIds : [])}
      />
    ) : undefined;
  const pd = project.data;
  // "Copy invite link" (Members and Share menus, admins): the Project's invite link, made first when there is none that
  // still takes people. Its preview names the Project, which the Project link's never does (server/linkPreview.ts).
  const copyInviteLink = async () => {
    if (!pd) return;
    const open = invites.data?.find((i) => i.reusable && new Date(i.expiresAt).getTime() > Date.now() && !inviteLinkFull(i));
    try {
      const link = open ?? (await pm.createInviteLink.mutateAsync({ projectId: pd.id, role: "editor", quiet: true }));
      const copied = await copyText(link.url);
      notify(copied ? { message: `Copied the invite link. Anyone with it can join as ${roleName(link.role)}.`, icon: "link" } : { message: "The invite link is ready. Copy it to send it.", icon: "link", undo: () => void copyAndNotify(link.url, "Copied the invite link"), actionLabel: "Copy link", standalone: true });
    } catch (err) {
      notify({ message: `Couldn't create the invite link: ${errorMessage(err)}`, icon: "circle-alert" });
    }
  };
  const membersMenu = pd ? (
    <MembersMenu
      members={pd.members.map((x) => ({ id: x.userId, name: x.name, email: x.email, role: x.role, image: x.image, color: avatarColorVar(x.avatarColor) }))}
      currentUserId={user?.id}
      canManage={canManageProject}
      visibility={pd.visibility}
      onVisibilityChange={(v) => pm.updateProject.mutate({ id: pd.id, visibility: v })}
      onChangeRole={(mem, r) => pm.setMember.mutate({ projectId: pd.id, userId: mem.id, role: r })}
      onInvite={() => lifecycle.openSettings(pd.id, "members")}
      onCopyInviteLink={() => void copyInviteLink()}
      onSettings={() => lifecycle.openSettings(pd.id, "members")}
      onActivity={() => lifecycle.openSettings(pd.id, "activity")}
      url={projectUrl(pd)}
      invites={invites.data}
      onRevokeInvite={(invite) => pm.revokeInvite.mutateAsync({ projectId: pd.id, code: invite.code, quiet: true })}
    />
  ) : undefined;
  // The Project bar comes with the page's first Project, together with its name and content, so
  // the bar doesn't change again at each step of a page load; after that it stays while the next loads.
  const [projectBarShown, setProjectBarShown] = useState(false);
  if (project.data && !projectBarShown) setProjectBarShown(true);
  // Below desktop the bar is a row of its own above the content: until it shows, it holds its place unseen, so the page
  // doesn't move down when it comes (by 49 px at 375 px wide). That includes the page passing on to home's first
  // Project by itself: home (/), and a gone Project the app had sent it to (a guest's starter, dropped as they log in:
  // ProjectLoadFailed), which would otherwise drop the row for a round trip and bring it back.
  const passingHome = location.pathname === "/" || (projectLookup.isError && projectLookup.error instanceof ApiError && projectLookup.error.status === 404 && isLanding(location.pathname));
  const projectBound = passingHome ? !groups.data || !!homeProject(groups.data) : !!projectId || (!!projectSlug && !projectLookup.isError);
  // The Project's own buttons (Members, Share) sit on the page's title row
  const [projectSlot, setProjectSlot] = useState<HTMLDivElement | null>(null);
  // A Project is on its way: its views row keeps its height and its buttons their places, nothing shown, so
  // the page doesn't move when it arrives
  const barPending = projectBound && !(projectId && projectBarShown);
  const nav = (projectId && projectBarShown) || barPending ? (
    <SubNavbar
      activeView={view}
      onViewChange={setView}
      savedViewsToggle
      savedViewsOpen={savedViewsOpen}
      onSavedViewsToggle={setSavedViewsOpen}
      savedViewsId={savedViewsId}
      projectSlot={projectSlot}
      openMenu={openMenu}
      onOpenMenuChange={changeMenu}
      onAction={(id) => id === "filter" && suggest("filter")}
      filterMenu={<FilterMenu sections={FILTER_SECTIONS} available={available} filters={filters} counts={counts} onToggle={toggleFilter} onClear={() => { clearFilters(); suggest("clear-filters", 200); }} showClosed={showCompleted} onShowClosedChange={(v) => usePrefs.getState().set({ showCompleted: v })} />}
      sortMenu={<SortMenu sections={[["Sort Lists", "lists"], ["Sort Items", "items"]]} options={SORT_OPTS} sort={sort} onSelect={selectSort} onReset={resetSort} grouping={grouping} />}
      filterActive={filters.length > 0}
      sortActive={sortActive || (view === "list" && !!group)}
      onImport={() => void navigate({ to: "/import" })}
      onExport={exportView}
      exportCount={exportCount}
      onExportProject={(format) => exportProject(format)}
      exportProjectCount={projectTop.length}
      exportFiltered={filters.length > 0}
      visibility={project.data ? ((project.data.visibility.charAt(0).toUpperCase() + project.data.visibility.slice(1)) as "Private" | "Shared" | "Public") : "Private"}
      onOpenAppearance={() => navigate({ to: "/settings", search: { s: "appearance" } })}
      checkedMove={project.data ? movesOnCheck(project.data) : false}
      onOpenCheckedMove={() => navigate({ to: "/projects" })}
      // While the Project loads, a member's buttons hold their places (hidden with the rest of the bar)
      membersMenu={membersMenu ?? (barPending && signedIn ? <></> : undefined)}
      onInvite={pd && canManageProject ? () => lifecycle.openSettings(pd.id, "members") : undefined}
      onCopyInviteLink={pd && canManageProject ? () => void copyInviteLink() : undefined}
    />
  ) : null;

  const sidebarGroups = sidebarOrder.rail;
  const prefix = project.data?.keyPrefix ?? "";
  const hitSource = (h: SearchHit) => ({ id: h.id, projectId: h.projectId, title: h.title, itemId: hitKey(h), listName: hitContext(h, projectId), done: h.done });
  // Before a query the palette lists this project's items; a query searches everything the viewer can open.
  const paletteItems = paletteQuery.trim()
    ? paletteHits.hits.map(hitSource)
    : (projectItems.data ?? []).filter((it) => !it.parentItemId).map((it) => ({ id: it.id, projectId: it.projectId, title: it.title, itemId: keyOf(it, prefix), listName: project.data?.lists.find((l) => l.id === it.listId)?.name, done: it.done }));
  // What the palette runs besides opening an item: every page-level action, with its key where it has one.
  const undo = useFeedback((s) => s.undo);
  const paletteCommands = (): PaletteCommand[] => {
    const K = SHORTCUTS.keys;
    const out: PaletteCommand[] = [];
    const add = (c: PaletteCommand | false | null | undefined) => void (c && out.push(c));
    if (projectId && state) {
      add(view !== "list" && { id: "view-list", title: "Switch to List view", icon: "list", keys: K.list, run: () => setView("list") });
      add(view !== "board" && { id: "view-board", title: "Switch to Board view", icon: "kanban", keys: K.board, run: () => setView("board") });
      add(view !== "calendar" && { id: "view-calendar", title: "Switch to Calendar view", icon: "calendar", keys: K.calendar, run: () => setView("calendar") });
    }
    add({ id: "new-item", title: "New Item", icon: "plus", keys: K.newItem, keywords: "add create", run: () => newItem() });
    add(addList && !readonly && { id: "new-list", title: "Add List", icon: "plus", keys: K.newList, keywords: "new create column", run: addList });
    add(signedIn && { id: "new-project", title: "New Project", icon: "plus", keywords: "add create", run: () => lifecycle.openNewProject(project.data?.groupId) });
    add(signedIn && { id: "new-group", title: "New Project group", icon: "plus", keywords: "add create", run: () => lifecycle.openNewGroup() });
    if (projectId && state) {
      add({ id: "filter", title: "Filter Items…", icon: "filter", keys: K.filter, run: () => changeMenu("filter") });
      add(filters.length > 0 && { id: "clear-filters", title: "Clear all filters", icon: "x", keys: K.clearFilters, keywords: "reset", run: clearFilters });
      add({ id: "sort", title: "Sort and group Items…", icon: "arrow-up-narrow-wide", keys: K.sort, keywords: "order", run: () => changeMenu("sort") });
      add(sortActive && { id: "reset-sort", title: "Reset sorting", icon: "x", keywords: "clear order", run: resetSort });
      if (view === "list") {
        for (const o of GROUP_OPTIONS) add(o.key !== (group ?? "none") && { id: `group-${o.key}`, title: o.key === "none" ? "Stop grouping Items" : `Group Items by ${o.label}`, icon: o.icon, keywords: "group by", run: () => selectGroup(o.key) });
        add(toggleGroups && { id: "collapse-groups", title: groupsAllShut ? "Expand all groups" : "Collapse all groups", icon: "layers", keys: K.collapseGroups, run: toggleGroups });
      }
      add({ id: "saved-views", title: savedViewsOpen ? "Hide saved views" : "Show saved views", icon: "bookmark", run: () => setSavedViewsOpen(!savedViewsOpen) });
      add(saveView && { id: "save-view", title: "Save view…", icon: "bookmark", keys: K.saveView, keywords: "saved filters", run: saveView });
      add(!!activeSavedId && { id: "saved-view-all", title: "Open saved view: All Items", icon: "bookmark", keys: K.savedViews, run: () => goSaved(null) });
      for (const v of resolved.savedViews) add(v.id !== activeSavedId && { id: `saved-view-${v.id}`, title: `Open saved view: ${v.name}`, icon: "bookmark", keys: K.savedViews, run: () => (setSavedViewsOpen(true), goSaved(v.id)) });
      add(!!pd && { id: "members", title: "Members…", icon: "users", keys: K.members, keywords: "people invite access", run: () => changeMenu("members") });
      add(!!pd && { id: "project-settings", title: "Project settings", icon: "settings", keywords: "rename description defaults", run: () => lifecycle.openSettings(pd!.id) });
      add(!!pd && { id: "project-activity", title: "Project activity", icon: "history", keywords: "history log changes who changed", run: () => lifecycle.openSettings(pd!.id, "activity") });
      add({ id: "share", title: "Share…", icon: "share-2", keys: K.share, run: () => changeMenu("share") });
      add(!!pd && { id: "copy-project-link", title: "Copy Project link", icon: "link", keywords: "url share", run: () => void copyAndNotify(projectUrl(pd!), "Copied the Project link") });
      // The view as a file, in each format that is on.
      for (const f of EXPORT_FORMATS) add({ id: `export-${f.id}`, title: `Export this view as ${f.label}`, icon: "file-output", keywords: `download file ${f.ext}`, run: () => exportView(f.id) });
      add({ id: "export-json-1.0", title: "Export Project as JSON 1.0, for older tools", icon: "file-output", keywords: "download file compatible version", run: () => exportProject("json", 0) });
    }
    add({ id: "import", title: "Import…", icon: "file-input", keywords: "file markdown trello csv new project", run: () => void navigate({ to: "/import" }) });
    add(signedIn && { id: "create-token", title: "Create API token…", icon: "key-round", keywords: "api token key access rest http integration script curl", run: () => void navigate({ to: "/account", search: { s: "tokens" } }) });
    add(section === "inbox" && inboxUnread > 0 && { id: "mark-all-read", title: "Mark all read", icon: "check-check", keys: K.markAllRead, keywords: "inbox notifications", run: () => inbox.markAllRead.mutate() });
    const goTo = (id: string, label: string, icon: PaletteCommand["icon"], keys: string[], to: "/inbox" | "/projects" | "/groups" | "/archive" | "/settings") => add(section !== to.slice(1) && { id, title: label, icon, keys, keywords: "open page", run: () => void navigate({ to }) });
    goTo("go-inbox", "Go to Inbox", "inbox", K.inbox, "/inbox");
    goTo("go-projects", "Go to Projects", "folder", K.projects, "/projects");
    goTo("go-groups", "Go to Project groups", "layers", K.groups, "/groups");
    goTo("go-archive", "Go to Archive", "archive", K.archive, "/archive");
    // The Trash is the Archive page's second tab: its own command, found by "trash", "deleted", "restore"
    add((section !== "archive" || location.tab !== "trash") && { id: "go-trash", title: "Go to Trash", icon: "trash-2", keywords: "deleted restore bin recover open page", run: () => void navigate({ to: "/archive", search: { tab: "trash" } }) });
    goTo("go-settings", "Go to Settings", "settings", K.settings, "/settings");
    add(signedIn && !(section === "account" && location.s === "activity") && { id: "go-my-activity", title: "Go to My activity", icon: "history", keywords: "history recent changes account", run: () => void navigate({ to: "/account", search: { s: "activity" } }) });
    // The guide is outside the app (shared/docs.ts): it opens beside the workspace.
    add({ id: "go-docs", title: "Open Docs", icon: "book-open", keys: K.docs, keywords: "open page help", run: openDocs });
    for (const p of sidebarOrder.projects) add(p.id !== projectId && { id: `project-${p.id}`, title: `Go to ${p.name}`, icon: "kanban", keywords: "project open", run: () => openResult.project(p.id) });
    add({ id: "sidebar", title: sidebarOpen ? "Hide sidebar" : "Show sidebar", icon: "panel-right", keys: K.sidebar, keywords: "toggle", run: () => setSidebarOpen(!sidebarOpen) });
    add(onBack && backTarget && { id: "back", title: `Back to ${backTarget.name}`, icon: "kanban", keys: K.backToProject, keywords: "last project return", run: onBack });
    add({ id: "mode", title: appearance.mode === "dark" ? "Switch to light mode" : "Switch to dark mode", icon: appearance.mode === "dark" ? "sun" : "moon", keys: K.mode, keywords: "theme appearance", run: toggleMode });
    add({ id: "undo", title: "Undo the last change", icon: "undo-2", keys: K.undo, run: undo });
    add({ id: "help", title: "Keyboard shortcuts", icon: "keyboard", keys: K.help, keywords: "help keys", run: () => setHelpOpen(true) });
    return out;
  };
  const searchSources = {
    groups: (groups.data ?? []).map((g) => ({ id: g.id, name: g.name, projects: g.projects })),
    projects: projectsOf(groups.data).map((p) => ({ id: p.id, name: p.name, icon: (p.icon ?? "kanban") as "kanban", color: projectIconColorVar(p.color), groupName: p.groupName })),
    items: navHits.hits.filter((h) => h.projectId).map(hitSource),
    inbox: navSearch.query.trim() ? navHits.hits.filter((h) => !h.projectId).map(hitSource) : (inboxPreview.data ?? []).filter((it) => !it.parentItemId).map((it) => ({ id: it.id, projectId: null, title: it.title, done: it.done })),
  };

  const sidebarSide = sidebarLeft ? "left" : "right";
  const projectBg = projectBackgroundProps(projectId ? project.data?.background : null);
  const minimalTheme = appearance.theme === "minimal";
  const sidebarToggle = <SidebarToggle open={sidebarOpen} onToggle={setSidebarOpen} side={sidebarSide} />;
  const accountMenu = (partner: React.ReactNode) => (
    <AccountMenu
      user={user ? { name: user.name, email: user.isAnonymous ? undefined : user.email, src: user.image ?? undefined, avatarColor: avatarColorVar(user.avatarColor) } : { name: "Guest" }}
      signedIn={signedIn}
      onLogout={logout}
      onLogin={() => navigate({ to: "/login", search: { next: hereNow() } })}
      onCreateAccount={signUpClosed ? undefined : () => navigate({ to: "/signup", search: { next: hereNow() } })}
      onOpenSettings={() => navigate({ to: "/settings", search: {} })}
      onOpenAccount={() => navigate({ to: "/account", search: {} })}
      accountLabel={user?.name}
      side={sidebarSide}
    >
      {partner}
    </AccountMenu>
  );
  // At the top of the sidebar, and in the page header while the sidebar is hidden
  const createMenu = (
    <CreateMenu
      side={sidebarSide}
      // New List needs a Project to add it to (and the right to change it); elsewhere it isn't offered.
      kinds={addList && !readonly ? undefined : ["item", "project", "group"]}
      onCreate={(kind) => {
        if (!vp.desktop) setOverlaySidebar(false);
        if (kind === "item") newItem();
        else if (kind === "project") lifecycle.openNewProject(project.data?.groupId);
        else if (kind === "group") lifecycle.openNewGroup();
        else if (kind === "list") addList?.();
      }}
    />
  );

  return (
    <ToastPortalProvider toast={toast ? <Toast key={toast.key} message={toast.message} icon={toast.icon} meta={toast.meta} actionLabel={toast.undo ? (toast.actionLabel ?? "Undo") : undefined} shortcutHint={toast.undo && !toast.standalone ? `${SHORTCUTS.modLabel} Z` : undefined} onAction={toast.undo} linkLabel={toast.link?.label} onLink={toast.link ? () => { dismiss(); toast.link!.onClick(); } : undefined} onDismiss={dismiss} duration={toast.busy || toast.sticky ? 0 : undefined} /> : null}>
    <div className="td-app" data-sidebar-side={sidebarLeft ? "left" : "right"}>
      {/* The first Tab stop: past the page header and toolbar to the current row */}
      <SkipLink target={() => contentEl} />
      {/* Quiet outcomes (same-list reorders) for screen readers: a bare polite live region (the Toast owns role="status"),
          which keeps announcing under a modal; the alternating no-break space makes an identical repeat a change. */}
      <span className="td-sr-only" aria-live="polite" data-announcer="">
        {announcement ? announcement.text + (announcement.key % 2 ? "\u00a0" : "") : null}
      </span>
      {guestReason && signedIn ? <GuestBar reason={guestReason} projectName={project.data?.name} signedIn /> : null}
      <div className="td-app-body">
        {/* A Project's background, for everyone who opens it: Minimal's page wears it, header
            and views; Rounded's page is its white surface, so there the sidebar wears it while the Project is open */}
        {(() => {
        const page = (
        <div key="page" className="td-app-page" {...(minimalTheme ? projectBg : null)}>
          <PageHeader
            title={title}
            titleKey={projectId ?? section}
            onTitleChange={projectId && canManageProject ? (name) => pm.updateProject.mutate({ id: projectId, name }) : undefined}
            onBack={onBack}
            backLabel={`Back to ${backTarget?.name ?? "Projects"}`}
            status={<ConnectionStatus online={save.online} pending={save.failed ? save.waiting : save.shownWaiting} syncing={save.online && save.slowSaving} lastSynced={save.lastSaved} failed={save.failed} transientPending={save.transientWaiting} storageError={save.storageError} onClearFailed={() => navigate({ to: "/settings", search: { s: "storage" } })} onSyncNow={save.retry} onOpenSettings={() => navigate({ to: "/settings", search: { s: "storage" } })} />}
            actionsRef={setProjectSlot}
            pending={barPending}
            // The sidebar is hidden (or a closed sheet): +, the account button and the toggle keep their corner of the window
            edge={sidebarOpen && vp.desktop ? null : accountMenu(sidebarToggle)}
            create={createMenu}
            sidebarSide={sidebarSide}
          >
            {!nav ? null : (
              <div className="td-app-subrow" data-pending={barPending ? "true" : undefined} inert={barPending} aria-hidden={barPending || undefined}>
                {nav}
              </div>
            )}
          </PageHeader>
        <main ref={setContentEl} id="content" className="td-app-content" data-readonly={readonly ? "true" : undefined}>
          {viewRows}
          {/* Dates render in the person's format: a change re-renders the screen (Settings, where it is made, stays put) */}
          <DeferItemOverlay.Provider value={picker.deferOverlay}>
            {/* A screen that loads on demand (Settings, Account, Import) waits here: the frame around it stays, where the
                whole window went blank for the moment its code took to arrive */}
            <Suspense fallback={null}>
              <Outlet key={section === "settings" ? section : conventions} />
            </Suspense>
          </DeferItemOverlay.Provider>
        </main>
        </div>
        );
        const sidebar = (
        <Sidebar
          key="sidebar"
          isGroupClosed={(id) => !!foldedSidebar["sidebar:" + id]}
          onGroupFold={foldSidebarGroup}
          background={minimalTheme ? null : (projectBg["data-project-bg"] ?? null)}
          top={
            <SidebarTop
              side={sidebarSide}
              create={createMenu}
              account={accountMenu(vp.desktop ? sidebarToggle : <SidebarClose onClose={() => setOverlaySidebar(false)} />)}
              search={
                <NavSearch
                  key={searchRun}
                  side={sidebarSide}
                  sources={searchSources}
                  status={navHits.status}
                  onChange={(query, open) => setNavSearch((cur) => (cur.query === query && cur.open === open ? cur : { query, open }))}
                  onSelect={(type, id, entity) => {
                    endSearchPeek();
                    if (type === "group") openResult.groups(id);
                    else if (type === "project") openResult.project(id);
                    else openResult.item({ id, projectId: type === "inbox" ? null : ((entity as { projectId?: string | null }).projectId ?? null) });
                    if (!vp.desktop) setSidebarOpen(false);
                  }}
                  onSeeAll={(q) => {
                    endSearchPeek();
                    void navigate({ to: "/search", search: { q } });
                    if (!vp.desktop) setSidebarOpen(false);
                  }}
                />
              }
            />
          }
          groups={sidebarGroups}
          // Its links wait while its Projects are on their way, so they don't move down when those arrive; a load that fails or waits for the network shows them. (Not yet asked for, the frame
          // before the request starts or after the sync layer set it aside, is still on its way.)
          navItems={groups.data || groups.isError || groups.fetchStatus === "paused" ? navItems : []}
          activeId={activeId}
          collapsed={!sidebarOpen}
          modal={!vp.desktop}
          onClose={() => setOverlaySidebar(false)}
          onAdd={(groupId) => {
            if (!vp.desktop) setOverlaySidebar(false);
            lifecycle.openNewProject(groupId);
          }}
          onNavAdd={(id) => {
            if (!vp.desktop) setOverlaySidebar(false);
            if (id === "projects") lifecycle.openNewProject(project.data?.groupId);
            else if (id === "groups") lifecycle.openNewGroup();
            else if (id === "inbox") capture();
          }}
          onIntent={(id) => prefetchProject(qc, id)}
          onItemDrop={section === "inbox" ? (target, itemId) => void inbox.fileTo(itemId, target) : undefined}
          order={sidebarOrder.order}
          onReorder={sidebarOrder.onReorder}
          onProjectMove={sidebarOrder.onProjectMove}
          canMoveProject={sidebarOrder.canMoveProject}
          onProjectRename={(id, name) => pm.updateProject.mutate({ id, name })}
          onProjectIconChange={(id, icon) => pm.updateProject.mutate({ id, icon })}
          onProjectColorChange={(id, color) => pm.updateProject.mutate({ id, color })}
          onProjectAction={(id, action) => {
            const p = sidebarGroups.flatMap((g) => g.projects).find((x) => x.id === id);
            if (action === "settings") lifecycle.openSettings(id);
            else if (action === "duplicate") {
              const src = (groups.data ?? []).flatMap((g) => g.projects).find((x) => x.id === id);
              if (src) pm.createProject.mutate({ id: newId(), groupId: src.groupId, name: `${src.name} (copy)`, copyFrom: src.id }, { onSuccess: () => notify({ message: `Duplicated “${src.name}” — Lists and settings, not the Items`, icon: "check" }) });
            } else if (action === "archive" || action === "delete") {
              removeProject({ id, name: p?.name ?? "the Project" }, action, () => projectId === id && void navigate({ to: "/projects" }));
            }
          }}
          onSelect={(id) => {
            if (id === "inbox" || id === "projects" || id === "groups") void navigate({ to: `/${id}` });
            else openFromSidebar(id);
            if (!vp.desktop) setSidebarOpen(false);
          }}
        />
        );
        // In the document in the order they are seen, so Tab reaches a left-docked sidebar before the page
        return sidebarLeft ? [sidebar, page] : [page, sidebar];
        })()}
      </div>
      <ShortcutHint hint={chordArmed ? null : hints.hint} />
      <ChordChip armed={chordArmed} />
      {picker.open && groups.data && <FirstAppearance starter={untouchedStarter(groups.data)} onClose={picker.dismiss} />}
      <TourHost groups={groups.data} inProject={!picker.deferOverlay && !!projectId && !readonly} />
      <LifecycleDialogs />
      {newItemAt ? <NewItemHost groups={sidebarOrder.groups} projectId={projectId} fromBoard={view === "board"} start={newItemAt} onClose={() => setNewItemAt(null)} /> : null}
      <ShortcutsDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
      <CommandPalette
        open={paletteOpen}
        items={paletteItems}
        commands={paletteCommands()}
        status={paletteHits.status}
        emptyHint="Type to find any Item in your Projects or Inbox, or > for commands"
        onQueryChange={setPaletteQuery}
        onClose={() => {
          setPaletteOpen(false);
          setPaletteQuery("");
        }}
        onSelect={(id, it) => openResult.item({ id, projectId: it.projectId ?? null })}
      />
    </div>
    </ToastPortalProvider>
  );
}
