// Native HTML5 drag-and-drop for items across lists (board columns and list sections), with the
// spec's quiet cues: the source dims (td-drag-src), a 2px action-blue line marks the slot
// (td-drop-before / td-drop-after on the card or row under the pointer, td-drop-end on an empty tail), and a list other
// than the card's own is ringed (is-drop-target). Cues change only where the slot does: on the Board
// the slot opens a little room, and clearing it before measuring would move the cards (and clamp a column scrolled to
// its end) on every dragover.
// With `onDropSubitem` (List view) a subitem row drags too: between the rows of an item's subitems it
// reorders or moves there, and over another item's row it rings that row (td-drop-into) and moves under it. With
// `onPromoteSubitem` too, a subitem held at the top edge of an item's row (the bottom edge of one without subitems, or
// the List's own space around its rows) gets the slot line between items instead, and drops there as an item.
// With `groups` (the grouped List view) a row drops on a whole group section instead: no slot line, the host draws
// the cue it reports (accept ring, or a refusal with its reason) and a drop changes the grouped field.
// Held near a column's top or bottom (its heading and footer included), a dragged card scrolls the column (dragAutoScroll).
// With `rows` (every List view) a row goes with the pointer as a card, every height in the view means a place, also in the
// margin its grip hangs in and between two Lists, and a drop slides in (list/rowDrag).
// The touch layer (useTouchDrag) reuses the same cue logic through `cueAt`. Spec: DESIGN.md › Drag & drop, Group by.
import { useEffect, useMemo, useRef, type DragEvent, type RefObject } from "react";

import { isReadOnly } from "../auth/GuestBar";
import { carryRow, landRow, type RowLanding } from "../list/rowDrag";
import { ITEM_DRAG_TYPE } from "../navigation/Sidebar";
import { createEdgeScroll } from "./dragAutoScroll";

export interface DropTarget {
  listId: string;
  /** Index among the destination's top-level items on the page, without the one that is dropped; AT_END is past them all */
  position: number;
}
export const AT_END = Number.MAX_SAFE_INTEGER;

/** Where a dragged subitem lands: under `parentId`, at `index` among its subitems (null: at the end) */
export interface SubitemTarget {
  parentId: string;
  index: number | null;
}
/** Where a row lands in the grouped List view: a group section, which takes it (ok) or refuses with a reason */
export interface GroupTarget {
  groupId: string;
  fromGroupId: string | null;
  ok: boolean;
  reason?: string | null;
}
export type AnyDropTarget = DropTarget | SubitemTarget | GroupTarget;
export const isSubitemTarget = (t: AnyDropTarget): t is SubitemTarget => "parentId" in t;
export const isGroupTarget = (t: AnyDropTarget): t is GroupTarget => "groupId" in t;

/** Group mode (grouped List view): rows drop on group sections (data-group-id), never between rows */
export interface GroupDndOptions {
  /** Selector of a group section (carries data-group-id) */
  selector: string;
  /** Does the group take the item? A refusal with a null reason is silent */
  canDrop: (itemId: string, fromGroupId: string | null, toGroupId: string) => { ok: boolean; reason?: string | null };
  onDrop: (itemId: string, fromGroupId: string | null, toGroupId: string) => void;
  /** The group under the dragged row and its verdict; null when there is none. The host draws it (ListGroups `drop`) */
  onCue: (cue: { groupId: string; state: "accept" | "refuse"; note?: string } | null) => void;
  /** The drag of Item `id` ended over a group that refuses: its reason, to show and announce */
  onRefuse?: (reason: string, id: string) => void;
}

