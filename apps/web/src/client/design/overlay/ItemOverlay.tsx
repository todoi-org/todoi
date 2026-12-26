// ItemOverlay — the fully assembled item-editing modal: title (click or E to rename), description,
// subitems, relations, activity thread with the comment composer; the aside carries list · Status ·
// Priority │ Dates · Repeat · Labels · Assignees │ Cover · Relations │ Watch. ctrl+↵ commits whatever
// is mid-edit and closes. Every change is the consumer's callback. Spec: DESIGN.md › Item overlay.
import { useCallback, useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import type { ActivitySource } from "../core/ActivityActor";
import { ExportMenu, type ExportFormatId } from "../core/ExportMenu";
import { ProjectPicker, type PickableList, type PickableProject } from "../core/ProjectPicker";
import { AttachmentList, DropOverlay, isImageFile, useFileDrop, type AttachmentFile, type AttachmentLink, type LinkAction } from "./Attachments";
import { AttachPanel } from "./AttachPanel";
import { ItemSection } from "./ItemSection";

import type { ItemPriority } from "../../../shared/enums";
import type { ItemStatus } from "../../../shared/item-status";
import type { RelationType } from "../../../shared/enums";
import { LIMITS } from "../../../shared/limits";
import { listGlyph, listOption } from "../board/listIcons";
import { ACTIVITY_PREVIEW, ActivityMore } from "../project/ActivityLog";
import { Button } from "../core/Button";
import { DatesPicker, type DatesValue } from "../core/DatesPicker";
import { formatDateRange } from "../core/dates";
import { COPY_FAILED, copyIcon, useCopy } from "../core/clipboard";
import { Icon, type IconName } from "../core/Icon";
import { IconButton } from "../core/IconButton";
import { InlineError } from "../core/InlineError";
import { Skeleton } from "../core/Skeleton";
import { MakeSubitemDrill, type PickableItem } from "../core/ItemPicker";
import { LabelPicker, type LabelDraft, type PickableLabel } from "../core/LabelPicker";
import { MemberPicker, type PickableMember } from "../core/MemberPicker";
import { MenuButton, MenuDivider, MenuItem, useMenuDrill } from "../core/Menu";
import { Popover, usePopover, type PopoverCloseReason } from "../core/Popover";
import { describeRepeat, type RepeatRule } from "../core/repeat";
import { RepeatPicker } from "../core/RepeatPicker";
import { useReturnFocus } from "../core/returnFocus";
import { scrollParent } from "../core/scrollParent";
import { Select } from "../core/Select";
import { isComposing, isTyping, SHORTCUTS, type ItemAction } from "../core/shortcuts";
import { NO_VALUE, PRIORITY_OPTIONS, STATUS_OPTIONS, priorityOf, priorityValue, statusLock, statusValue } from "../core/itemFields";
import { titleOffsetAt, titleText } from "../core/text";
import { TextField } from "../core/TextField";
import { useViewport } from "../core/viewport";
import { Checklist, ChecklistAddRow, type ChecklistItem } from "./Checklist";
import { Comment, type CommentReaction } from "./Comment";
import { CreatorPicker, type CreatorPickerProps } from "./CreatorPicker";
import { CommentComposer, mentionHandle, type MentionMember } from "./CommentComposer";
import { CoverPicker, type CoverValue } from "./CoverPicker";
import { DescriptionEditor } from "./DescriptionEditor";
import { ItemDetailsSummary, type DetailsField } from "./ItemDetailsSummary";
import { Modal } from "./Modal";
import { RelationButton, RelationsSection, type Relation } from "./Relations";
import "./ItemOverlay.css";


export interface OverlayItem {
  id: string;
  itemId?: string;
  title: string;
  description?: string | null;
  listId: string;
  /** The Item this one is a Subitem of: its ⋯ then offers Convert to Item and Move to another Item… */
  parentId?: string | null;
  status: ItemStatus | null;
  done: boolean;
  priority: ItemPriority | null;
  start?: string | null;
  due?: string | null;
  dueTime?: string | null;
  dueState?: "default" | "overdue" | "complete";
  repeat?: RepeatRule | null;
  labelIds: string[];
  assigneeIds: string[];
  cover: CoverValue | null;
  watching?: boolean;
  subitems: ChecklistItem[];
  attachments?: AttachmentFile[];
  /** Links to files kept elsewhere: attached here, or from an imported file */
  links?: AttachmentLink[];
}
export interface OverlayComment {
  id: string;
  author: string;
  authorId: string;
  src?: string;
  color?: string;
  meta: string;
  text: string;
  edited?: boolean;
  reactions: CommentReaction[];
  /** When it was written (ISO): places it in the feed among the changes */
  at?: string;
}

export interface OverlayActivity {
  source?: ActivitySource;
  id: string;
  src?: string;
  /** The author's avatar colour, as on their comments */
  color?: string;
  author: string;
  meta: string;
  text: string;
  /** When it happened (ISO): places it in the feed among the comments */
  at?: string;
  /** The Item's own "added" row: always the last one, never behind "See all activity" */
  creation?: boolean;
  /** Its creator was corrected: who did, and what was recorded */
  edited?: string;
}
export type OverlayMenuAction = "duplicate" | "cancel" | "reopen" | "archive" | "delete" | "share";
/** Unsent work the overlay can resume: the comment (and whom it replies to) and the description edit. */
export interface OverlayDrafts {
  comment?: string;
  /** Stable submission identity, retained while a queued comment awaits confirmation. */
  commentId?: string;
  replyTo?: { id: string; author: string } | null;
  /** null or absent = not editing the description */
  description?: string | null;
}
/** A save the overlay waits for: it keeps the draft and shows the reason when the promise rejects. */
type Save = void | Promise<unknown>;

export interface ItemOverlayProps {
  open: boolean;
  item: OverlayItem;
  lists: Array<{ id: string; name: string; icon?: IconName | null; statusRole?: ItemStatus | null }>;
  labels: ReadonlyArray<PickableLabel>;
  members: ReadonlyArray<PickableMember & MentionMember>;
  currentUserId: string;
  comments: OverlayComment[];
  activity: OverlayActivity[];
  /** Who the Item can be said to be created by; absent where it can't be changed (a reader, the Inbox) */
  creator?: Pick<CreatorPickerProps, "value" | "people" | "agents" | "onChange">;
  relations: Relation[];
  /** Comments, files, links and watching while they load or after they failed — never shown as empty @default ready */
  detailsState?: "loading" | { error: string; onRetry: () => void };
  /** Every other item in the project (relations, subitem moves, "Make subitem of…") */
  projectItems: PickableItem[];
  /** An Inbox item: "Move to project…" (filing) takes the list select's place; labels and assignees,
   * which belong to a project, are left out */
  inbox?: boolean;
  /** A notification: what it is about, opened from the top of the aside ("Open MP-112") */
  about?: { label: string; onOpen: () => void };
  /** The project's "Status follows List" (Projects page). The List field always shows and is the only control that
   * moves the item (the move sets the Status). On, an item whose list has a role and whose Status is that role shows
   * no Status field: the List field stands for both. Any other case — off, a list without a role, a hidden list (not in `lists`), the Inbox, a Status that
   * differs from the role — keeps Status editable, and onSetStatus never moves the item. See statusLock. */
  linkStatuses?: boolean;
  /** The E shortcut: open with the title in edit */
  autoEditTitle?: boolean;
  /** The C shortcut: open with the comment field focused */
  autoFocusComment?: boolean;
  /** The focused item's single keys, on the open item: D, 0–4, I, shift+C, shift+⌫, shift+Y (E, C, Y and the pickers are handled here) */
  onItemKey?: (action: ItemAction) => void;
  /** J / K: the next / previous item of the view underneath */
  onStep?: (step: 1 | -1) => void;
  today?: string;
  onClose: () => void;
  onRename: (title: string) => Save;
  onMoveToList: (listId: string) => void;
  /** "New List" under the List picker's last List: a List of this name (trimmed, new to the picker) made in the Item's
   * Project, the Item moved into it. Given only to those who may add Lists there */
  onCreateList?: (name: string) => void;
  onManageLinks?: () => void;
  onSetStatus: (status: ItemStatus | null) => void;
  onSetPriority: (priority: ItemPriority | null) => void;
  onSetDates: (v: DatesValue) => void;
  onSetRepeat: (rule: RepeatRule | null) => void;
  onSetLabels: (ids: string[]) => void;
  onCreateLabel?: (d: LabelDraft) => Promise<PickableLabel | void>;
  onEditLabel?: (label: PickableLabel, d: LabelDraft) => void;
  onDeleteLabel?: (label: PickableLabel) => void;
  onSetAssignees: (ids: string[]) => void;
  onSetCover: (cover: CoverValue | null) => void;
  onToggleWatch?: (watching: boolean) => void;
  onSetDescription: (md: string) => Save;
  onAddSubitem: (title: string) => void;
  onToggleSubitem: (id: string, done: boolean) => void;
  onReorderSubitem: (id: string, index: number) => void;
  onOpenSubitem?: (id: string) => void;
  onConvertSubitem?: (id: string) => void;
  onMoveSubitem?: (id: string, target: PickableItem) => void;
  onDeleteSubitem?: (id: string) => void;
  onDeleteSubitems?: () => void;
  onAddRelation: (type: RelationType, item: PickableItem) => void;
  onRemoveRelation: (type: RelationType, itemId: string) => void;
  onOpenItem?: (id: string) => void;
  onOpenKey?: (key: string) => void;
  onAddComment: (text: string, replyToId?: string) => Save;
  onEditComment: (id: string, text: string) => Save;
  onDeleteComment: (id: string) => void;
  onReactComment: (id: string, emoji: string) => void;
  /** Make Subitem of…, or a Subitem's Move to another Item… */
  onMakeSubitemOf?: (parent: PickableItem) => void;
  /** A Subitem's Convert to Item */
  onConvertToItem?: () => void;
  onMenuAction: (action: OverlayMenuAction) => void;
  onAddFiles?: (files: File[], opts?: { cover?: boolean }) => void;
  /** retry / dismiss act on a failed or in-flight upload (its row's id) */
  onAttachmentAction?: (id: string, action: "open" | "download" | "delete" | "rename" | "retry" | "dismiss", arg?: string) => void;
  /** Attach a link; an error message keeps the panel open. `insteadOf`: the failed upload it replaces */
  onAttachLink?: (link: AttachmentLink, insteadOf?: string) => string | void;
  /** The Add panel opened */
  onAttachOpen?: () => void;
  onLinkAction?: (index: number, action: LinkAction, name?: string) => void;
  /** The most a file can be, beside Upload files */
  uploadHint?: string;
  onExport?: (format: ExportFormatId) => void;
  onPrint?: () => void;
  /** Other projects for Move / Copy to project… */
  projects?: PickableProject[];
  loadLists?: (projectId: string) => Promise<PickableList[]>;
  onMoveToProject?: (project: PickableProject, list: PickableList) => void;
  onCopyToProject?: (project: PickableProject, list: PickableList) => void;
  onSuggestShortcut?: (id: string, delay?: number) => void;
  /** Drafts kept from an earlier visit */
  drafts?: OverlayDrafts;
  /** Every draft change, so the consumer can keep them while the overlay is closed */
  onDraftsChange?: (drafts: OverlayDrafts) => void;
}

const reason = (err: unknown) => (err instanceof Error && err.message ? err.message : "something went wrong");
/** Focused first, as a keyboard press on it would be: the opened picker then takes its keys from there. False where
 * there is no such trigger, or it is disabled */
const pressIn = (root: ParentNode | null, selector: string) => {
  const el = root?.querySelector<HTMLElement>(selector);
  if (!el || el.matches(":disabled")) return false;
  el.focus();
  el.click();
  return true;
};
/** Each aside field's own trigger, which a field shortcut presses (on the phone sheet, while the fields show) */
const FIELD_TRIGGER: Record<DetailsField, string> = {
  list: '.td-aside-stack button[aria-label^="Move to List"]',
  project: '.td-aside-stack button[data-field="project"]',
  status: '.td-aside-stack button[aria-label="Status"]',
  priority: '.td-aside-stack button[aria-label="Priority"]',
  dates: '.td-aside-stack button[aria-label^="Dates"]',
  repeat: '.td-aside-stack button[aria-label^="Repeat"]',
  labels: '.td-aside-stack button[aria-label^="Labels"]',
  assignees: '.td-aside-stack button[aria-label^="Assignees"]',
};

export function ItemOverlay(p: ItemOverlayProps) {
  const { item, open, onClose } = p;
  const [localDrafts, setLocalDrafts] = useState<OverlayDrafts>(p.drafts ?? {});
  const drafts = p.onDraftsChange ? p.drafts ?? {} : localDrafts;
  const draft = drafts.comment ?? "";
  const replyTo = drafts.replyTo ?? null;
  // Async saves patch the current draft and notify the current consumer; neither may be the
  // version captured when the request started.
  const currentDrafts = useRef(drafts);
  const onDraftsChange = useRef(p.onDraftsChange);
  useEffect(() => {
    currentDrafts.current = drafts;
    onDraftsChange.current = p.onDraftsChange;
  });
  const updateDrafts = (patch: Partial<OverlayDrafts>) => {
    const next = { ...currentDrafts.current, ...patch };
    currentDrafts.current = next;
    if (onDraftsChange.current) onDraftsChange.current(next);
    else setLocalDrafts((previous) => ({ ...previous, ...patch }));
  };
  // The comment text being sent, not a flag: a refresh can show a comment as saved (and the overlay renew the draft)
  // while its request is still being retried, and the next comment must not wait behind it. Only a second send of the
  // same text is held back; the outbox keeps the order, and each draft's id makes a resend harmless.
  const [sending, setSending] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const saveDescription = useRef<(() => Promise<boolean>) | null>(null);
  // Comments being edited, by id: save and close saves them too (their own ctrl+↵ never gets the key, see onSaveClose)
  const commentEdits = useRef(new Map<string, () => Promise<boolean>>());
  const [titleEdit, setTitleEdit] = useState<string | null>(p.autoEditTitle ? item.title : null);
  const [subDraft, setSubDraft] = useState("");
  // Controlled so a locked Status's "Change list…" can hand over to the List field
  const [listOpen, setListOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  // "See all activity" and the phone sheet's Details fields last while this item stays open: another item, or opening
  // this one again, starts collapsed (one tap never becomes a setting for every later Item)
  const [allActivity, setAllActivity] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  // A field's picker opened while the fields are folded (a Details chip, a field shortcut): its own, triggerless, a
  // bottom sheet hung from the chip (or the disclosure); the fields stay folded
  const [folded, setFolded] = useState<DetailsField | null>(null);
  const [shownFor, setShownFor] = useState(`${open}:${item.id}`);
  if (shownFor !== `${open}:${item.id}`) {
    setShownFor(`${open}:${item.id}`);
    setAllActivity(false);
    setDetailsOpen(false);
    setFolded(null);
  }
  const [linkCopied, copy] = useCopy(900);
  const [keyCopied, copyKey] = useCopy();
  // On the phone sheet the property fields fold into one Details line above the description
  const sheet = useViewport().phone;
  const fieldsId = useId();
  const foldedAnchor = useRef<HTMLElement | null>(null);
  // Where focus goes back when it closes: the chip, or what had it before a shortcut
  const foldedBack = useRef<{ field: DetailsField; el: Element | null; outside?: boolean } | null>(null);
  // The ⋯ menu's drill views; an Inbox item's aside "Move to project…" opens the same picker in a popover
  const drill = useMenuDrill<"main" | "export" | "move" | "copy" | "subitem">("main");
  const menuView = drill.view;
  const filing = usePopover();
  const pickerRef = useRef<(() => void) | null>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  // Esc takes the focused search field with it: focus returns to the Search activity button.
  const searchButton = useRef<HTMLButtonElement>(null);
  const leavingSearch = useReturnFocus(searchOpen, searchButton);
  const files = item.attachments ?? [];
  const links = item.links ?? [];
  // The Add panel hangs from the button that opened it: the section's Add, the aside's Attachment, or a file's that was
  // too large (which goes once its link is attached, so focus then returns to Add).
  const attach = usePopover();
  const attachFrom = useRef<HTMLElement | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const [tooLarge, setTooLarge] = useState<AttachmentFile>();
  const openAttach = (from: HTMLElement, file?: AttachmentFile) => {
    const again = attach.open && attachFrom.current === from;
    attachFrom.current = from;
    setTooLarge(file);
    attach.setOpen(!again);
    if (!again) p.onAttachOpen?.();
  };
  // Closed: focus goes back in the same commit, ahead of the dialog (as the folded pickers below), unless a press
  // elsewhere has already moved it
  const asideButton = useRef<HTMLButtonElement>(null);
  // A link in place of the only (failed) file: the section stays while the row changes over, so Add can take the focus
  const [landing, setLanding] = useState(false);
  if (landing && links.length) setLanding(false);
  /** The button given if it's there, else Add, else (no attachments, so no section) the aside's */
  const focusAttach = useCallback((first?: HTMLElement | null) => [first, addButton.current, asideButton.current].find((el) => el?.isConnected && el.checkVisibility())?.focus({ preventScroll: true }), []);
  const attachWasOpen = useRef(false);
  useLayoutEffect(() => {
    const closed = attachWasOpen.current && !attach.open;
    attachWasOpen.current = attach.open;
    if (!closed) return;
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest(".td-popover")) return;
    focusAttach(attachFrom.current);
  }, [attach.open, focusAttach]);
  const [dragging, dropHandlers] = useFileDrop((fs) => p.onAddFiles?.(fs), { disabled: !p.onAddFiles });
  // Enter / Esc take the focused field with them: focus returns to the title (focusable, not a tab stop).
  const titleRef = useRef<HTMLHeadingElement>(null);
  const leavingTitle = useReturnFocus(titleEdit != null, titleRef);
  // The title field wraps like the title it replaces and grows with it: a single-line input showed a long title
  // through a slot that scrolled sideways with the caret.
  const titleField = useRef<HTMLTextAreaElement>(null);
  // Where the caret goes once a line break typed or pasted into the title has become a space, or a click started editing
  const titleCaret = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = titleField.current;
    if (!el) return;
    if (titleCaret.current != null) {
      el.setSelectionRange(titleCaret.current, titleCaret.current);
      titleCaret.current = null;
    }
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  });
  /** A failed rename reopens the title with what was typed. */
  const commitTitle = async (): Promise<boolean> => {
    const t = (titleEdit ?? "").trim();
    leavingTitle();
    setTitleEdit(null);
    if (!t || t === item.title) return true;
    try {
      await p.onRename(t);
      return true;
    } catch {
      setTitleEdit(t);
      return false;
    }
  };
  // Enter in the Subitem field: the field stays where it is on screen and the list grows above it, as a chat's
  // composer does. Pushed down a row per Subitem, it soon left the view and the next keystroke scrolled it back
  //. Where nothing scrolls, the dialog grows down instead.
  // Where the field was and how many Subitems there were: the new one arrives a render or two later (optimistically,
  // after the query is held still), so the field is put back once the count moves, and a field that moved on is let be.
  const subField = useRef<{ top: number; count: number } | null>(null);
  const addSubitem = (t: string) => {
    const field = document.activeElement;
    subField.current = field instanceof HTMLElement && field.matches(".td-checklist-add-input") ? { top: field.getBoundingClientRect().top, count: item.subitems.length } : null;
    p.onAddSubitem(t);
    setAddOpen(true);
  };
  useLayoutEffect(() => {
    const was = subField.current;
    if (!was || item.subitems.length === was.count) return;
    subField.current = null;
    const field = document.activeElement;
    if (!(field instanceof HTMLElement) || !field.matches(".td-checklist-add-input")) return;
    scrollParent(field).scrollTop += field.getBoundingClientRect().top - was.top;
  });
  /** The draft and reply target clear only once the comment is saved; a failure keeps both and says why. */
  const send = async (t?: string): Promise<boolean> => {
    const text = (t ?? draft).trim();
    if (!text || sending === text) return !text;
    setSending(text);
    setSendError(null);
    try {
      await p.onAddComment(text, replyTo?.id);
      const latest = currentDrafts.current;
      if ((latest.comment ?? "").trim() === text && latest.replyTo?.id === replyTo?.id) updateDrafts({ comment: "", replyTo: null });
      return true;
    } catch (err) {
      // Said beside the text it is about; if the person has moved on, Storage & sync keeps the saved draft.
      if ((currentDrafts.current.comment ?? "").trim() === text) setSendError(`Couldn't send: ${reason(err)}`);
      return false;
    } finally {
      setSending((current) => (current === text ? null : current));
    }
  };
  const copyLink = () => void copy(`${location.origin}${location.pathname}?item=${item.id}`);
  // ctrl+↵: commit whatever is mid-edit (title, description, new subitem, comment, a comment being edited), then close once
  // every save has landed; a failure keeps the overlay open with that draft and its reason.
  // Listens once while open, like onItemKeys below: added again on every render, the listener could miss a key (see
  // SearchDropdown).
  const onSaveClose = useEffectEvent((e: KeyboardEvent) => {
    if (!SHORTCUTS.is("save-close", e)) return;
    e.preventDefault();
    e.stopPropagation();
    if (subDraft.trim()) addSubitem(subDraft.trim());
    const saves = [titleEdit != null ? commitTitle() : null, saveDescription.current?.() ?? null, draft.trim() ? send() : null, ...[...commentEdits.current.values()].map((save) => save())];
    void Promise.all(saves).then((ok) => ok.every((v) => v !== false) && onClose());
  });
  useEffect(() => {
    if (!open) return;
    const listen = (e: KeyboardEvent) => onSaveClose(e);
    document.addEventListener("keydown", listen, true);
    return () => document.removeEventListener("keydown", listen, true);
  }, [open]);
  useEffect(() => {
    if (searchOpen) searchRef.current?.querySelector("input")?.focus();
  }, [searchOpen]);
  // The open item takes the focused item's keys (DESIGN.md › Shortcut map), plus J / K, S and shift+E of its own.
  // They pause while typing and while one of its pickers or menus is open. Delete stays on the ⋯ menu.
  const modalEl = useCallback(() => titleRef.current?.closest<HTMLElement>(".td-modal") ?? null, []);
  const focusComment = useCallback(() => modalEl()?.querySelector<HTMLTextAreaElement>(".td-composer textarea")?.focus(), [modalEl]);
  /** Through the field's own trigger, which then holds focus: its picker's arrows and ↵ work from there. Folded on the
   * phone sheet, the field's picker opens on its own over the folded line (a chip's press, or a shortcut: `chip` null) */
  const pickField = (field: DetailsField, chip: HTMLElement | null) => {
    const modal = modalEl();
    if (!sheet || detailsOpen) {
      pressIn(modal, FIELD_TRIGGER[field]);
      return;
    }
    const trigger = modal?.querySelector(FIELD_TRIGGER[field]);
    if (!trigger || trigger.matches(":disabled")) return;
    const line = modal?.querySelector(".td-details-line");
    foldedAnchor.current = chip ?? line?.querySelector<HTMLElement>(`:scope > button.td-details-chip[data-chip="${field}"]`) ?? line?.querySelector<HTMLElement>(":scope > button.td-details-toggle") ?? null;
    foldedBack.current = { field, el: chip ?? document.activeElement };
    setFolded(field);
  };
  // Its picker gone, focus goes back in the same commit, ahead of the dialog, which takes focus to itself a frame after
  // a picker leaves (core/returnFocus.ts): to the chip (showing the new value), or where it was before a shortcut; to
  // the field's chip, else the disclosure, if that has gone
  useLayoutEffect(() => {
    const back = foldedBack.current;
    if (folded || !back) return;
    foldedBack.current = null;
    const line = modalEl()?.querySelector(".td-details-line");
    const el = back.el instanceof HTMLElement && back.el.isConnected && back.el !== document.body ? back.el : (line?.querySelector<HTMLElement>(`:scope > button.td-details-chip[data-chip="${back.field}"]`) ?? line?.querySelector<HTMLElement>(":scope > button.td-details-toggle"));
    if (!el) return;
    el.focus({ preventScroll: true });
    if (!back.outside) return;
    // Closed by a tap on its backdrop: the tap's mouse events land on the dialog under it once the sheet has gone, and
    // the dialog would take focus to itself. The chip keeps it
    const keep = (e: FocusEvent) => {
      if (e.target instanceof Element && e.target.matches('[role="dialog"]') && el.isConnected) el.focus({ preventScroll: true });
    };
    document.addEventListener("focusin", keep, true);
    window.setTimeout(() => document.removeEventListener("focusin", keep, true), 800);
  }, [folded, modalEl]);
  // An Escape before the folded line's picker has taken focus (it moves in a frame after opening) is still the picker's:
  // it closes, and the Item around it stays
  useEffect(() => {
    if (!folded) return;
    const onEscape = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || (e.target instanceof Element && e.target.closest(".td-popover"))) return;
      e.preventDefault();
      e.stopPropagation();
      setFolded(null);
    };
    document.addEventListener("keydown", onEscape, true);
    return () => document.removeEventListener("keydown", onEscape, true);
  }, [folded]);
  const onItemKeys = useEffectEvent((e: KeyboardEvent) => {
    const modal = modalEl();
    const t = e.target as Element | null;
    if (!modal || e.defaultPrevented || isTyping(t) || isTyping()) return;
    if (t !== document.body && !(t && modal.contains(t))) return;
    if (t?.closest?.('[role="menu"], [role="listbox"], .td-popover')) return;
    const press = (selector: string) => pressIn(modal, selector);
    const own = SHORTCUTS.overlayKey(e);
    const pick = own ? null : SHORTCUTS.itemQuickEdit(e);
    const act = own || pick ? null : SHORTCUTS.itemAction(e);
    if (!own && !pick && (!act || act === "delete")) return;
    e.preventDefault();
    if (own === "next" || own === "previous") p.onStep?.(own === "next" ? 1 : -1);
    else if (own === "subitem") {
      // The add row's field when it is already open, else its button (which opens and focuses the field)
      const field = modal.querySelector<HTMLElement>(".td-checklist-add-input");
      if (field) field.focus();
      else press("button.td-checklist-add");
    }
    else if (own === "description") press(".td-description-editbtn");
    // Only a field this Item has: folded on the phone sheet, its picker opens over the folded line
    else if (pick && (!sheet || detailsOpen || modal.querySelector(FIELD_TRIGGER[pick]))) pickField(pick, null);
    else if (act === "edit") setTitleEdit(item.title);
    else if (act === "comment") focusComment();
    else if (act === "copy-link") copyLink();
    else if (act) p.onItemKey?.(act);
  });
  useEffect(() => {
    if (!open) return;
    const listen = (e: KeyboardEvent) => onItemKeys(e);
    document.addEventListener("keydown", listen);
    return () => document.removeEventListener("keydown", listen);
  }, [open]);
  const wantsComment = open && !!p.autoFocusComment;
  useEffect(() => {
    if (!wantsComment) return;
    // After the dialog has placed its own initial focus
    const timer = setTimeout(focusComment, 60);
    return () => clearTimeout(timer);
  }, [wantsComment, focusComment]);

  const listOpts = p.lists.map(listOption);
  const status = statusValue(item.status, item.done);
  // "Status follows List": where the list sets the item's Status, the List field stands for both and Status is left out.
  const lock = p.inbox ? "free" : statusLock(p.lists, p.linkStatuses, item);
  const currentList = p.lists.find((l) => l.id === item.listId);
  const listName = currentList?.name;
  const statusOption = STATUS_OPTIONS.find((o) => o.value === status);
  const statusName = statusOption?.label ?? "No status";
  const statusTriggerLabel = status === NO_VALUE ? statusName : `Status ${statusName}`;
  const others = p.projectItems.filter((it) => it.id !== item.id);
  // An item with subitems can't become one ("has subitems" trails its row); Design's menu widths per view, and room for a Subitem's "Move to another Item…"
  const subitemBlocked = item.subitems.length > 0;
  const menuWidth = { main: p.onMakeSubitemOf && subitemBlocked ? 252 : item.parentId ? 228 : 200, export: 236, move: 280, copy: 280, subitem: 260 }[menuView];
  const q = query.trim().toLowerCase();
  const matches = (text: string, author: string) => !q || `${text} ${author}`.toLowerCase().includes(q);
  // Comments always show; activity rows (newest first) stop at ACTIVITY_PREVIEW until "See all activity", and a search shows every match
  const changes = p.activity.filter((a) => matches(a.text, [a.author, a.source?.agent, a.source?.channel].join(" ")));
  const activityRows = changes.filter((a) => !a.creation);
  const creation = changes.find((a) => a.creation);
  const activityLimited = !q && !allActivity && activityRows.length > ACTIVITY_PREVIEW;
  // One timeline, newest first under the composer: comments and changes interleave by time (comments ran
  // oldest first above changes that ran newest first, so a new comment landed mid-feed). Without times, comments lead.
  // Shortened, it stops after the last change it shows: what "See all activity" adds is all older, so it lands below.
  const timeline: Array<{ comment?: OverlayComment; change?: OverlayActivity; at?: string }> = [
    ...p.comments.filter((c) => matches(c.text, c.author)).reverse().map((c) => ({ comment: c, at: c.at })),
    ...activityRows.map((a) => ({ change: a, at: a.at })),
  ];
  if (timeline.every((r) => r.at)) timeline.sort((x, y) => y.at!.localeCompare(x.at!));
  let cut = timeline.length;
  if (activityLimited) {
    let shown = 0;
    cut = timeline.findIndex((r) => r.change && ++shown === ACTIVITY_PREVIEW) + 1;
  }
  const feed = timeline.slice(0, cut);
  const members = p.members;
  const onDark = !!item.cover && !item.cover.src && item.cover.color === "var(--chrome-topbar)";
  const cornerVariant = onDark ? "chrome" : "ghost";

  /** Move / Copy to project…: the ⋯ menu's drill view (Back returns to the rows) and the Inbox aside's popover */
  const transferPicker = (kind: "move" | "copy", onBack: (() => void) | undefined, close: () => void) => (
    <ProjectPicker
      projects={p.projects ?? []}
      loadLists={p.loadLists}
      action={kind}
      onBack={onBack}
      onPick={(proj, list) => {
        close();
        (kind === "copy" ? p.onCopyToProject : p.onMoveToProject)?.(proj, list);
      }}
    />
  );

  /** A notification's way to the Item it is about: first in the aside, and above the Details line on a phone */
  const about = p.about ? (
    <Button variant="primary" icon="arrow-up-right" data-block="true" className="td-aside-btn" onClick={p.about.onOpen}>
      {p.about.label}
    </Button>
  ) : null;
  const closeFolded = (next: boolean, why?: PopoverCloseReason) => {
    if (next) return;
    if (foldedBack.current && why === "outside") foldedBack.current.outside = true;
    setFolded(null);
  };
  /** A field's picker: behind its own trigger in the aside (and the phone sheet's unfolded grid), or, `fromLine`, opened
   * from the folded line: triggerless, hung from the chip, and focus handed back by the overlay. On a phone each is a
   * bottom sheet */
  const fieldPicker = (field: DetailsField, fromLine = false): ReactNode => {
    const how = fromLine ? { open: true, onOpenChange: closeFolded, finalFocus: () => false } : { block: true };
    const anchorRef = fromLine ? foldedAnchor : undefined;
    switch (field) {
      case "project":
        if (!p.inbox || !p.onMoveToProject) return null;
        return fromLine ? (
          <Popover open onOpenChange={closeFolded} finalFocus={() => false} anchorRef={anchorRef} tier="detached" width={280} role="dialog" aria-label="Move to Project">
            {transferPicker("move", undefined, () => setFolded(null))}
          </Popover>
        ) : (
          <Popover
            open={filing.open}
            onOpenChange={filing.setOpen}
            tier="detached"
            width={280}
            role="dialog"
            aria-label="Move to Project"
            block
            trigger={
              <Button variant="outline" icon="folder-input" data-block="true" data-field="project" className="td-aside-btn">
                Move to Project…
              </Button>
            }
          >
            {transferPicker("move", undefined, filing.close)}
          </Popover>
        );
      case "list":
        return p.inbox ? null : (
          <Select
            {...(fromLine ? how : { block: true, open: listOpen, onOpenChange: setListOpen })}
            anchorRef={anchorRef}
            tier="detached"
            aria-label={lock === "byList" ? `Move to List. Sets Status, now ${statusName}` : "Move to List"}
            title={lock === "byList" ? "Move to List · sets Status" : "Move to List"}
            value={item.listId}
            options={listOpts}
            renderValue={listName === undefined ? undefined : () => <span className="td-overlay-select-value">List: {listName}</span>}
            width={200}
            onChange={(v) => v !== item.listId && p.onMoveToList(v)}
            create={p.onCreateList ? { label: "New List", placeholder: "List name", maxLength: LIMITS.name, onCreate: p.onCreateList } : undefined}
            footer={p.onManageLinks ? <><div className="td-menu-divider" role="separator" /><button type="button" className="td-menu-item td-select-foot" title="Choose which Status each List gives the Items moved into it" onClick={p.onManageLinks}><Icon name="link-2" size={15} />Status follows List…</button></> : undefined}
          />
        );
      case "status":
        return lock === "byList" ? null : (
          <Select
            {...how}
            anchorRef={anchorRef}
            tier="detached"
            aria-label="Status"
            title="Status"
            value={status}
            options={STATUS_OPTIONS}
            renderValue={() => <span className="td-overlay-select-value">{statusTriggerLabel}</span>}
            width={200}
            onChange={(v) => p.onSetStatus(v === NO_VALUE ? null : (v as ItemStatus))}
            footer={
              <>
                <div className="td-menu-divider" role="separator" />
                <div className="td-menu-note" title="A List can give the Items moved into it a Status. Picking a Status here never moves the Item.">{p.linkStatuses ? "Editing Status never moves the Item. A List with a Status role sets it when the Item moves there." : "Status is set here or by a linked List move. Editing it never moves the Item."}</div>
              </>
            }
          />
        );
      case "priority":
        return <Select {...how} anchorRef={anchorRef} tier="detached" aria-label="Priority" title="Priority" placeholder="Priority" icon="flag" value={priorityValue(item.priority)} width={184} options={PRIORITY_OPTIONS} onChange={(v) => p.onSetPriority(priorityOf(v))} />;
      case "dates":
        // A bottom sheet on the phone, as the other pickers are; on a tablet still the compact anchored card
        return <DatesPicker {...how} anchorRef={anchorRef} tier="detached" sheet={sheet} start={item.start} due={item.due} time={item.dueTime} state={item.dueState ?? (item.done ? "complete" : undefined)} today={p.today} onChange={p.onSetDates} />;
      case "repeat":
        return <RepeatPicker {...how} anchorRef={anchorRef} tier="detached" value={item.repeat ?? null} anchor={item.due} today={p.today} onChange={p.onSetRepeat} />;
      case "labels":
        return p.inbox ? null : <LabelPicker {...how} anchorRef={anchorRef} tier="detached" labels={p.labels} value={item.labelIds} onChange={p.onSetLabels} onCreateLabel={p.onCreateLabel} onEditLabel={p.onEditLabel} onDeleteLabel={p.onDeleteLabel} />;
      case "assignees":
        return p.inbox ? null : <MemberPicker {...how} anchorRef={anchorRef} tier="detached" members={members} value={item.assigneeIds} onChange={p.onSetAssignees} />;
    }
  };
  /** The aside's fields: list · Status · Priority │ Dates · Repeat · Labels · Assignees │ Attachment · Cover · Relations │ Watch */
  const fields = (
    <>
      {fieldPicker(p.inbox ? "project" : "list")}
      {fieldPicker("status")}
      {fieldPicker("priority")}
      <div className="td-aside-divider" />
      {fieldPicker("dates")}
      {fieldPicker("repeat")}
      {fieldPicker("labels")}
      {fieldPicker("assignees")}
      <div className="td-aside-divider" />
      <Button ref={asideButton} variant="outline" icon="paperclip" className="td-aside-btn" disabled={!p.onAddFiles} aria-haspopup="dialog" onClick={(e) => openAttach(e.currentTarget)}>
        Attachment
      </Button>
      <CoverPicker block tier="detached" cover={item.cover} images={files.filter((f) => isImageFile(f) && f.src).map((f) => ({ id: f.id, name: f.name, src: f.thumb ?? f.src!, thumbhash: f.preview?.thumbhash }))} onChange={p.onSetCover} onUpload={p.onAddFiles ? (f) => p.onAddFiles?.([f], { cover: true }) : undefined} />
      <RelationButton block tier="detached" items={others} exclude={p.relations.map((r) => r.item.id)} onAdd={p.onAddRelation} />
      {p.onToggleWatch ? (
        <>
          <div className="td-aside-divider" />
          <Button variant="outline" icon={item.watching ? "eye" : "eye-off"} aria-pressed={!!item.watching} title={item.watching ? "You get notified about changes to this Item" : "Get notified about changes to this Item"} className="td-aside-btn" onClick={() => p.onToggleWatch?.(!item.watching)}>
            {item.watching ? "Watching" : "Watch"}
          </Button>
        </>
      ) : null}
    </>
  );
  /** The sheet's Details line: the values those fields have set, in their order */
  const priorityOption = item.priority ? PRIORITY_OPTIONS.find((o) => o.value === item.priority) : undefined;
  const datesText = formatDateRange(item.due ? null : item.start, item.due, item.dueTime, { today: p.today, year: "auto" });
  const summary = (
    <ItemDetailsSummary
      controls={fieldsId}
      open={detailsOpen}
      onToggle={() => setDetailsOpen(!detailsOpen)}
      onPick={pickField}
      list={p.inbox ? "inbox" : currentList ? { name: currentList.name, ...listGlyph(currentList) } : null}
      status={lock === "byList" || status === NO_VALUE || !statusOption ? null : { name: statusName, icon: statusOption.icon ?? "circle" }}
      priority={priorityOption ? { name: priorityOption.label ?? item.priority ?? "", color: priorityOption.iconColor ?? "currentColor" } : null}
      dates={datesText ? { text: datesText, short: formatDateRange(item.due ? null : item.start, item.due, null, { today: p.today, year: "auto" }), due: !!item.due, state: item.due ? item.dueState ?? (item.done ? "complete" : "default") : "default" } : null}
      repeat={item.repeat ? describeRepeat(item.repeat, item.due) : null}
      labels={p.inbox ? [] : item.labelIds.flatMap((id) => p.labels.filter((l) => l.id === id))}
      assignees={p.inbox ? [] : item.assigneeIds.flatMap((id) => members.filter((m) => m.id === id))}
    />
  );

  const title = (
    <div
      className="td-modal-title-area"
      title={titleEdit == null ? "Click to edit title" : undefined}
      // Editing, a press beside the field keeps it open and focused
      onMouseDown={(e) => titleEdit != null && e.target !== titleField.current && e.preventDefault()}
      onClick={(e) => {
        const heading = titleRef.current;
        if (titleEdit != null || !heading) return;
        // The caret goes where the click landed, as in any text field: selecting the whole title meant a second click
        // to place it. A keyboard rename (E, the menu) still selects it all.
        // A click above or below the lines counts as one on the nearest line.
        const box = heading.getBoundingClientRect();
        titleCaret.current = titleOffsetAt(heading, item.title, e.clientX, Math.min(Math.max(e.clientY, box.top + 1), box.bottom - 1));
        setTitleEdit(item.title);
      }}
    >
      <h2 ref={titleRef} tabIndex={-1} dir="auto" className={"td-modal-title" + (titleEdit != null ? " is-editing" : "")}>
        {titleEdit == null ? (
          titleText(item.title)
        ) : (
          <textarea
            ref={titleField}
            autoFocus
            rows={1}
            value={titleEdit}
            aria-label="Item title"
            dir="auto"
            className="td-modal-title-input"
            // Rename: the whole title selected, so typing replaces it and ← / → keep it; a click places the caret instead
            onFocus={(e) => titleCaret.current == null && e.currentTarget.select()}
            // A title is one line: a pasted line break becomes a space
            onChange={(e) => {
              const { value, selectionStart } = e.target;
              const oneLine = (v: string) => v.replace(/\s*[\r\n]+\s*/g, " ");
              if (/[\r\n]/.test(value)) titleCaret.current = oneLine(value.slice(0, selectionStart)).length;
              setTitleEdit(oneLine(value));
            }}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (!isComposing(e)) commitTitle();
              } else if (e.key === "Escape") {
                e.stopPropagation();
                leavingTitle();
                setTitleEdit(null);
              } else if (e.key.length === 1) e.stopPropagation();
            }}
          />
        )}
      </h2>
    </div>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      aria-label={item.title}
      // Focus starts on the title (the rename field when the Item opened for a rename), not on the first corner
      // button: a ring on "Copy Item link" read as selected and ↵ copied a link. That first focus
      // shows no ring (data-quiet, until the title loses focus); focus coming back to it later, as after a rename, does.
      initialFocus={() => {
        const h = titleRef.current;
        const field = h?.querySelector("textarea");
        if (field || !h) return field ?? null;
        h.dataset.quiet = "";
        h.addEventListener("blur", () => delete h.dataset.quiet, { once: true });
        return h;
      }}
      // Suggest shortcuts: the open Item's keys while keyboard focus is in it (ShortcutHint › overlay-focus)
      rootProps={{ ...dropHandlers, "data-td-hint": "overlay-focus" }}
      cover={item.cover ? (item.cover.src ? { src: item.cover.src, preview: item.cover.preview } : { color: item.cover.color ?? "var(--surface-cover)" }) : null}
      corner={
        <>
          {item.itemId ? (
            // As on a card and a row: the key copies itself, and its glyph shows beside it without moving it
            <button type="button" className={"td-modal-key is-copy" + (keyCopied !== "idle" ? " is-copied" : "")} data-on-dark={onDark ? "true" : undefined} title={keyCopied === "failed" ? COPY_FAILED : `Click to copy ${item.itemId}`} aria-label={`Copy ${item.itemId}`} onClick={() => void copyKey(item.itemId!)}>
              <span className="td-modal-key-icon" aria-hidden>
                <Icon name={copyIcon(keyCopied, "copy")} size={12} />
              </span>
              {item.itemId}
            </button>
          ) : null}
          <IconButton name={copyIcon(linkCopied, "link")} label="Copy Item link" tooltip={linkCopied === "failed" ? COPY_FAILED : "Copy Item link"} iconSize={16} variant={cornerVariant} onClick={copyLink} />
          <MenuButton label="Item options" variant={cornerVariant} tier="detached" width={menuWidth} onOpenChange={(o) => !o && drill.back()} shouldClose={drill.shouldClose}>
            {(close) =>
              menuView === "export" && p.onExport ? (
                <ExportMenu
                  scope="item"
                  subitems={item.subitems.length}
                  comments={p.comments.length > 0}
                  onBack={drill.back}
                  onExport={(f) => {
                    close();
                    p.onExport?.(f);
                  }}
                  onPrint={p.onPrint ? () => {
                    close();
                    p.onPrint?.();
                  } : undefined}
                  printShortcut={`${SHORTCUTS.modLabel} P`}
                />
              ) : (menuView === "move" || menuView === "copy") && (menuView === "copy" ? p.onCopyToProject : p.onMoveToProject) ? (
                transferPicker(menuView, drill.back, close)
              ) : menuView === "subitem" && p.onMakeSubitemOf ? (
                <MakeSubitemDrill
                  onBack={drill.back}
                  moving={!!item.parentId}
                  items={item.parentId ? others.filter((it) => it.id !== item.parentId) : others}
                  onPick={(t) => {
                    close();
                    p.onMakeSubitemOf?.(t);
                  }}
                />
              ) : (
                <>
                  {p.onMoveToProject ? (
                    <MenuItem icon="folder-input" drill onSelect={() => drill.setView("move")}>
                      Move to Project…
                    </MenuItem>
                  ) : null}
                  <MenuItem icon="copy" onSelect={() => p.onMenuAction("duplicate")}>
                    Duplicate
                  </MenuItem>
                  {p.onCopyToProject ? (
                    <MenuItem icon="folder-output" drill onSelect={() => drill.setView("copy")}>
                      Copy to Project…
                    </MenuItem>
                  ) : null}
                  {item.parentId && p.onConvertToItem ? (
                    <MenuItem icon="arrow-up-from-line" onSelect={p.onConvertToItem}>
                      Convert to Item
                    </MenuItem>
                  ) : null}
                  {p.onMakeSubitemOf ? (
                    <MenuItem icon="corner-down-right" drill={!subitemBlocked} disabled={subitemBlocked} trailing={subitemBlocked ? "has Subitems" : undefined} onSelect={() => drill.setView("subitem")}>
                      {item.parentId ? "Move to another Item…" : "Make Subitem of…"}
                    </MenuItem>
                  ) : null}
                  <MenuItem icon="share-2" onSelect={() => p.onMenuAction("share")}>
                    Share
                  </MenuItem>
                  {p.onExport ? (
                    <MenuItem icon="file-output" drill onSelect={() => drill.setView("export")}>
                      Export…
                    </MenuItem>
                  ) : null}
                  <MenuDivider />
                  {/* Closing as Canceled never moves the Item, so it stays here even where its List sets the Status (ADR 0012) */}
                  {p.item.done && p.item.status === "CANCELED" ? (
                    <MenuItem icon="rotate-ccw" onSelect={() => p.onMenuAction("reopen")}>
                      Reopen
                    </MenuItem>
                  ) : (
                    <MenuItem icon="circle-x" onSelect={() => p.onMenuAction("cancel")}>
                      Cancel Item
                    </MenuItem>
                  )}
            <MenuItem icon="archive" onSelect={() => p.onMenuAction("archive")}>
              Archive
            </MenuItem>
                  <MenuItem icon="trash-2" danger onSelect={() => p.onMenuAction("delete")}>
                    Delete
                  </MenuItem>
                </>
              )
            }
          </MenuButton>
          <IconButton name="x" label="Close" variant={cornerVariant} onClick={onClose} />
        </>
      }
      aside={
        sheet ? (
          // The sheet: a notification's link, the Details line, then the fields it opens
          <div className="td-item-details">
            {about ? <div className="td-item-details-about">{about}</div> : null}
            {summary}
            <div className="td-aside-stack" id={fieldsId} hidden={!detailsOpen}>
              {fields}
            </div>
            {folded && !detailsOpen ? fieldPicker(folded, true) : null}
          </div>
        ) : (
          <div className="td-aside-stack">
            {about}
            {fields}
          </div>
        )
      }
    >
      <DropOverlay active={dragging} hint="Images can become the cover" />
      <div className="td-overlay-main">
        <div className="td-overlay-description">
          <DescriptionEditor value={item.description ?? ""} members={members} onOpenKey={p.onOpenKey} onChange={p.onSetDescription} onDraft={(description) => updateDrafts({ description })} initialDraft={p.drafts?.description} saveRef={saveDescription} onSuggestShortcut={p.onSuggestShortcut} />
        </div>
        {item.subitems.length ? (
          <div className="td-overlay-subitems">
            <Checklist items={item.subitems} onToggle={p.onToggleSubitem} onReorder={p.onReorderSubitem} onAddItem={addSubitem} addOpen={addOpen} addDraft={subDraft} onAddDraft={setSubDraft} onAddClose={() => setAddOpen(false)} onOpenItem={p.onOpenSubitem} onConvertItem={p.onConvertSubitem} onMoveItem={p.onMoveSubitem} moveTargets={others} onDeleteItem={p.onDeleteSubitem} onDelete={p.onDeleteSubitems} />
          </div>
        ) : (
          <div className="td-overlay-addsub">
            <ChecklistAddRow onCommit={addSubitem} onDraft={setSubDraft} />
          </div>
        )}
        {p.detailsState === "loading" ? (
          <div className="td-overlay-details-state" role="status" aria-busy="true">
            <span className="td-sr-only">Loading Comments, files and links</span>
            <Skeleton width="55%" />
            <Skeleton width="35%" />
          </div>
        ) : p.detailsState ? (
          <div className="td-overlay-details-state">
            <InlineError message={`Couldn't load Comments, files and links. ${p.detailsState.error}`} />
            <Button variant="outline" icon="refresh-cw" onClick={p.detailsState.onRetry}>
              Retry
            </Button>
          </div>
        ) : null}
        {files.length || links.length || p.onAddFiles ? (
          <ItemSection icon="paperclip" title="Attachments" className={files.length || links.length || landing ? undefined : "td-item-section-hidden"} action={p.onAddFiles ? <Button ref={addButton} aria-haspopup="dialog" onClick={(e) => openAttach(e.currentTarget)}>Add</Button> : null}>
            <AttachmentList
              files={files}
              links={links}
              onLinkAction={p.onLinkAction}
              onEmptied={() => focusAttach()}
              onOfferLink={p.onAttachLink ? (f, from) => openAttach(from, f) : undefined}
              pickerRef={pickerRef}
              onAdd={p.onAddFiles ? (fs) => p.onAddFiles?.(fs) : undefined}
              onOpen={p.onAttachmentAction ? (id) => p.onAttachmentAction?.(id, "open") : undefined}
              onDownload={p.onAttachmentAction ? (id) => p.onAttachmentAction?.(id, "download") : undefined}
              onMakeCover={(id) => {
                const f = files.find((x) => x.id === id);
                if (f?.src) p.onSetCover({ src: f.src, attachmentId: f.id });
              }}
              onRemoveCover={() => p.onSetCover(null)}
              onRename={p.onAttachmentAction ? (id, n) => p.onAttachmentAction?.(id, "rename", n) : undefined}
              onDelete={p.onAttachmentAction ? (id) => p.onAttachmentAction?.(id, "delete") : undefined}
              onRetry={p.onAttachmentAction ? (id) => p.onAttachmentAction?.(id, "retry") : undefined}
              onDismiss={p.onAttachmentAction ? (id) => p.onAttachmentAction?.(id, "dismiss") : undefined}
            />
          </ItemSection>
        ) : null}
        {/* In place of a too-large file its row goes as the panel closes, so the panel has nothing to fade out beside: it goes at once */}
        {p.onAttachLink && (attach.open || !tooLarge) ? (
          <AttachPanel
            key={tooLarge?.id ?? "add"}
            open={attach.open}
            onOpenChange={attach.setOpen}
            anchorRef={attachFrom}
            finalFocus={() => false}
            name={tooLarge?.name}
            onAttach={(link) => {
              const problem = p.onAttachLink?.(link, tooLarge?.id);
              // The failed row and its button go with it, a moment before the link's row comes
              if (!problem && tooLarge) {
                attachFrom.current = null;
                setLanding(true);
              }
              return problem;
            }}
            onUpload={p.onAddFiles && !tooLarge ? () => pickerRef.current?.() : undefined}
            uploadHint={p.uploadHint}
          />
        ) : null}
        {p.relations.length ? <RelationsSection relations={p.relations} items={others} excludeIds={[item.id]} onAdd={p.onAddRelation} onRemove={p.onRemoveRelation} onOpen={p.onOpenItem} /> : null}
        <div className="td-activity">
          <div className="td-activity-head">
            <Icon name="activity" size={20} className="td-activity-glyph" />
            <span className="td-activity-title">Activity</span>
            <IconButton ref={searchButton} name="search" label="Search activity" tooltip="Search activity" aria-expanded={searchOpen} onClick={() => setSearchOpen(true)} />
            {searchOpen ? (
              <div className="td-activity-search" ref={searchRef} onBlur={(e) => {
                if (!query.trim() && !e.currentTarget.contains(e.relatedTarget)) setSearchOpen(false);
              }}>
                <TextField icon="search" placeholder="Search activity…" aria-label="Search activity" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    leavingSearch();
                    setSearchOpen(false);
                    setQuery("");
                  } else if (e.key.length === 1) e.stopPropagation();
                }} />
              </div>
            ) : null}
          </div>
          <CommentComposer value={draft} onChange={(v) => { updateDrafts({ comment: v }); setSendError(null); }} members={members} onSubmit={(t) => void send(t)} pending={sending !== null && sending === draft.trim()} error={sendError} replyTo={replyTo?.author ?? null} onCancelReply={() => updateDrafts({ replyTo: null })} />
          {q && !feed.length && !creation ? <p role="status">No activity matches</p> : null}
          {feed.map(({ comment: c, change: a }) => c ? (
            <Comment
              key={c.id}
              author={c.author}
              src={c.src}
              color={c.color}
              meta={c.meta} at={c.at}
              text={c.text}
              edited={c.edited}
              members={members}
              reactions={c.reactions}
              mine={c.authorId === p.currentUserId}
              onOpenKey={p.onOpenKey}
              onReact={(e) => p.onReactComment(c.id, e)}
              onEdit={(t) => p.onEditComment(c.id, t)}
              onEditing={(save) => { if (save) commentEdits.current.set(c.id, save); else commentEdits.current.delete(c.id); }}
              onDelete={() => p.onDeleteComment(c.id)}
              onReply={() => {
                const m = members.find((x) => x.id === c.authorId);
                const h = `@${m ? mentionHandle(m) : c.author.split(/\s+/)[0]} `;
                updateDrafts({ replyTo: { id: c.id, author: c.author }, comment: draft.startsWith(h) ? draft : h + draft });
              }}
            />
          ) : a ? (
            <Comment key={a.id} author={a.author} source={a.source} src={a.src} color={a.color} meta={a.meta} at={a.at} variant="activity">
              {a.text}
            </Comment>
          ) : null)}
          {cut < timeline.length ? <ActivityMore hidden={timeline.length - cut} rows=":scope > .td-comment" onShow={() => setAllActivity(true)} /> : null}
          {creation ? (
            <div className="td-activity-creation">
              <Comment author={creation.author} source={creation.source} src={creation.src} color={creation.color} meta={creation.meta} at={creation.at} variant="activity" edited={creation.edited} action={p.creator ? <CreatorPicker key={item.id} {...p.creator} /> : undefined}>
                {creation.text}
              </Comment>
            </div>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
