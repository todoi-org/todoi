// InboxScreen — the account-level list that catches items without a project and every notification.
// One ListSection under the page header's name; "Mark all read" while anything is unread, then a quiet "All read". Rows carry
// no Status: a dot in front marks one unread and toggles it. Rows open the
// item overlay (`?item=`), file onto a project (overlay "Move to project…", or a drag onto the
// sidebar), reorder by drag, and take the list keyboard model. Spec: DESIGN.md › Notifications.
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";

import { type Item } from "../data/api";
import { newId, useCreateItem, useUpdateItem } from "../data/mutations";
import { fetchSnapshot, searchQuery } from "../data/queries";
import { useItemDnd } from "../design/board/useItemDnd";
import { Button } from "../design/core/Button";
import { EmptyState } from "../design/core/EmptyState";
import { Icon } from "../design/core/Icon";
import { FirstProjectChoices } from "../design/project/ProjectDialog";
import { useGroups } from "../data/queries";
import { useLifecycle } from "./lifecycle";
import { Popover } from "../design/core/Popover";
import { ProjectPicker } from "../design/core/ProjectPicker";
import { isTyping, SHORTCUTS, type ItemAction } from "../design/core/shortcuts";
import { ViewSkeleton } from "../design/core/Skeleton";
import { ListRow } from "../design/list/ListRow";
import { ListSection } from "../design/list/ListSection";
import { ListView } from "../design/list/ListView";
import { notifyFailure, useFeedback } from "./feedback";
import { INBOX_SCOPE, NO_LABELS, useInbox } from "./inbox";
import { ItemOverlayScreen } from "./ItemOverlayScreen";
import { useBlockedItems } from "./blocked";
import { avatarColorVar, placeAmongAll, rowsForList } from "./items";
import { useDraftItemIds } from "./drafts";
import { notificationKind } from "../design/core/notifications";
import { useToday } from "./today";
import { LoadFailed } from "./LoadFailed";
import { usePrefs } from "./prefs";
import { hitKey, useOpenResult } from "./search";
import "./screens.css";

/** What a notification's row links to: the key of the item it is about. */
const aboutOf = (it: Item): string | null => it.notification?.aboutKey ?? null;

/**
 * Notification "about" keys share one width, read by both themes as `--td-about-ch`: the widest key in ch of
 * the tabular key face (a digit or hyphen is 1ch; a capital counts 1.6ch, the width of W in Inter; anything else
 * 1.2ch), so the slot is never narrower than the widest key. Rows without a key keep that slot free so Created dates
 * hold one column; 0 when no row has a key. CSS only: no measuring, font or theme re-runs.
 */
function aboutKeyCh(aboutKeys: ReadonlyArray<string | null | undefined>): number {
  const width = (key: string) => [...key].reduce((n, c) => n + (/[0-9-]/.test(c) ? 1 : /[A-Z]/.test(c) ? 1.6 : 1.2), 0);
  return Math.ceil(10 * Math.max(0, ...aboutKeys.map((k) => (k ? width(k) : 0)))) / 10;
}