export interface ItemDndOptions {
  /** Selector of a draggable item inside the view (carries data-drag-id) @default "[data-drag-id]" */
  itemSelector?: string;
  /** Selector of a list container (carries data-list-id) */
  listSelector: string;
  /** Selector of the container holding a list's items (an empty list's end cue lives here) */
  cardsSelector: string;
  onDrop: (itemId: string, target: DropTarget) => void;
  /** Makes subitem rows (ids "parentId/subId") draggable; called with the subitem's own id */
  onDropSubitem?: (subitemId: string, target: SubitemTarget) => void;
  /** With onDropSubitem: a subitem dropped between items becomes an item there; called with the subitem's own id */
  onPromoteSubitem?: (subitemId: string, target: DropTarget) => void;
  /** Group mode: replaces the list / slot targets (onDrop is then unused) */
  groups?: GroupDndOptions;
  /** The Items are rows of a List view: carried as a card, dropped by height alone, and sliding into place */
  rows?: boolean;
  /** With rows: the view sorts them, so another List takes the row as a whole and its own List has no place for it */
  sorted?: boolean;
}

export interface ItemDnd {
  /** Spread onto the view root */
  rootProps: {
    onDragStart: (e: DragEvent) => void;
    onDragEnter: (e: DragEvent) => void;
    onDragOver: (e: DragEvent) => void;
    onDragLeave: (e: DragEvent) => void;
    onDrop: (e: DragEvent) => void;
    onDragEnd: () => void;
  };
  /** Paint the slot cue for a point and return the target it means (null off any list). `source` is the lifted element
   * (the touch layer; native drags remember it from dragstart) */
  cueAt: (x: number, y: number, draggingId: string | null, source?: Element | null) => AnyDropTarget | null;
  /** Commit a drop the touch layer resolved through cueAt */
  drop: (draggingId: string, target: AnyDropTarget) => void;
  /** Clear every cue and the dimmed source */
  end: () => void;
}

/** Marks a drag this view started: dragover and drop without it come from elsewhere (text or a link from another app) */
const CARD_DRAG_TYPE = "application/x-todoi-card-drag";
const isOwnDrag = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes(CARD_DRAG_TYPE);

const CUE_CLASSES = ["td-drop-before", "td-drop-after", "td-drop-end", "td-drop-into", "td-drop-list", "is-drop-target"];
const CUE_SELECTOR = CUE_CLASSES.map((c) => "." + c).join(",");
const isSubitem = (id: string | null) => !id || id.includes("/");

export function clearCues(root: HTMLElement) {
  root.querySelectorAll(CUE_SELECTOR).forEach((n) => n.classList.remove(...CUE_CLASSES));
}

/** Leave exactly these cues (element, class) under root, touching only those that change */
function setCues(root: HTMLElement, cues: ReadonlyArray<readonly [Element, string]>) {
  const wanted = (el: Element, c: string) => cues.some(([e, k]) => e === el && k === c);
  root.querySelectorAll(CUE_SELECTOR).forEach((n) => CUE_CLASSES.forEach((c) => { if (n.classList.contains(c) && !wanted(n, c)) n.classList.remove(c); }));
  for (const [el, c] of cues) if (!el.classList.contains(c)) el.classList.add(c);
}

/** A card's place among all of a long list's, which draws only those near the screen: VirtualRows' data-index, on the card
 * itself or on what holds a List view row and its subitems */
const indexIn = (el: Element | null | undefined) => {
  const index = el?.closest<HTMLElement>("[data-index]")?.dataset.index;
  return index === undefined ? undefined : Number(index);
};
/** Where a dragged card sat in a long list */
interface FromSlot {
  listId: string | null;
  index: number;
}
const slotOf = (el: Element | null | undefined, listSelector: string): FromSlot | null => {
  const index = indexIn(el);
  return el && index !== undefined ? { listId: el.closest(listSelector)?.getAttribute("data-list-id") ?? null, index } : null;
};

type Selectors = Required<Pick<ItemDndOptions, "itemSelector" | "listSelector" | "cardsSelector">> & Pick<ItemDndOptions, "rows" | "sorted">;

/** How far above or below a List a row still means it: over the space between two Lists, which belongs to the nearer one */
const LIST_REACH = 40;

/** The List (or group) section at a point. Rows (`rows`) go by height alone, so a drag straight down from a grip, in the
 * margin beside the Lists, finds them all. */
