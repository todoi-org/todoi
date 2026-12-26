// Shared view logic for items: the row shape ListRow / ItemCard consume, grouped by list and parent.
import { activityCredit, type ActivityVia } from "../../shared/activityCredit";
import type { ItemPriority } from "../../shared/enums";
import type { ImagePreview } from "../../shared/uploads";
import type { Item, Label } from "../data/api";
import { formatDate } from "../design/core/dates";
import { describeRepeat } from "../design/core/repeat";
import type { RowLabel, RowPerson, RowPriority } from "../design/list/ListRow";
import type { DueState } from "../design/board/DueDatePill";
import { attachmentThumbUrl } from "../data/attachments";
import { SAMPLE_COVERS } from "../design/covers";
import type { PickableItem } from "../design/core/ItemPicker";
import type { ActivityEntryView } from "../design/project/ActivityLog";

export const PRIORITY_LABEL: Record<ItemPriority, RowPriority> = { URGENT: "Urgent", HIGH: "High", MEDIUM: "Medium", LOW: "Low" };

export interface Person {
  id: string;
  name: string;
  nickname?: string | null;
  avatarColor?: string | null;
  image?: string | null;
}

/** A person's avatar colour as the CSS variable components take; undefined leaves the Avatar to pick one from the name. */
export const avatarColorVar = (c: string | null | undefined) => (c ? `var(--label-${c})` : undefined);

type ActivityRowData = { id: string; type: string; text: string; itemId: string | null; itemKey: string | null; createdAt: string; via?: ActivityVia | null };
type Actor = { name: string; image?: string | null; avatarColor?: string | null };
/**
 * An activity entry as a log shows it (ActivityLog): the key in its Project's prefix, the actor named (`todoi` when
 * todoi itself acted) or, with `label`, called that ("You", the avatar still from their own name).
 */
export const activityView = (a: ActivityRowData, keyPrefix: string, actor: Actor | null, label?: string): ActivityEntryView => ({
  id: a.id,
  type: a.type,
  ...activityCredit(label ?? actor?.name, a.via),
  actorName: label ? actor?.name : undefined,
  actorImage: actor?.image ?? undefined,
  actorColor: avatarColorVar(actor?.avatarColor),
  text: a.text,
  key: a.itemKey ? `${keyPrefix}-${a.itemKey}` : null,
  itemId: a.itemId,
  time: a.createdAt,
});

/** A person as the MemberPicker lists them (the overlay's Assignees, a Board card's quick picker) */
export const pickableMember = (p: Person) => ({ id: p.id, name: p.name, nickname: p.nickname ?? undefined, src: p.image ?? undefined, color: avatarColorVar(p.avatarColor) });

/** Overdue against `today` (ISO, from `useToday`, so it turns over at midnight). */
export function dueStateOf(item: Pick<Item, "dueDate" | "done">, today: string): DueState {
  if (item.done) return "complete";
  if (item.dueDate && item.dueDate < today) return "overdue";
  return "default";
}

export function keyOf(item: Pick<Item, "keyNumber">, prefix: string): string | undefined {
  return item.keyNumber != null && prefix ? `${prefix}-${item.keyNumber}` : undefined;
}

/** The preview of a cover image: the Item's own when it is for this image, else the attachment row's (both may be missing). */
function previewOf(attachmentId: string, fromItem: Item["coverPreview"] | undefined, attachments?: ReadonlyArray<{ id: string; thumbhash: string | null; width: number | null; height: number | null; focus?: string | null }>): ImagePreview | undefined {
  if (fromItem?.attachmentId === attachmentId) return { thumbhash: fromItem.thumbhash, width: fromItem.width, height: fromItem.height, focus: fromItem.focus };
  const row = attachments?.find((a) => a.id === attachmentId);
  return row?.thumbhash && row.width && row.height ? { thumbhash: row.thumbhash, width: row.width, height: row.height, focus: row.focus } : undefined;
}

/**
 * The card / overlay cover: a label colour tile, a sample SVG, or an attached image with its preview (drawn until the
 * image loads). The preview comes with the Item (coverPreview) or, in the overlay, from its attachments: a cover just
 * picked has the latter before the Item is saved.
 */
export function coverOf(item: Pick<Item, "cover" | "coverPreview"> | undefined, attachments?: ReadonlyArray<{ id: string; thumbhash: string | null; width: number | null; height: number | null; focus?: string | null }>): { src?: string; color?: string; attachmentId?: string; preview?: ImagePreview } | null {
  const c = item?.cover;
  if (!c) return null;
  // The thumbnail, not the original: a cover is at most the overlay's width (services/thumbnails.ts)
  if (c.attachmentId) return { src: attachmentThumbUrl(c.attachmentId), attachmentId: c.attachmentId, preview: previewOf(c.attachmentId, item.coverPreview, attachments) };
  if (c.sample && SAMPLE_COVERS[c.sample]) return { src: SAMPLE_COVERS[c.sample] };
  if (c.color) return { color: `var(--label-${c.color})` };
  return null;
}

/** The cover an Item takes when files are attached to it (app/uploads.ts › useAutoCover): the first image of them, while it has no cover. A cover someone chose (an image, a colour) stays. */
export function autoCover(item: Pick<Item, "cover"> | undefined, made: ReadonlyArray<{ id: string; image: boolean }>): { attachmentId: string } | null {
  const image = made.find((a) => a.image);
  return item && !item.cover && image ? { attachmentId: image.id } : null;
}

