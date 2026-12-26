// Attachments — rows of 64×48 thumbnail (image preview, or file glyph + mono extension), name, meta
// line, hover Open for images or Download for other files, and ⋯ (Download · Make / Remove cover · Rename · Delete);
// uploads show a progress bar in place of the meta (with Cancel), failed ones their reason with Retry and
// Remove, and one that was too large offers a link instead. Links to files kept elsewhere are rows of the same list
// (LinkRow): the service's mark in the tile, the name opening it in a new tab, where it is in the meta line.
// Images open the Lightbox. Files arrive from the
// aside button, the section's Add, a drop over the panel (DropOverlay) or a drop on a card / row.
import { isComposing } from "../core/shortcuts";
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type DragEvent, type RefObject } from "react";

import { linkInfo, linkName } from "../../../shared/attachmentLinks";
import { LIMITS } from "../../../shared/limits";
import { blockedAttachmentName, blockedRenameMessage, MAX_ATTACHMENT_NAME_LENGTH, type ImagePreview } from "../../../shared/uploads";

import { Button } from "../core/Button";
import { Icon, type IconName } from "../core/Icon";
import { IconButton } from "../core/IconButton";
import { MenuButton, MenuDivider, MenuItem } from "../core/Menu";
import { PreviewImage } from "../core/PreviewImage";
import { ProgressBar } from "../core/ProgressBar";
import { useReturnFocus } from "../core/returnFocus";
import { LinkMark } from "./LinkMark";
import "./Attachments.css";

export interface AttachmentFile {
  id: string;
  name: string;
  /** Inline URL (images preview from it) */
  src?: string;
  /** A smaller copy of an image for its tile; the full-size preview keeps src */
  thumb?: string;
  /** An image's ThumbHash and size: drawn until the tile or the full-size preview loads, and the latter's size before it does */
  preview?: ImagePreview;
  /** Named like an image, but the server could not read one in it (a damaged file; thumbhash ""): a file, then */
  noPreview?: boolean;
  /** Download URL */
  url?: string;
  size?: number;
  mime?: string | null;
  /** "Added Sep 12" */
  meta?: string;
  isCover?: boolean;
  /** 0–100 while uploading */
  progress?: number;
  /** Why the upload failed; the row offers Retry when `retriable` and Remove */
  error?: string;
  retriable?: boolean;
  /** It failed for its size or a full account: the row offers a link to it instead */
  offerLink?: boolean;
}

/** A link to a file kept elsewhere, or a path an imported file names (shown, never opened) */
export interface AttachmentLink {
  label: string;
  url: string;
}
export type LinkAction = "copy" | "rename" | "remove";