function sectionAt(root: HTMLElement, x: number, y: number, selector: string, rows?: boolean): HTMLElement | null {
  const el = document.elementFromPoint(x, y);
  if (!el || !root.contains(el)) return null;
  const hit = el.closest<HTMLElement>(selector);
  if (hit || !rows) return hit;
  let near: HTMLElement | null = null;
  let least = LIST_REACH;
  for (const list of root.querySelectorAll<HTMLElement>(selector)) {
    const r = list.getBoundingClientRect();
    const away = Math.max(r.top - y, y - r.bottom, 0);
    if (away < least) [near, least] = [list, away];
  }
  return near;
}

/** Resolve the drop target under a point and paint the cue. */
function resolve(root: HTMLElement, x: number, y: number, o: Selectors, draggingId: string | null, from: FromSlot | null): DropTarget | null {
  const list = sectionAt(root, x, y, o.listSelector, o.rows);
  const listId = list?.getAttribute("data-list-id") ?? null;
  if (!list || !listId) {
    clearCues(root);
    return null;
  }
  // Another list than the card's own is ringed as well (the card is drawn in its own; a long list's may be scrolled away)
  const own = (from?.listId ?? null) === listId || (!!draggingId && !!list.querySelector(`[data-drag-id="${CSS.escape(draggingId)}"]`));
  const cue = (target: Element | null | undefined, c: string) => setCues(root, [...(target ? [[target, c] as const] : []), ...(own ? [] : [[list, "is-drop-target"] as const])]);
  const all = [...list.querySelectorAll<HTMLElement>(o.itemSelector)].filter((c) => !isSubitem(c.getAttribute("data-drag-id")));
  const cards = all.filter((c) => c.getAttribute("data-drag-id") !== draggingId);
  // Where a List view row stands now: no line there, since a drop would change nothing
  const held = !o.rows ? -1 : from?.listId === listId ? from.index : all.findIndex((c) => c.getAttribute("data-drag-id") === draggingId);
  const stay = () => {
    clearCues(root);
    return null;
  };
  if (o.rows && (o.sorted || list.querySelector('[data-collapsed="true"]'))) {
    // No place in it shows: the List takes the row at its end, but its own leaves it where it is
    if (own && !isSubitem(draggingId)) return stay();
    setCues(root, [[list, "td-drop-list"]]);
    return { listId, position: AT_END };
  }
  // A long list draws only the cards near the screen, each with its index among all of them: the slot counts from
  // that index (less one past the dragged card's own place in the same list), not from the cards drawn.
  const indexOf = (i: number) => {
    const k = indexIn(cards[i]);
    if (k === undefined) return i;
    return from && from.listId === listId && from.index < k ? k - 1 : k;
  };
  for (let i = 0; i < cards.length; i++) {
    const r = cards[i]!.getBoundingClientRect();
    if (y < r.top + r.height / 2) {
      if (indexOf(i) === held) return stay();
      cue(cards[i], "td-drop-before");
      return { listId, position: indexOf(i) };
    }
  }
  const last = cards[cards.length - 1];
  const end = last ? indexOf(cards.length - 1) + 1 : 0;
  if (end === held) return stay();
  // After a List row's subitems, not between the row and them: the line goes under its last subitem row
  const lastId = last?.getAttribute("data-drag-id");
  const tail = lastId ? [...(last!.closest(".td-list-row-group")?.querySelectorAll<HTMLElement>(`[data-drag-id^="${CSS.escape(lastId)}/"]`) ?? [])].pop() : undefined;
  if (last) cue(tail ?? last, "td-drop-after");
  else cue(list.querySelector(o.cardsSelector), "td-drop-end");
  return { listId, position: end };
}

/** How far into an item's row from its top (or its bottom, without subitems under it) a dragged subitem means "between items" */
const edgeBand = (height: number) => Math.max(8, Math.min(14, height * 0.3));

/**
 * A dragged subitem: between another item's subitems (or its own), or onto another item's row. With `promote` (the
 * List's selectors), also between items: at a row's edge, or on the List's own space around its rows.
 */