export function InboxScreen() {
  const { items, container, actions, picker, markAllRead } = useInbox();
  const drafts = useDraftItemIds();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const search = useSearch({ from: "/app/inbox" });
  const createItem = useCreateItem(INBOX_SCOPE);
  const updateItem = useUpdateItem(INBOX_SCOPE);
  const openResult = useOpenResult();
  const notify = useFeedback((s) => s.notify);
  const showCompleted = usePrefs((s) => s.showCompleted);
  const today = useToday();
  // An account with no Project at all (one made without the starter workspace) starts here: point at New Project.
  const groups = useGroups();
  const noProjects = !!groups.data && groups.data.every((g) => g.projects.length === 0);
  const openNewProject = useLifecycle((s) => s.openNewProject);
  // Inbox capture parses dates and priority only: labels, people and lists belong to a project.
  const inboxQuickAdd = useMemo(() => ({ dates: actions.quickAdd.dates }), [actions.quickAdd.dates]);
  const root = useRef<HTMLDivElement | null>(null);
  const dnd = useItemDnd(root, { listSelector: ".td-list-section", itemSelector: ".td-list-row[data-drag-id]", cardsSelector: ".td-list-section-body", rows: true, onDrop: (id, t) => actions.move(id, { ...t, position: placeAmongAll(items.data ?? [], t.listId, rows, id, t.position) }) });
  // Done items stay out of sight when Settings › Show closed Items is off (subitems stay with their parent).
  const data = useMemo(() => (showCompleted ? items.data : items.data?.filter((it) => !it.done || it.parentItemId)), [items.data, showCompleted]);
  // From every Inbox row, the hidden completed ones too: a done blocker no longer blocks
  const blocked = useBlockedItems(items.data, "");
  const aboutCh = useMemo(() => aboutKeyCh((data ?? []).map((it) => aboutOf(it))), [data]);
  const markRead = (it: Item) => {
    if (it.unread) updateItem.mutate({ id: it.id, unread: false, quiet: true });
  };
  // Opened with C: that item's comment field takes focus (this visit only; never in the link).
  const [commentFor, setCommentFor] = useState<string | null>(null);
  const open = (id: string, edit?: boolean | "comment") => {
    setCommentFor(edit === "comment" ? id : null);
    void navigate({ to: "/inbox", search: { item: id, ...(edit === true ? { edit: true } : {}) } });
  };
  const close = () => void navigate({ to: "/inbox", search: {} });
  // A keyboard press on Mark all read: "All read" takes the focus when it replaces the button
  const readAllFocus = useRef(false);
  const allReadRef = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    if (!readAllFocus.current || !allReadRef.current) return;
    readAllFocus.current = false;
    allReadRef.current.focus();
  });
  // The M key on a row: "Move to project…" at that row (the overlay's picker, without opening the item).
  const [filing, setFiling] = useState<string | null>(null);
  const filingAnchor = useRef<HTMLElement | null>(null);

  // Opening an item reads it — once per item, so a failed request doesn't retry in a loop.
  const opened = search.item ? items.data?.find((it) => it.id === search.item) : undefined;
  const readId = opened?.unread ? opened.id : null;
  const tried = useRef(new Set<string>());
  const { mutate: patchItem } = updateItem;
  useEffect(() => {
    if (!readId || tried.current.has(readId)) return;
    tried.current.add(readId);
    patchItem({ id: readId, unread: false, quiet: true });
  }, [readId, patchItem, tried]);
  // "Create › Item" lands here with `capture`: open the quick-add field once the list is up.
  const loaded = !!items.data;
  useEffect(() => {
    if (!search.capture || !loaded) return;
    root.current?.querySelector<HTMLButtonElement>("[data-add-item]")?.click();
    void navigate({ to: "/inbox", search: (s) => ({ ...s, capture: undefined }), replace: true });
  }, [search.capture, loaded, navigate]);

  /** A notification's key opens the item it is about — wherever it lives, if the viewer can still open it. */
  const openAbout = async (it: Item) => {
    const n = it.notification;
    if (!n?.aboutKey) return;
    markRead(it);
    try {
      const hits = await fetchSnapshot(qc, searchQuery(n.aboutKey));
      const hit = hits.find((h) => h.id === n.aboutItemId) ?? hits.find((h) => hitKey(h)?.toUpperCase() === n.aboutKey!.toUpperCase());
      if (hit) openResult.item(hit);
      else notify({ message: `${n.aboutKey} isn't available to you anymore`, icon: "circle-alert" });
    } catch (err) {
      notifyFailure(err);
    }
  };

  /** The notification overlay's lead button: the Item it is about */
  const aboutAction = (it: Item) => {
    const n = it.notification;
    if (n?.aboutKey) return { label: `Open ${n.aboutKey}`, onOpen: () => void openAbout(it) };
    return undefined;
  };

  if (items.isError) return <LoadFailed what="the Inbox" error={items.error} onRetry={() => void items.refetch()} />;
  if (!items.data || !data) return <ViewSkeleton view="inbox" />;
  const byId = (id: string) => data.find((x) => x.id === id);
  const listId = data[0]?.listId;
  const rows = listId ? rowsForList(data, listId, { prefix: "", labels: [], people: [], withCreated: true, today, drafts }) : [];
  const unread = data.some((it) => it.unread);
  const onItemKey = (id: string, action: ItemAction) => {
    if (action === "edit" || action === "comment") open(id, action === "edit" ? true : "comment");
    else actions.onItemKey(id, action);
  };
  // R marks the focused row read or unread, shift+R everything read; M files the focused row into a project.
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const t = e.target as HTMLElement;
    if (isTyping(t)) return;
    const row = t.closest<HTMLElement>(".td-list-row[data-drag-id]");
    const it = row?.dataset.dragId && !row.dataset.dragId.includes("/") ? byId(row.dataset.dragId) : undefined;
    const read = SHORTCUTS.inboxKey(e);
    if (read === "read-all") {
      e.preventDefault();
      if (unread) markAllRead.mutate();
    } else if (read && it) {
      e.preventDefault();
      updateItem.mutate({ id: it.id, unread: !it.unread, quiet: true });
    } else if (it && row && SHORTCUTS.itemQuickEdit(e) === "list") {
      e.preventDefault();
      filingAnchor.current = row;
      setFiling(it.id);
    } else if (it && SHORTCUTS.itemQuickEdit(e)) {
      // Labels, Dates and Assignees belong to a Project: say so, and keep the letters that follow from running as shortcuts
      e.preventDefault();
      notify({ message: "File this Item first", icon: "circle-alert" });
    }
  };
  return (
    <>
      <ListView ref={root} className="td-inbox" style={{ "--td-about-ch": aboutCh } as CSSProperties} showAddList={false} onItemKey={onItemKey} onMoveItem={actions.onMoveItemKey} onKeyDown={onKey} rootProps={{ ...dnd.rootProps, "data-td-item-hint": "inbox-focus" }}>
        <h1 className="td-sr-only">Inbox</h1>
        <ListSection
          listId={listId}
          name="Inbox"
          showName={false}
          menu={false}
          collapsible={false}
          addVisible
          actions={
            unread ? (
              <Button
                variant="ghost"
                icon="check-check"
                className="td-inbox-readall"
                onClick={(e) => {
                  // The button gives way to "All read": keep keyboard focus on the header instead of losing it to the page
                  if (e.currentTarget.matches(":focus-visible")) readAllFocus.current = true;
                  markAllRead.mutate();
                }}
              >
                Mark all read
              </Button>
            ) : rows.length ? (
              <span ref={allReadRef} className="td-inbox-allread" tabIndex={-1}>
                <Icon name="check-check" size={14} />
                All read
              </span>
            ) : null
          }
          quickAdd={inboxQuickAdd}
          onAddItem={(title, parsed, position) => createItem.mutate({ id: newId(), title, position, priority: actions.priorityOf(parsed), dueDate: parsed.due ?? undefined })}
        >
          {rows.length ? (
            rows.map((r) => {
              const it = byId(r.id);
              const about = it ? aboutOf(it) : null;
              const sender = it?.notificationFrom;
              const kind = it?.notification ? notificationKind(it.notification.kind) : null;
              return (
                <ListRow
                  key={r.id}
                  dragId={r.id}
                  grip
                  title={r.title}
                  lead="read"
                  onToggleRead={() => updateItem.mutate({ id: r.id, unread: !r.unread, quiet: true })}
                  due={r.due}
                  dueState={r.dueState}
                  blocked={blocked.get(r.id)}
                  priority={r.priority}
                  attachments={r.attachments}
                  draft={r.draft}
                  created={r.created}
                  unread={r.unread}
                  from={sender ? { name: sender.name, src: sender.image ?? undefined, color: avatarColorVar(sender.avatarColor) } : kind ? { icon: kind.icon, label: kind.label } : undefined}
                  about={about && it ? { key: about, onOpen: () => void openAbout(it) } : undefined}
                  onClick={() => open(r.id)}
                  subitems={r.subitems.map((s) => ({ title: s.title, dragId: `${r.id}/${s.id}` }))}
                />
              );
            })
          ) : (
            noProjects ? (
              <EmptyState surface="card" icon="folder" title="Start your first Project" hint="Pick how it starts; you name it next. Your Inbox catches anything without a Project meanwhile." secondary={{ label: "Import from a file", onClick: () => void navigate({ to: "/import" }) }}>
                <FirstProjectChoices onPick={(t) => openNewProject(undefined, t)} />
              </EmptyState>
            ) : (
              <EmptyState surface="card" compact icon="inbox" title="Your Inbox is empty" hint="Capture anything here. When it has a home, open it and choose Move to Project, or drag it onto a Project in the sidebar." />
            )
          )}
        </ListSection>
      </ListView>
      {search.item ? <ItemOverlayScreen key={search.item} projectId={null} project={container} items={items.data} labels={NO_LABELS} itemId={search.item} editTitle={search.edit} focusComment={commentFor === search.item} onClose={close} onOpen={open} about={opened ? aboutAction(opened) : undefined} /> : null}
      {filing ? (
        <Popover open anchorRef={filingAnchor} onOpenChange={(o) => !o && setFiling(null)} tier="detached" placement="bottom-start" width={280} role="dialog" aria-label="Move to Project">
          <ProjectPicker
            projects={picker.projects}
            loadLists={picker.loadLists}
            action="move"
            onPick={(proj, list) => {
              setFiling(null);
              // The filed row leaves the Inbox: hand focus to the row now in its place, so J carries on from there
              const rowsNow = [...(root.current?.querySelectorAll<HTMLElement>(".td-list-row[data-drag-id]") ?? [])];
              const at = rowsNow.findIndex((r) => r.dataset.dragId === filing);
              const hadFocus = at >= 0 && (rowsNow[at]!.contains(document.activeElement) || document.activeElement === document.body || !!document.activeElement?.closest("[role=dialog]"));
              void actions.transfer([filing], proj, list, false).then(() => {
                if (!hadFocus) return;
                requestAnimationFrame(() => requestAnimationFrame(() => {
                  const fresh = [...(root.current?.querySelectorAll<HTMLElement>(".td-list-row[data-drag-id]") ?? [])];
                  fresh[Math.max(0, Math.min(at, fresh.length - 1))]?.focus();
                }));
              });
            }}
          />
        </Popover>
      ) : null}
    </>
  );
}