// The kinds todoi shows as images (shared/uploads › showsAsImage): PNG, JPEG, GIF and WebP, and SVG, which the server
// draws as a WebP for its tile, cover and preview (services/svgDrawing.ts) and gives as itself only to Download. An
// AVIF or BMP is served as a download, so it is a file here too, with its glyph and extension, never a blank image
// tile; so is a file whose image the server couldn't read or draw (`noPreview`).
const IMG = /\.(png|jpe?g|gif|webp|svg)$/i;
const IMG_TYPE = /^image\/(png|jpeg|gif|webp|svg\+xml)$/i;
/** Shown and opened as an image: a kind todoi previews, unless the server found no image in it (`noPreview`) */
export const isImageFile = (f: { mime?: string | null; name?: string; type?: string; noPreview?: boolean }) => !f.noPreview && (IMG_TYPE.test(f.mime ?? "") || IMG_TYPE.test(f.type ?? "") || IMG.test(f.name ?? ""));
export function formatBytes(n: number | null | undefined): string {
  if (n == null || isNaN(n)) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)} MB`;
}
const KIND: Record<string, [IconName, string]> = { pdf: ["file-text", "pdf"], doc: ["file-text", "doc"], docx: ["file-text", "doc"], md: ["file-text", "md"], txt: ["file-text", "txt"], csv: ["file-spreadsheet", "csv"], xls: ["file-spreadsheet", "xls"], xlsx: ["file-spreadsheet", "xls"], zip: ["file-archive", "zip"], mp4: ["file-video", "mp4"], mov: ["file-video", "mov"], mp3: ["file-audio", "mp3"], json: ["file-code-2", "json"], js: ["file-code-2", "js"], ts: ["file-code-2", "ts"], html: ["file-code-2", "html"] };
const kindOf = (name: string): [IconName, string] => {
  const ext = (name.split(".").pop() ?? "").toLowerCase();
  return KIND[ext] ?? ["file", ext.slice(0, 4) || "file"];
};

export interface AttachmentRowProps {
  file: AttachmentFile;
  onOpen?: () => void;
  onDownload?: () => void;
  onMakeCover?: () => void;
  onRemoveCover?: () => void;
  onRename?: (name: string) => void;
  onDelete?: () => void;
  onPreview?: () => void;
  /** Send a failed upload again */
  onRetry?: () => void;
  /** Attach a link in place of a file that was too large; `from` is the button, which the panel hangs from */
  onOfferLink?: (from: HTMLElement) => void;
  /** Cancel an upload in flight, or remove a failed one from the list */
  onDismiss?: () => void;
}

/** A name edited in its row: Enter or leaving it saves (`null`: left as it was), Esc doesn't. */
function NameField({ label, start, selectTo, onDone }: { label: string; start: string; selectTo?: number; onDone: (name: string | null) => void }) {
  const [name, setName] = useState(start);
  // Once: focus moving back to the row blurs the field that Enter or Esc has just closed
  const finished = useRef(false);
  const finish = (to: string | null) => {
    if (finished.current) return;
    finished.current = true;
    onDone(to);
  };
  const commit = () => finish(name.trim() && name.trim() !== start ? name.trim() : null);
  return (
    <input
      className="td-attachments-rename"
      autoFocus
      value={name}
      aria-label={label}
      onChange={(e) => setName(e.target.value)}
      onBlur={commit}
      onFocus={(e) => e.target.setSelectionRange(0, selectTo ?? e.target.value.length)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !isComposing(e)) {
          // Focus is back on ⋯ before the key finishes: unhandled, its Enter would open the menu
          e.preventDefault();
          commit();
        } else if (e.key === "Escape") {
          e.stopPropagation();
          finish(null);
        } else if (e.key.length === 1) e.stopPropagation();
      }}
    />
  );
}

export function AttachmentRow({ file, onOpen, onDownload, onMakeCover, onRemoveCover, onRename, onDelete, onPreview, onRetry, onOfferLink, onDismiss }: AttachmentRowProps) {
  const [renaming, setRenaming] = useState(false);
  const [renameError, setRenameError] = useState<string>();
  const [confirm, setConfirm] = useState(false);
  const img = isImageFile(file) && (file.src || file.url);
  const open = img && (onOpen || (file.src && (() => window.open(file.src, "_blank", "noopener"))));
  const download = onDownload || (file.url && (() => window.open(file.url, "_blank", "noopener")));
  const uploading = file.progress != null && file.progress < 100;
  const pending = uploading || !!file.error;
  const error = file.error ?? renameError;
  const [icon, ext] = kindOf(file.name);
  // Enter / Esc take the focused name field with them: focus returns to the row's ⋯ (Rename's menu).
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const leaving = useReturnFocus(renaming, menuTrigger);
  const rename = (t: string | null) => {
    if (t) {
      if (t.length > MAX_ATTACHMENT_NAME_LENGTH) setRenameError(`Use ${MAX_ATTACHMENT_NAME_LENGTH} characters or fewer for the file name.`);
      else if (blockedAttachmentName(t)) setRenameError(blockedRenameMessage(t));
      else onRename?.(t);
    }
    leaving();
    setRenaming(false);
  };
  // The name without its extension is what gets typed over
  const stem = file.name.lastIndexOf(".");
  const meta = [file.meta, file.size != null ? formatBytes(file.size) : null].filter(Boolean).join(" · ");
  return (
    <div className="td-attachments-row" role="listitem" data-uploading={uploading ? "true" : undefined} data-failed={file.error ? "true" : undefined}>
      <button type="button" className={"td-attachments-thumb" + (img ? " is-image" : "")} data-kind={img ? undefined : ext} aria-label={img ? `Preview ${file.name}` : file.name} tabIndex={img && onPreview && !pending ? 0 : -1} onClick={img && onPreview && !pending ? onPreview : undefined}>
        {img ? (
          <PreviewImage src={file.thumb ?? file.src ?? file.url!} thumbhash={file.preview?.thumbhash} alt="" />
        ) : (
          // The type badge is drawn from data-kind (Attachments.css): the button is named by the file.
          <Icon name={icon} size={20} />
        )}
      </button>
      <div className="td-attachments-main">
        {renaming ? (
          <NameField label="File name" start={file.name} selectTo={stem > 0 ? stem : undefined} onDone={rename} />
        ) : (
          <div className="td-attachments-name" title={file.name}>
            {file.name}
          </div>
        )}
        {error ? (
          <div className="td-attachments-meta td-attachments-error" role="alert">
            <Icon name="circle-alert" size={12} />
            <span title={error}>{error}</span>
          </div>
        ) : uploading ? (
          <div className="td-attachments-progress">
            <ProgressBar value={file.progress} height={4} color="var(--blue-500)" className="td-attachments-bar" aria-label={`Uploading ${file.name}`} />
            <span className="td-attachments-meta">{Math.round(file.progress!)}%</span>
          </div>
        ) : confirm ? (
          <div className="td-attachments-confirm">
            Delete this file?
            <Button
              variant="ghost"
              className="td-attachments-danger"
              onClick={() => {
                setConfirm(false);
                onDelete?.();
              }}
            >
              Delete
            </Button>
            <Button variant="ghost" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
          </div>
        ) : (
          <div className="td-attachments-meta">
            {meta ? <span>{meta}</span> : null}
            {file.isCover ? (
              <span className="td-attachments-cover">
                {meta ? "· " : null}
                <Icon name="image" size={12} /> Cover
              </span>
            ) : null}
          </div>
        )}
      </div>
      {pending ? (
        <div className="td-attachments-actions is-visible">
          {file.error && file.retriable && onRetry ? (
            <Button variant="ghost" icon="refresh-cw" onClick={onRetry}>
              Retry
            </Button>
          ) : null}
          {file.error && file.offerLink && onOfferLink ? (
            <Button variant="ghost" icon="link-2" aria-label={`Attach a link to ${file.name}`} aria-haspopup="dialog" onClick={(e) => onOfferLink(e.currentTarget)}>
              Attach a link
            </Button>
          ) : null}
          {onDismiss ? <IconButton name="x" label={file.error ? `Remove ${file.name}` : `Cancel uploading ${file.name}`} tooltip={file.error ? "Remove" : "Cancel upload"} size={28} iconSize={15} onClick={onDismiss} /> : null}
        </div>
      ) : !renaming && !confirm ? (
        <div className="td-attachments-actions">
          {open ? <IconButton name="external-link" label={`Open ${file.name}`} tooltip="Open" size={28} iconSize={15} onClick={open} /> : download ? <IconButton name="download" label={`Download ${file.name}`} tooltip="Download" size={28} iconSize={15} onClick={download} /> : null}
          <MenuButton label={`Actions for ${file.name}`} triggerRef={menuTrigger} tier="detached" size={28} iconSize={15} width={184}>
            {download ? (
              <MenuItem icon="download" onSelect={download}>
                Download
              </MenuItem>
            ) : null}
            {img && (onMakeCover || onRemoveCover) ? (
              <MenuItem icon="image" onSelect={() => (file.isCover ? onRemoveCover?.() : onMakeCover?.())}>
                {file.isCover ? "Remove cover" : "Make cover"}
              </MenuItem>
            ) : null}
            {onRename ? (
              <MenuItem
                icon="pencil"
                onSelect={() => {
                  setRenameError(undefined);
                  setRenaming(true);
                }}
              >
                Rename
              </MenuItem>
            ) : null}
            {onDelete ? (
              <>
                <MenuDivider />
                <MenuItem icon="trash-2" danger onSelect={() => setConfirm(true)}>
                  Delete
                </MenuItem>
              </>
            ) : null}
          </MenuButton>
        </div>
      ) : null}
    </div>
  );
}

/**
 * A link as a row like a file's. Its name opens it in a new tab; a path into a synced repository, or an address that
 * isn't a web one, is only shown, as todoi has nothing to open.
 */
export function LinkRow({ link, onAction }: { link: AttachmentLink; onAction?: (action: LinkAction, name?: string) => void }) {
  const [renaming, setRenaming] = useState(false);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const leaving = useReturnFocus(renaming, menuTrigger);
  const info = linkInfo(link.url);
  const name = linkName(link);
  const place = info?.place ?? link.url;
  const [icon, ext] = kindOf(link.url);
  const tile = info ? <LinkMark source={info.source} /> : <Icon name={icon} size={20} />;
  return (
    <div className="td-attachments-row" role="listitem">
      {info ? (
        // The name beside it is the link people and screen readers meet; the tile is a larger place to press
        <a className="td-attachments-thumb td-attachments-place" href={info.url} target="_blank" rel="noopener noreferrer" tabIndex={-1} aria-hidden>
          {tile}
        </a>
      ) : (
        <span className="td-attachments-thumb" data-kind={ext} aria-hidden>
          {tile}
        </span>
      )}
      <div className="td-attachments-main">
        {renaming ? (
          <NameField
            label="Link name"
            start={name}
            onDone={(t) => {
              if (t) onAction?.("rename", t.slice(0, LIMITS.caption));
              leaving();
              setRenaming(false);
            }}
          />
        ) : info ? (
          <a className="td-attachments-name td-attachments-open" href={info.url} target="_blank" rel="noopener noreferrer" title={`${name}\n${info.url}`}>
            <span>{name}</span>
            <Icon name="arrow-up-right" size={14} />
          </a>
        ) : (
          <div className="td-attachments-name" title={name}>
            {name}
          </div>
        )}
        {place !== name ? (
          <div className="td-attachments-meta">
            <span>{place}</span>
          </div>
        ) : null}
      </div>
      {onAction && !renaming ? (
        <div className="td-attachments-actions">
          <MenuButton label={`Actions for ${name}`} triggerRef={menuTrigger} tier="detached" size={28} iconSize={15} width={184}>
            {info ? (
              <MenuItem icon="link" onSelect={() => onAction("copy")}>
                Copy link
              </MenuItem>
            ) : null}
            <MenuItem icon="pencil" onSelect={() => setRenaming(true)}>
              Rename
            </MenuItem>
            <MenuDivider />
            <MenuItem icon="x" onSelect={() => onAction("remove")}>
              Remove link
            </MenuItem>
          </MenuButton>
        </div>
      ) : null}
    </div>
  );
}

export interface AttachmentListProps {
  files: AttachmentFile[];
  /** Links to files kept elsewhere, after the files */
  links?: readonly AttachmentLink[];
  onLinkAction?: (index: number, action: LinkAction, name?: string) => void;
  onOfferLink?: (file: AttachmentFile, from: HTMLElement) => void;
  onAdd?: (files: File[]) => void;
  onOpen?: (id: string) => void;
  onDownload?: (id: string) => void;
  onMakeCover?: (id: string) => void;
  onRemoveCover?: (id: string) => void;
  onRename?: (id: string, name: string) => void;
  onDelete?: (id: string) => void;
  onRetry?: (id: string) => void;
  onDismiss?: (id: string) => void;
  accept?: string;
  /** Receives a function that opens the file picker */
  pickerRef?: RefObject<(() => void) | null>;
  /** Where focus goes when the last row was removed */
  onEmptied?: () => void;
}

export function AttachmentList({ files, links = [], onLinkAction, onOfferLink, onAdd, onOpen, onDownload, onMakeCover, onRemoveCover, onRename, onDelete, onRetry, onDismiss, accept, pickerRef, onEmptied }: AttachmentListProps) {
  const [preview, setPreview] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // A row removed takes the focus on its actions with it: the row now in its place has it next (its ⋯), else the one
  // before, in the same commit, ahead of the dialog (core/returnFocus.ts). Focus that has moved on stays.
  const listRef = useRef<HTMLDivElement>(null);
  const removing = useRef<number | null>(null);
  const rows = files.length + links.length;
  const lastRows = useRef(rows);
  useLayoutEffect(() => {
    const at = removing.current;
    const gone = rows < lastRows.current;
    lastRows.current = rows;
    if (at == null || !gone) return;
    removing.current = null;
    const active = document.activeElement;
    if (active && active !== document.body && !active.matches('[role="dialog"], [role="menu"], [role="menu"] *')) return;
    const left = listRef.current?.querySelectorAll<HTMLElement>(".td-attachments-row");
    const row = left?.[Math.min(at, left.length - 1)];
    if (row) row.querySelector<HTMLElement>(".td-attachments-actions button:last-of-type")?.focus();
    else onEmptied?.();
  }, [rows, onEmptied]);
  const images = files.filter((f) => isImageFile(f) && (f.src || f.url) && !(f.progress != null && f.progress < 100) && !f.error);
  useEffect(() => {
    if (pickerRef) pickerRef.current = () => inputRef.current?.click();
  }, [pickerRef]);
  return (
    <>
      <div className="td-attachments" role="list" ref={listRef}>
        {files.map((f, i) => (
          <AttachmentRow key={f.id} file={f} onOpen={onOpen ? () => onOpen(f.id) : undefined} onDownload={onDownload ? () => onDownload(f.id) : undefined} onMakeCover={onMakeCover ? () => onMakeCover(f.id) : undefined} onRemoveCover={onRemoveCover ? () => onRemoveCover(f.id) : undefined} onRename={onRename ? (n) => onRename(f.id, n) : undefined} onDelete={onDelete ? () => ((removing.current = i), onDelete(f.id)) : undefined} onRetry={onRetry ? () => onRetry(f.id) : undefined} onOfferLink={onOfferLink ? (from) => onOfferLink(f, from) : undefined} onDismiss={onDismiss ? () => ((removing.current = i), onDismiss(f.id)) : undefined} onPreview={() => setPreview(images.indexOf(f))} />
        ))}
        {links.map((l, i) => (
          <LinkRow key={`${i}:${l.url}`} link={l} onAction={
              onLinkAction
                ? (action, name) => {
                    if (action === "remove") removing.current = files.length + i;
                    onLinkAction(i, action, name);
                  }
                : undefined
            } />
        ))}
      </div>
      {onAdd ? (
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={accept}
          className="td-attachments-input"
          aria-hidden
          tabIndex={-1}
          onChange={(e) => {
            const fs = Array.from(e.target.files ?? []);
            if (fs.length) onAdd(fs);
            e.target.value = "";
          }}
        />
      ) : null}
      {preview != null && preview >= 0 ? <Lightbox files={images} index={preview} onIndex={setPreview} onClose={() => setPreview(null)} /> : null}
    </>
  );
}

/**
 * Full-viewport image preview above the overlay, on Base UI Dialog (focus moves in, stays in and returns
 * to the thumbnail). ←/→ step through the item's images; Esc closes only the preview (Base UI nests).
 */
export function Lightbox({ files, index, onIndex, onClose }: { files: AttachmentFile[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const f = files[index];
  if (!f) return null;
  const step = (d: number) => onIndex((index + d + files.length) % files.length);
  return (
    <BaseDialog.Root open onOpenChange={(o) => !o && onClose()}>
      <BaseDialog.Portal>
        <BaseDialog.Popup
          className="td-lightbox"
          aria-label={f.name}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
          onKeyDown={(e) => {
            if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && files.length > 1) {
              e.preventDefault();
              e.stopPropagation();
              step(e.key === "ArrowRight" ? 1 : -1);
            }
          }}
        >
          <div className="td-lightbox-bar">
            <span className="td-lightbox-name">{f.name}</span>
            {files.length > 1 ? <span className="td-lightbox-count">{index + 1} / {files.length}</span> : null}
            {f.url ? <IconButton name="external-link" label="Open original" variant="chrome" onClick={() => window.open(f.url, "_blank", "noopener")} /> : null}
            <IconButton name="x" label="Close preview" variant="chrome" onClick={onClose} />
          </div>
          {files.length > 1 ? <IconButton name="chevron-left" label="Previous image" variant="chrome" size={40} iconSize={22} className="td-lightbox-nav is-prev" onClick={() => step(-1)} /> : null}
          {/* The original can be large: its frame takes the image's size at once, filled by the tile's thumbnail (which the
              browser likely holds) over the ThumbHash, until the original arrives. */}
          <PreviewImage
            key={f.id}
            src={f.src ?? f.url!}
            alt={f.name}
            thumbhash={f.preview?.thumbhash}
            under={f.thumb}
            className={f.preview ? "has-size" : undefined}
            style={f.preview ? ({ "--td-image-w": `${f.preview.width}px`, "--td-image-ratio": f.preview.width / f.preview.height } as CSSProperties) : undefined}
          />
          {files.length > 1 ? <IconButton name="chevron-right" label="Next image" variant="chrome" size={40} iconSize={22} className="td-lightbox-nav is-next" onClick={() => step(1)} /> : null}
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}

/** Drag-files-over-the-overlay sheet: white sheet + dashed action-blue frame. Render inside a position:relative container while `active`. */
export function DropOverlay({ active, label = "Drop files to attach", hint }: { active: boolean; label?: string; hint?: string }) {
  if (!active) return null;
  return (
    <div className="td-drop" aria-hidden>
      <div className="td-drop-inner">
        <Icon name="paperclip" size={22} color="var(--blue-500)" />
        {label}
        {hint ? <small>{hint}</small> : null}
      </div>
    </div>
  );
}

const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");

/** File-drop state for an element: [dragging, handlers]. In-app drags (items, subitems) are ignored. */
export function useFileDrop(onFiles: (files: File[]) => void, { disabled }: { disabled?: boolean } = {}) {
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  const handlers = disabled
    ? {}
    : {
        onDragEnter: (e: DragEvent) => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          depth.current++;
          setDragging(true);
        },
        onDragOver: (e: DragEvent) => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        },
        onDragLeave: (e: DragEvent) => {
          if (!hasFiles(e)) return;
          depth.current = Math.max(0, depth.current - 1);
          if (!depth.current) setDragging(false);
        },
        onDrop: (e: DragEvent) => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          depth.current = 0;
          setDragging(false);
          const fs = Array.from(e.dataTransfer.files ?? []);
          if (fs.length) onFiles(fs);
        },
      };
  return [dragging, handlers] as const;
}

/**
 * File drop onto items in a view (cards, rows): the element under the pointer matching `selector`
 * carries `className` (the dashed ring) and the drop reports its data-drag-id. Off a target the drop is refused.
 */
export function useFileDropTargets(onFiles: (files: File[], itemId: string) => void, { selector = "[data-drag-id]", className = "td-file-target", disabled }: { selector?: string; className?: string; disabled?: boolean } = {}) {
  const cur = useRef<HTMLElement | null>(null);
  const mark = (el: HTMLElement | null) => {
    if (cur.current === el) return;
    cur.current?.classList.remove(className);
    cur.current = el;
    el?.classList.add(className);
  };
  const handlers = disabled
    ? {}
    : {
        onDragEnter: (e: DragEvent) => {
          if (hasFiles(e)) e.preventDefault();
        },
        onDragOver: (e: DragEvent) => {
          if (!hasFiles(e)) return;
          const el = (e.target as HTMLElement).closest?.(selector) as HTMLElement | null;
          mark(el && !el.getAttribute("data-drag-id")?.includes("/") ? el : null);
          if (cur.current) {
            e.preventDefault();
            e.dataTransfer.dropEffect = "copy";
          } else e.dataTransfer.dropEffect = "none";
        },
        onDragLeave: (e: DragEvent) => {
          if (hasFiles(e) && !(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) mark(null);
        },
        onDrop: (e: DragEvent) => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          const el = cur.current;
          mark(null);
          const id = el?.getAttribute("data-drag-id");
          const fs = Array.from(e.dataTransfer.files ?? []);
          if (el && id && fs.length) onFiles(fs, id);
        },
      };
  return handlers;
}