export interface RowModel {
  id: string;
  itemId?: string;
  title: string;
  done: boolean;
  /** Closed as Canceled, not completed: the box shows a cross */
  canceled?: boolean;
  labels: RowLabel[];
  due?: string;
  dueState: DueState;
  repeat?: string;
  priority?: RowPriority;
  assignees: RowPerson[];
  subitems: RowModel[];
  attachments?: number;
  created?: string;
  unread: boolean;
  /** An unsaved description or unsent comment waits for this Item in this tab (app/drafts.ts) */
  draft?: boolean;
}

export interface RowOptions {
  prefix: string;
  labels: Label[];
  people: Person[];
  today: string;
  withCreated?: boolean;
  /** Overrides board order (a sort). */
  order?: ((a: Item, b: Item) => number) | null;
  /** Items with a draft waiting in this tab: their rows and cards say so */
  drafts?: ReadonlySet<string>;
}

/** Share label and person lookups across every row in a view. */
export function itemRowMapper(opts: RowOptions) {
  const labelById = new Map(opts.labels.map((l) => [l.id, l]));
  const personById = new Map(opts.people.map((p) => [p.id, p]));
  return (it: Item): RowModel => ({
    id: it.id,
    itemId: keyOf(it, opts.prefix),
    title: it.title,
    done: it.done,
    canceled: it.done && it.status === "CANCELED",
    labels: it.labelIds.map((id) => labelById.get(id)).filter((l): l is Label => !!l).map((l) => ({ color: l.color, text: l.name })),
    due: it.dueDate ? formatDate(it.dueDate) : undefined,
    dueState: dueStateOf(it, opts.today),
    repeat: it.repeatRule ? describeRepeat(it.repeatRule, it.dueDate) : undefined,
    priority: it.priority ? PRIORITY_LABEL[it.priority] : undefined,
    assignees: it.assigneeIds.map((id) => personById.get(id)).filter((p): p is Person => !!p).map((p) => ({ name: p.name, src: p.image ?? undefined, color: avatarColorVar(p.avatarColor) })),
    subitems: [],
    attachments: (it.attachmentCount ?? 0) + (it.syncExtra?.attachments?.length ?? 0) || undefined,
    created: opts.withCreated ? formatDate(new Date(it.createdAt)) : undefined, // a Date reads in the viewer's day; the ISO string would read as the UTC day
    unread: it.unread,
    draft: opts.drafts?.has(it.id) || undefined,
  });
}

/** A view's active sort, with the same manual-order tie breakers for rendering and export. */
export function itemOrder(order: RowOptions["order"]) {
  return (a: Item, b: Item) => (order?.(a, b) ?? 0) || a.position - b.position || a.createdAt.localeCompare(b.createdAt);
}

/** Calendar keeps its own parent order, but shows the same Subitems as a List. */
export function rowWithSubitems(it: Item, children: Item[] = [], toRow: (item: Item) => RowModel): RowModel {
  const row = toRow(it);
  if (children.length) row.subitems = children.filter((child) => child.listId === it.listId).sort((a, b) => a.position - b.position).map(toRow);
  return row;
}

/** Group once for the whole view, rather than scan all items again for each list. */
export function rowsByList(items: Item[], opts: RowOptions, toRow = itemRowMapper(opts)): Map<string, RowModel[]> {
  const byList = new Map<string, Item[]>();
  const byParent = new Map<string, Item[]>();
  for (const it of items) {
    const groups = it.parentItemId ? byParent : byList;
    const key = it.parentItemId ?? it.listId;
    const siblings = groups.get(key);
    if (siblings) siblings.push(it);
    else groups.set(key, [it]);
  }
  return new Map([...byList].map(([listId, siblings]) => {
    siblings.sort(itemOrder(opts.order));
    const rows = siblings.map((it) => rowWithSubitems(it, byParent.get(it.id), toRow));
    return [listId, rows];
  }));
}

/** Items of one list as row models: top-level rows in position order, each with its subitems. */
export function rowsForList(items: Item[], listId: string, opts: RowOptions): RowModel[] {
  return rowsByList(items.filter((it) => it.listId === listId), opts).get(listId) ?? [];
}

/**
 * Where Item `id` goes among all of a List's Items when it is dropped at `position` among the `shown` ones: a view leaves
 * some out (closed ones, a filter), and the drop only counts the rows it can see. Right before the row that follows it, or
 * right after the last one.
 */
export function placeAmongAll(items: Item[], listId: string, shown: ReadonlyArray<{ id: string }>, id: string, position: number): number {
  const all = items.filter((it) => it.listId === listId && !it.parentItemId && it.id !== id).sort((a, b) => a.position - b.position);
  const rows = shown.filter((r) => r.id !== id);
  const next = rows[position];
  if (next) return all.findIndex((it) => it.id === next.id);
  // AT_END: the List took the Item as a whole
  return position > rows.length || !rows.length ? all.length : all.findIndex((it) => it.id === rows.at(-1)!.id) + 1;
}

/** A project's top-level items for an ItemPicker (relations, "Make subitem of"), in board order: list by list, then position. */
export function pickableItems(items: Item[], project: { keyPrefix: string; lists: ReadonlyArray<{ id: string; name: string }> }): PickableItem[] {
  const listIndex = new Map(project.lists.map((l, i) => [l.id, i]));
  const listName = new Map(project.lists.map((l) => [l.id, l.name]));
  return items
    .filter((it) => !it.parentItemId)
    .sort((a, b) => (listIndex.get(a.listId) ?? 1e9) - (listIndex.get(b.listId) ?? 1e9) || a.position - b.position)
    .map((it) => ({ id: it.id, title: it.title, itemId: keyOf(it, project.keyPrefix), listName: listName.get(it.listId), status: it.status, done: it.done }));
}
