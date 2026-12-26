// ItemOverlayScreen — the item overlay on real data: the item from the project's items, its details
// (comments, relations, watching), the project's activity filtered to it, and every edit as a mutation.
// Undoable outcomes (archive, delete, duplicate) raise the one Toast. Spec: DESIGN.md › Item overlay.
import { useNavigate } from "@tanstack/react-router";
import { useContext, useEffect, useMemo, useRef, useState } from "react";

import { errorMessage, explain, type Item, type Label } from "../data/api";
import { useAddComment, useAddRelation, useDeleteComment, useEditComment, useReactComment, useRemoveRelation, useSetWatching } from "../data/itemContent";
import { newId, scopeOf, useCreateItem, useSetItemAssignees, useSetItemLabels, useUpdateItem } from "../data/mutations";
import { keys, useActivity, useItemDetails } from "../data/queries";
import { attachmentThumbUrl, attachmentUrl, useAttachmentMutations } from "../data/attachments";
import { authorHandle, commentTimeOf, storedComments } from "../../shared/projectDoc/model";
import { linkName, MAX_LINKS_PER_ITEM, TOO_MANY_LINKS } from "../../shared/attachmentLinks";
import { formatLimit } from "../../shared/uploads";
import { useMe } from "../data/account";
import { queryClient } from "../queryClient";
import { activityCredit } from "../../shared/activityCredit";
import { DeferItemOverlay } from "./FirstAppearance";
import { downloadDoc, downloadText, fetchProjectFile, fileSlug, itemToDoc, itemToMarkdown, itemsToCsv, runDownload, selectionDoc } from "./exportData";
import { useProjectActions } from "./useProjectActions";
import { useProjectPicker } from "./useProjectPicker";
import { formatDate, formatRelative } from "../design/core/dates";
import type { IconName } from "../design/core/Icon";
import type { AttachmentFile } from "../design/overlay/Attachments";
import { ItemOverlay, type OverlayActivity, type OverlayItem } from "../design/overlay/ItemOverlay";
import { useDrafts } from "./drafts";
import { neighbourItemId } from "./itemStep";
import { noteListUsed } from "./lastList";
import { MissingItem } from "./MissingItem";
import { attachFiles, dismissUpload, retryUploads, UPLOAD_FAILED, useAutoCover, usePendingUploads } from "./uploads";
import { copyAndNotify, quote, useFeedback } from "./feedback";
import { agentsToOffer, itemCreation } from "./itemCreation";
import { itemFeedText } from "./itemFeedText";
import { avatarColorVar, coverOf, dueStateOf, keyOf, pickableItems, pickableMember, type Person } from "./items";
import { useToday } from "./today";
import { peopleOf, useCurrentUser, useProjectReadOnly, type ItemContainer } from "./session";

export interface ItemOverlayScreenProps {
  /** null: an Inbox item (`project` is then `inboxContainer`) */
  projectId: string | null;
  project: ItemContainer;
  items: Item[];
  labels: Label[];
  itemId: string;
  editTitle?: boolean;
  /** Opened with C: the comment field takes focus */
  focusComment?: boolean;
  onClose: () => void;
  onOpen: (id: string, edit?: boolean) => void;
  onSuggestShortcut?: (id: string, delay?: number) => void;
  /** An Inbox notification: the Item or Project it is about (ItemOverlay `about`) */
  about?: { label: string; onOpen: () => void };
}

/** The overlay for an item among the live items on screen; otherwise why it is not there (MissingItem). */
export function ItemOverlayScreen(props: ItemOverlayScreenProps) {
  if (useContext(DeferItemOverlay)) return null;
  const item = props.items.find((it) => it.id === props.itemId);
  if (!item) return <MissingItem itemId={props.itemId} projectId={props.projectId} onClose={props.onClose} />;
  return <ItemOverlayBody {...props} item={item} />;
}