function resolveSubitem(root: HTMLElement, x: number, y: number, itemSelector: string, draggingId: string, promote: Selectors | null): SubitemTarget | DropTarget | null {
  const [fromParent, subId] = draggingId.split("/") as [string, string];
  const el = document.elementFromPoint(x, y);
  const row = el?.closest<HTMLElement>(itemSelector);
  clearCues(root);
  const rowId = row && root.contains(row) ? row.getAttribute("data-drag-id") : null;
  // Off every row but in a List (its heading, its Add Item row, the space below): an item at that place
  if (!row || !rowId) return promote && (promote.rows || el?.closest(promote.listSelector)) ? resolve(root, x, y, promote, draggingId, null) : null;
  if (promote && !isSubitem(rowId)) {
    const r = row.getBoundingClientRect();
    const band = edgeBand(r.height);
    // The slot before this item, or after it when no subitems hang under it: the List's own slot cue and place
    const hasSubs = !!row.parentElement?.querySelector(`[data-drag-id^="${CSS.escape(rowId)}/"]`);
    if (y < r.top + band) return resolve(root, x, r.top + 1, promote, draggingId, null);
    if (!hasSubs && y > r.bottom - band) return resolve(root, x, r.bottom - 1, promote, draggingId, null);
  }
  if (isSubitem(rowId)) {
    const parentId = rowId.split("/")[0]!;
    const subs = [...root.querySelectorAll<HTMLElement>(itemSelector)].filter((r) => r.getAttribute("data-drag-id")?.startsWith(parentId + "/"));
    const at = subs.indexOf(row);
    const r = row.getBoundingClientRect();
    const after = y >= r.top + r.height / 2;
    const index = at + (after ? 1 : 0);
    const from = parentId === fromParent ? subs.findIndex((s) => s.getAttribute("data-drag-id") === draggingId) : -1;
    if (from >= 0 && (index === from || index === from + 1)) return null;
    row.classList.add(after ? "td-drop-after" : "td-drop-before");
    // Counted without the dragged subitem
    return { parentId, index: from >= 0 && index > from ? index - 1 : index };
  }
  if (rowId === fromParent || rowId === subId) return null;
  row.classList.add("td-drop-into");
  return { parentId: rowId, index: null };
}

/**
 * Bind to the view root. Cards and rows only need `draggable` + `data-drag-id`
 * (ItemCard / ListRow set both from `dragId`); subitems (ids with "/") drag only with `onDropSubitem`.
 */