function ItemOverlayBody({ projectId, project, items, labels, itemId, item, editTitle, focusComment, onClose, onOpen, onSuggestShortcut, about }: ItemOverlayScreenProps & { item: Item }) {
  const details = useItemDetails(itemId);
  const activity = useActivity(projectId ?? "");
  const scope = useMemo(() => scopeOf(projectId), [projectId]);
  const updateItem = useUpdateItem(scope);
  const createItem = useCreateItem(scope);
  const setLabels = useSetItemLabels(scope);
  const setAssignees = useSetItemAssignees(scope);
  const autoCover = useAutoCover(scope);
  const addComment = useAddComment(itemId);
  const editComment = useEditComment(itemId);
  const deleteComment = useDeleteComment(itemId);
  const reactComment = useReactComment(itemId);
  const setWatching = useSetWatching(itemId);
  const addRelation = useAddRelation(itemId);
  const removeRelation = useRemoveRelation(itemId);
  const files = useAttachmentMutations(itemId, projectId);
  const uploads = usePendingUploads(itemId);
  const actions = useProjectActions(projectId, project, items, labels);
  const navigate = useNavigate();
  const picker = useProjectPicker(projectId ?? "");
  const notify = useFeedback((s) => s.notify);
  const [now] = useState(() => new Date());
  const today = useToday();
  const { user } = useCurrentUser();
  const me = useMe();
  const readOnly = useProjectReadOnly(project);
  const people: Person[] = useMemo(() => peopleOf(project), [project]);
  const personOf = (id: string) => people.find((p) => p.id === id);
  // Drafts remain reactive so restored queue confirmations update the open composer.
  const drafts = useDrafts((state) => state.byItem[itemId]);
  const keepDrafts = useDrafts((s) => s.set);
  // One id per comment draft: resending after a failure cannot post it twice.
  const commentId = useRef(drafts?.commentId ?? newId());
  // Ids of comments still on their way. A new comment sent meanwhile gets an id of its own; reusing the in-flight one
  // would make the server take it for a resend of the first and keep only one of the two.
  const sendingIds = useRef(new Set<string>());
  /** The next comment gets an id of its own, kept with the draft (if there is one) so a reload resends under it. */
  const renewCommentId = () => {
    commentId.current = newId();
    const latest = useDrafts.getState().byItem[itemId];
    if (latest) keepDrafts(itemId, { ...latest, commentId: commentId.current });
  };
  const addCommentNow = (body: string, replyToId?: string) => {
    if (sendingIds.current.has(commentId.current)) renewCommentId();
    const id = commentId.current;
    sendingIds.current.add(id);
    return addComment.mutateAsync({ id, body, replyToId, quiet: true }).then(() => {
      if (commentId.current === id) renewCommentId();
    }).finally(() => sendingIds.current.delete(id));
  };
  useEffect(() => {
    const submitted = details.data?.comments.find((comment) => comment.id === drafts?.commentId && comment.version > 0);
    if (!submitted) return;
    commentId.current = newId();
    const unchanged = drafts?.comment?.trim() === submitted.body.trim();
    keepDrafts(itemId, { ...drafts, ...(unchanged ? { comment: "", replyTo: null } : {}), commentId: commentId.current });
  }, [details.data?.comments, drafts, itemId, keepDrafts]);

  // An open Item makes its List the one last used there: A puts the next new Item beside it (lastList.ts).
  useEffect(() => {
    if (projectId) noteListUsed(projectId, item.listId);
  }, [projectId, item.listId]);
  const listName = (id: string) => project.lists.find((l) => l.id === id)?.name;
  const subitems = items.filter((it) => it.parentItemId === item.id).sort((a, b) => a.position - b.position);
  const projectItems = pickableItems(items, project);
  const links = item.syncExtra?.attachments ?? [];
  /** The Item's links as they are now, not as this render saw them: an Undo runs later */
  const linksNow = () => queryClient.getQueryData<Item[]>(keys.items(scope))?.find((it) => it.id === item.id)?.syncExtra?.attachments ?? links;
  const overlayItem: OverlayItem = {
    id: item.id,
    itemId: keyOf(item, project.keyPrefix),
    title: item.title,
    description: item.description,
    listId: item.listId,
    parentId: item.parentItemId,
    status: item.status,
    done: item.done,
    priority: item.priority,
    start: item.startDate,
    due: item.dueDate,
    dueTime: item.dueTime,
    dueState: dueStateOf(item, today),
    repeat: item.repeatRule,
    labelIds: item.labelIds,
    assigneeIds: item.assigneeIds,
    cover: coverOf(item, details.data?.attachments),
    watching: details.data?.watching ?? false,
    subitems: subitems.map((s) => ({ id: s.id, text: s.title, done: s.done, itemId: keyOf(s, project.keyPrefix) })),
    links,
    attachments: (details.data?.attachments ?? []).map((a): AttachmentFile => ({ id: a.id, name: a.name, size: a.size, mime: a.mime, src: attachmentUrl(a.id), thumb: attachmentThumbUrl(a.id), url: attachmentUrl(a.id, true), preview: a.thumbhash && a.width && a.height ? { thumbhash: a.thumbhash, width: a.width, height: a.height } : undefined, noPreview: a.thumbhash === "", meta: `Added ${formatDate(a.createdAt, { year: "auto", today: now })}`, isCover: item.cover?.attachmentId === a.id })).concat(
      uploads.filter((u) => !details.data?.attachments.some((a) => a.id === u.attachmentId)).map((u) => ({ id: u.key, name: u.file.name, size: u.file.size, mime: u.file.type, progress: u.error ? undefined : u.progress, error: u.error, retriable: u.retriable, offerLink: u.noRoom })),
    ),
  };
  const exportCtx = { prefix: project.keyPrefix, labels, people, listName: (id: string) => listName(id) ?? "" };
  const comments = (details.data?.comments ?? []).map((c) => {
    const author = personOf(c.authorId);
    const by = (emoji: string) => c.reactions.filter((r) => r.emoji === emoji).map((r) => personOf(r.userId)?.name ?? "Someone");
    const emojis = [...new Set(c.reactions.map((r) => r.emoji))];
    return { id: c.id, author: author?.name ?? "Someone", authorId: c.authorId, src: author?.image ?? undefined, color: avatarColorVar(author?.avatarColor), meta: formatRelative(c.createdAt, now), at: String(c.createdAt), text: c.body, edited: !!c.editedAt, reactions: emojis.map((e) => ({ emoji: e, count: by(e).length, mine: c.reactions.some((r) => r.emoji === e && r.userId === user?.id), by: by(e) })) };
  });
  // A comment shows as itself in this feed: its "commented on …" entry is for the Project's Log. The
  // Item is the subject here, so a line drops its title (itemFeedText).
  const feed = activity.data ?? [];
  // The "added" row stands for its Log entry, wherever that is, and says who created the Item (itemCreation.ts).
  const creation = projectId ? itemCreation(item, details.data?.creation, feed, people) : null;
  const activityRows: OverlayActivity[] = feed.filter((a) => a.itemId === item.id && a.type !== "comment" && a.id !== creation?.entryId).map((a) => {
    const { actor, ...source } = activityCredit(a.actor?.name, a.via);
    return { id: a.id, author: actor, source, src: a.actor?.image ?? undefined, color: a.actor ? avatarColorVar(a.actor.avatarColor) : undefined, meta: formatRelative(a.createdAt, now), at: String(a.createdAt), text: itemFeedText(a.text, item.title) };
  });
  if (creation) activityRows.push({ id: "creation", creation: true, author: creation.author, source: creation.source, src: creation.person?.image ?? undefined, color: creation.person ? avatarColorVar(creation.person.avatarColor) : undefined, meta: formatRelative(creation.at, now), at: creation.at, text: itemFeedText(creation.text, item.title), edited: creation.edited });
  // A reply this device stored before related Items carried a state has none: live.
  const relations = (details.data?.relations ?? []).map((r) => ({ type: r.type, away: r.item.state === "archived" || r.item.state === "deleted" ? r.item.state : undefined, item: { id: r.item.id, title: r.item.title, itemId: keyOf(r.item, project.keyPrefix), listName: listName(r.item.listId), status: r.item.status, done: r.item.done } }));
  const patch = (changes: Parameters<typeof updateItem.mutate>[0] extends infer V ? Omit<V, "id"> : never) => updateItem.mutate({ id: item.id, ...changes });
  /** A save the overlay waits on: it keeps the draft and shows this reason when the request fails. */
  const saving = (request: Promise<unknown>) => request.catch(explain);
  const openKey = (key: string) => {
    const target = items.find((it) => keyOf(it, project.keyPrefix) === key);
    if (target) onOpen(target.id);
  };

  return (
    <ItemOverlay
      open
      item={overlayItem}
      lists={project.lists.filter((l) => !l.hidden).map((l) => ({ id: l.id, name: l.name, icon: l.icon as IconName | null, statusRole: l.statusRole }))}
      labels={labels}
      members={people.map(pickableMember)}
      currentUserId={user?.id ?? ""}
      comments={comments}
      activity={activityRows}
      creator={creation && !readOnly ? { value: creation.value, people: [...people, ...creation.others].map(pickableMember), agents: agentsToOffer(items), onChange: (value) => patch({ creator: creation.toSave(value) }) } : undefined}
      relations={relations}
      detailsState={details.data ? undefined : details.isError ? { error: errorMessage(details.error), onRetry: () => void details.refetch() } : "loading"}
      projectItems={projectItems}
      autoEditTitle={editTitle}
      autoFocusComment={focusComment}
      onStep={(step) => {
        const next = neighbourItemId(itemId, step);
        if (next) onOpen(next);
      }}
      onItemKey={(action) => {
        actions.onItemKey(item.id, action);
        if (action === "archive") onClose();
      }}
      today={today}
      inbox={!projectId}
      about={about}
      onClose={onClose}
      onRename={(title) => saving(updateItem.mutateAsync({ id: item.id, title, quiet: true }))}
      linkStatuses={!!projectId && project.linkStatuses}
      onManageLinks={projectId ? () => void navigate({ to: "/projects" }) : undefined}
      // New List: for those who may add Lists here (members other than Viewers, as the server checks)
      onCreateList={projectId && !readOnly ? (name) => actions.moveToNewList(item.id, name) : undefined}
      // To the end of the list, with the undoable toast a board move raises ("— Status set to Doing").
      onMoveToList={(listId) => actions.move(item.id, { listId, position: items.filter((it) => it.listId === listId && !it.parentItemId).length })}
      // Done on a recurring item completes its occurrence; any other Status is set as given and never moves the item.
      onSetStatus={(status) => (status === "DONE" && item.repeatRule && item.dueDate ? actions.setDone(item.id, true) : actions.quickEdit.setStatus(item.id, status, item.status))}
      onSetPriority={(priority) => patch({ priority })}
      onSetDates={(v) => patch({ startDate: v.start, dueDate: v.due, dueTime: v.time })}
      onSetRepeat={(rule) => patch({ repeatRule: rule })}
      onSetLabels={(labelIds) => setLabels.mutate({ id: item.id, labelIds })}
      {...actions.labelHandlers}
      onSetAssignees={(userIds) => setAssignees.mutate({ id: item.id, userIds })}
      onSetCover={(cover) => patch({ cover: cover ? (cover.src ? { attachmentId: cover.attachmentId } : { color: cover.color?.replace(/^var\(--label-([a-z]+)\)$/, "$1") }) : null })}
      onToggleWatch={projectId && details.data ? (watching) => setWatching.mutate({ watching }) : undefined}
      onSetDescription={(description) => saving(updateItem.mutateAsync({ id: item.id, description, quiet: true }))}
      onAddSubitem={(title) => createItem.mutate({ id: newId(), title, listId: item.listId, parentItemId: item.id })}
      onToggleSubitem={(id, done) => actions.setDone(id, done)}
      onReorderSubitem={(id, index) => actions.reorderSubitem(item.id, id, index)}
      onOpenSubitem={(id) => onOpen(id)}
      onConvertSubitem={actions.convertSubitem}
      onMoveSubitem={(id, target) => actions.moveSubitem(id, target.id)}
      onDeleteSubitem={(id) => void actions.remove(id)}
      onDeleteSubitems={() => void actions.removeMany(subitems.map((s) => s.id), "subitem")}
      onAddRelation={(type, target) => addRelation.mutate({ type, targetId: target.id })}
      onRemoveRelation={(type, targetId) => removeRelation.mutate({ type, targetId })}
      onOpenItem={(id) => onOpen(id)}
      onOpenKey={openKey}
      onAddComment={(body, replyToId) => saving(addCommentNow(body, replyToId))}
      onEditComment={(id, body) => saving(editComment.mutateAsync({ id, body, quiet: true }))}
      drafts={drafts}
      onDraftsChange={(d) => keepDrafts(item.id, { ...d, commentId: commentId.current })}
      onDeleteComment={(id) => deleteComment.mutate({ id })}
      onReactComment={(id, emoji) => reactComment.mutate({ id, emoji })}
      onMakeSubitemOf={(parent) => {
        if (item.parentItemId) actions.moveSubitem(item.id, parent.id);
        else actions.makeSubitemOf(item, parent);
        onClose();
      }}
      onConvertToItem={() => actions.convertSubitem(item.id)}
      onMenuAction={(action) => {
        if (action === "duplicate") void actions.copyItems([item.id], { projectId, listId: item.listId, name: null });
        else if (action === "cancel") actions.cancelItem(item.id);
        else if (action === "reopen") actions.setDone(item.id, false);
        else if (action === "archive") {
          actions.archive(item);
          onClose();
        } else if (action === "delete") {
          void actions.remove(item.id);
          onClose();
        } else if (action === "share") {
          void copyAndNotify(`${location.origin}${location.pathname}?item=${item.id}`, "Copied the Item link");
        }
      }}
      onAddFiles={(fs, opts) =>
        void attachFiles(item.id, projectId, fs).then((made) => {
          // Uploaded as the cover (the cover picker's Upload), or the first image when it has none.
          if (opts?.cover && made[0]) patch({ cover: { attachmentId: made[0].id } });
          else autoCover(item.id, made);
        })
      }
      onAttachmentAction={(id, action, arg) => {
        if (action === "retry") void retryUploads([id]).then((made) => autoCover(item.id, made));
        else if (action === "dismiss") dismissUpload(id);
        else if (action === "open") window.open(attachmentUrl(id), "_blank", "noopener");
        else if (action === "download") window.open(attachmentUrl(id, true), "_blank", "noopener");
        else if (action === "rename" && arg) files.rename.mutate({ id, name: arg });
        else if (action === "delete") {
          const f = details.data?.attachments.find((a) => a.id === id);
          files.remove.mutate({ id }, { onSuccess: () => notify({ message: `Deleted ${quote(f?.name ?? "the file")}`, icon: "trash-2" }) });
        }
      }}
      uploadHint={me.data ? `Up to ${formatLimit(me.data.uploads.maxFileBytes)} each` : undefined}
      // On a phone the panel is a sheet, and the toast that says why a file failed would cover its buttons
      onAttachOpen={() => useFeedback.getState().dismissTagged(UPLOAD_FAILED)}
      onAttachLink={(link, insteadOf) => {
        const held = linksNow();
        if (held.some((l) => l.url === link.url)) return "This link is already on the Item.";
        if (held.length >= MAX_LINKS_PER_ITEM) return TOO_MANY_LINKS;
        patch({ links: [...held, { ...link, image: false }] });
        if (insteadOf) dismissUpload(insteadOf);
        notify({ message: `Attached the link ${quote(link.label)}`, icon: "check" });
      }}
      onLinkAction={(index, action, name) => {
        const link = links[index];
        if (!link) return;
        if (action === "copy") return void copyAndNotify(link.url, "Copied the link");
        // Files can hold one address twice, so only the entry acted on changes: where it was, or where it is now
        const held = linksNow();
        const isIt = (l: (typeof held)[number]) => l.url === link.url && l.label === link.label;
        const at = held[index] && isIt(held[index]) ? index : held.findIndex(isIt);
        if (at < 0) return;
        if (action === "rename" && name) patch({ links: held.with(at, { ...link, label: name }) });
        else if (action === "remove") {
          patch({ links: held.toSpliced(at, 1) });
          notify({
            message: `Removed the link ${quote(linkName(link))}`,
            icon: "x",
            restore: () => {
              // Always written: right after the removal the list here may still hold the link
              const current = linksNow();
              const still = current.length >= held.length ? current.findIndex(isIt) : -1;
              const rest = still < 0 ? current : current.toSpliced(still, 1);
              return updateItem.mutateAsync({ id: item.id, links: rest.toSpliced(at, 0, link), quiet: true });
            },
          });
        }
      }}
      onExport={(format) => {
        const slug = fileSlug(`${keyOf(item, project.keyPrefix) ?? ""} ${item.title}`);
        const exported = () => notify({ message: `Exported ${quote(item.title)} as ${format.toUpperCase()}`, icon: "check" });
        if (format === "pdf") window.print();
        else if (format === "md") {
          downloadText(`${slug}.md`, itemToMarkdown(item, exportCtx, { subitems, attachments: [...(details.data?.attachments ?? []).map((a) => ({ name: a.name })), ...links.map((l) => ({ name: linkName(l), url: l.url }))], comments: comments.map((c) => ({ author: c.author, body: c.text, date: formatDate(c.at) })) }), "text/markdown");
          exported();
        } else if (format === "csv") {
          downloadText(`${slug}.csv`, itemsToCsv([item, ...subitems], exportCtx), "text/csv");
          exported();
        } else {
          // The todoi project file: in a Project, the Item picked from the Project's own document (its Subitems' Comments
          // too), as Export Project writes it. An Inbox Item from what's shown here: each Comment followed by
          // its replies, attachments as links back here.
          if (projectId) {
            runDownload(format, () => fetchProjectFile(projectId).then((file) => downloadDoc(slug, format, selectionDoc(file, [{ listId: item.listId, name: listName(item.listId) ?? "", items: [item] }], exportCtx, items, true))), exported);
            return;
          }
          const docComments = storedComments(details.data?.comments ?? [], (c) => {
            const by = personOf(c.authorId);
            return { author: by ? authorHandle(by.nickname || by.name) : null, at: commentTimeOf(new Date(c.createdAt)), text: c.body };
          }).map((x) => x.comment);
          const docAttachments = (details.data?.attachments ?? []).map((a) => ({ label: a.name, url: new URL(attachmentUrl(a.id), window.location.origin).href, image: !!a.mime?.startsWith("image/"), ...(item.cover?.attachmentId === a.id ? { cover: true } : {}) }));
          runDownload(format, () => downloadDoc(slug, format, itemToDoc("", item, exportCtx, { subitems, comments: docComments, attachments: [...docAttachments, ...links] })), exported);
        }
      }}
      onPrint={() => window.print()}
      projects={picker.projects}
      loadLists={picker.loadLists}
      onMoveToProject={(proj, list) => {
        void actions.transfer([item.id], proj, list, false);
        onClose();
      }}
      onCopyToProject={(proj, list) => void actions.transfer([item.id], proj, list, true)}
      onSuggestShortcut={onSuggestShortcut}
    />
  );
}