export function useItemDnd(rootRef: RefObject<HTMLElement | null>, { itemSelector = "[data-drag-id]", listSelector, cardsSelector, onDrop, onDropSubitem, onPromoteSubitem, groups, rows, sorted }: ItemDndOptions): ItemDnd {
  const draggingId = useRef<string | null>(null);
  // The native drag's card in a long list (the touch layer hands its card to cueAt)
  const fromSlot = useRef<FromSlot | null>(null);
  const latestDrop = useRef(onDrop);
  const latestSubDrop = useRef(onDropSubitem);
  const latestPromote = useRef(onPromoteSubitem);
  const latestGroups = useRef(groups);
  // Group mode: the group the row was lifted from, and the last target reported to the host
  const fromGroup = useRef<string | null>(null);
  const lastGroup = useRef<GroupTarget | null>(null);
  useEffect(() => {
    latestDrop.current = onDrop;
    latestSubDrop.current = onDropSubitem;
    latestPromote.current = onPromoteSubitem;
    latestGroups.current = groups;
  });
  const subitems = !!onDropSubitem;
  const promotes = subitems && !!onPromoteSubitem;
  const groupSelector = groups?.selector ?? null;
  // With rows: the card in the hand, and the row that was let go last
  const carried = useRef<HTMLElement | null>(null);
  const landing = useRef<RowLanding | null>(null);
  // Where the pointer last was outside a drag, which Chrome goes on hovering after the drop (coverView)
  const pointer = useRef({ x: 0, y: 0 });
  useEffect(() => {
    if (!rows) return;
    const onMove = (e: PointerEvent) => {
      pointer.current = { x: e.clientX, y: e.clientY };
    };
    document.addEventListener("pointermove", onMove, { capture: true, passive: true });
    return () => document.removeEventListener("pointermove", onMove, true);
  }, [rows]);
  const dnd = useMemo<ItemDnd>(() => {
    const opts = { itemSelector, listSelector, cardsSelector, rows, sorted };
    const groupCue = (t: GroupTarget | null) => {
      const prev = lastGroup.current;
      lastGroup.current = t;
      if (prev?.groupId !== t?.groupId || prev?.ok !== t?.ok) latestGroups.current?.onCue(t ? { groupId: t.groupId, state: t.ok ? "accept" : "refuse", note: t.reason ?? undefined } : null);
    };
    /** The group section under a point and whether it takes the row (another group only; a silent refusal is no target) */
    const resolveGroup = (root: HTMLElement, x: number, y: number, id: string, source?: Element | null): GroupTarget | null => {
      const g = latestGroups.current;
      if (!g || !groupSelector) return null;
      if (source?.isConnected) fromGroup.current = source.closest(groupSelector)?.getAttribute("data-group-id") ?? null;
      const from = fromGroup.current;
      const to = sectionAt(root, x, y, groupSelector, rows)?.getAttribute("data-group-id") ?? null;
      let t: GroupTarget | null = null;
      if (to && to !== from) {
        const v = g.canDrop(id, from, to);
        if (v.ok) t = { groupId: to, fromGroupId: from, ok: true };
        else if (v.reason) t = { groupId: to, fromGroupId: from, ok: false, reason: v.reason };
      }
      groupCue(t);
      return t;
    };
    const cueAt = (x: number, y: number, id: string | null, source?: Element | null): AnyDropTarget | null => {
      const root = rootRef.current;
      if (!root) return null;
      if (groupSelector) return id && !isSubitem(id) ? resolveGroup(root, x, y, id, source) : null;
      // A long list stops drawing the touched card once it is scrolled away: then its place is the one it had until then
      if (source?.isConnected) fromSlot.current = slotOf(source, listSelector);
      return id && isSubitem(id) ? (subitems ? resolveSubitem(root, x, y, itemSelector, id, promotes ? opts : null) : null) : resolve(root, x, y, opts, id, fromSlot.current);
    };
    const drop = (id: string, t: AnyDropTarget) => {
      if (isGroupTarget(t)) {
        if (t.ok) latestGroups.current?.onDrop(id, t.fromGroupId, t.groupId);
        else if (t.reason) latestGroups.current?.onRefuse?.(t.reason, id);
      } else if (isSubitemTarget(t)) latestSubDrop.current?.(id.split("/")[1]!, t);
      else if (isSubitem(id)) latestPromote.current?.(id.split("/")[1]!, t);
      else latestDrop.current(id, t);
    };
    const edges = createEdgeScroll({ lists: { listSelector, cardsSelector } });
    /** Takes the drag's marks off the page */
    const settle = () => {
      groupCue(null);
      const root = rootRef.current;
      if (!root) return;
      clearCues(root);
      root.querySelectorAll(".td-drag-src").forEach((n) => n.classList.remove("td-drag-src"));
    };
    /** The hand is empty again */
    const letGo = () => {
      edges.stop();
      carried.current?.remove();
      carried.current = null;
      draggingId.current = null;
      fromSlot.current = null;
      fromGroup.current = null;
    };
    const end = () => {
      letGo();
      landing.current?.finish();
      landing.current = null;
      settle();
    };
    /** The drag ended: clear it, and say why when it ended over a group that refuses (no drop event fires there) */
    const finish = () => {
      const refused = lastGroup.current && !lastGroup.current.ok ? lastGroup.current.reason : null;
      const id = draggingId.current;
      end();
      if (refused && id) latestGroups.current?.onRefuse?.(refused, id);
    };
    /** A drag from elsewhere arrived while one of ours still looks on: ours ended unseen (below), so forget it */
    const foreign = (e: DragEvent) => {
      if (isOwnDrag(e)) return false;
      if (draggingId.current) end();
      return true;
    };
    const rootProps: ItemDnd["rootProps"] = {
      onDragStart: (e) => {
        const el = (e.target as HTMLElement).closest<HTMLElement>(itemSelector);
        const id = el?.getAttribute("data-drag-id") ?? null;
        if (!el || !id || (isSubitem(id) && !subitems)) return;
        if (isReadOnly(el)) {
          e.preventDefault();
          return;
        }
        // The one before may still be landing
        end();
        draggingId.current = id;
        fromSlot.current = slotOf(el, listSelector);
        if (groupSelector) fromGroup.current = el.closest(groupSelector)?.getAttribute("data-group-id") ?? null;
        e.dataTransfer.effectAllowed = "move";
        // A subitem is not an item the sidebar can file
        if (!isSubitem(id)) e.dataTransfer.setData(ITEM_DRAG_TYPE, id);
        e.dataTransfer.setData("text/plain", id);
        e.dataTransfer.setData(CARD_DRAG_TYPE, "");
        if (rows) carried.current = carryRow(e, el);
        // A card that leaves the page mid-drag (sync moved it to another List) gets its dragend, if the browser sends
        // one, on the detached card, out of the view's reach: it ends the drag from there. Chrome sends none; then the
        // next drag from elsewhere does (foreign).
        el.addEventListener("dragend", () => { if (!el.isConnected && draggingId.current === id) finish(); }, { once: true });
        // After the browser has taken its drag image.
        setTimeout(() => {
          if (draggingId.current === id) el.classList.add("td-drag-src");
        }, 0);
      },
      // Entering another element, Chrome answers that update with dragenter alone (its dragover waits for the next one):
      // an element whose dragenter is not cancelled takes no drop. The opening slot moves the cards, so a resting
      // pointer enters a new element right after the cue changes, and a release then was lost.
      onDragEnter: (e) => {
        const id = draggingId.current;
        if (!id || !isOwnDrag(e)) return;
        if (groupSelector) {
          const t = cueAt(e.clientX, e.clientY, id);
          if (!(t && isGroupTarget(t) && t.ok)) return;
        }
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
      },
      onDragOver: (e) => {
        const id = draggingId.current;
        if (!id || foreign(e)) return;
        // The slot cue follows the cards as they scroll under a resting pointer.
        edges.move(e.clientX, e.clientY, e.currentTarget as HTMLElement, (x, y) => cueAt(x, y, id));
        const t = cueAt(e.clientX, e.clientY, id);
        // Group mode: only a group that takes the row is a drop target; over the others the browser shows not-allowed
        if (groupSelector && !(t && isGroupTarget(t) && t.ok)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
      },
      onDragLeave: (e) => {
        if (rootRef.current && !rootRef.current.contains(e.relatedTarget as Node | null)) {
          // A browser that leaves relatedTarget empty on dragleave (Safari) would stop the scroll at every card it
          // passes: the scroll stops only once the point is off the view.
          const r = rootRef.current.getBoundingClientRect();
          if (e.relatedTarget || e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) edges.stop();
          clearCues(rootRef.current);
          groupCue(null);
        }
      },
      onDrop: (e) => {
        const id = draggingId.current;
        if (!id || foreign(e)) return;
        e.preventDefault();
        const t = cueAt(e.clientX, e.clientY, id);
        if (!rows || !t) {
          end();
          if (t) drop(id, t);
          return;
        }
        // The marks stay until the row has its new place on the page (landRow)
        letGo();
        landing.current = landRow(e.currentTarget as HTMLElement, { id, y: e.clientY, spot: pointer.current, listSelector, settle, drop: () => drop(id, t) });
      },
      // After a drop the row is landing, and the drag is already over
      onDragEnd: () => {
        if (draggingId.current) finish();
      },
    };
    // `dnd` keeps one identity per binding: screens' effects depend on it (useTouchItemDrag)
    return { rootProps, cueAt, drop, end };
  }, [rootRef, itemSelector, listSelector, cardsSelector, subitems, promotes, groupSelector, rows, sorted]);
  // A view that unmounts (or rebinds) mid-drag leaves no scroll running, no carried card and no landing.
  useEffect(() => dnd.end, [dnd]);
  return dnd;
}
