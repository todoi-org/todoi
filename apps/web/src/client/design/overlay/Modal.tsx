// Modal — the item overlay shell on Base UI Dialog: 880px card in a scrolling backdrop, optional
// 128px cover strip, corner controls, a title row, the main column and the 376px aside. On phones
// (or with `sheet`) it fills the viewport and stacks: sticky title row, aside as a section, then
// the content. Popovers opened inside portal into the popup. Spec: DESIGN.md › Item overlay, Responsive.
import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { useLayoutEffect, useRef, useState, type ComponentProps, type CSSProperties, type ReactNode } from "react";

import type { ImagePreview } from "../../../shared/uploads";
import { PortalContainerContext } from "../core/portalContainer";
import { decodePlaceholder, PreviewImage } from "../core/PreviewImage";
import { trapTab } from "../core/tabTrap";
import { useToastHost } from "../core/ToastPortal";
import { useViewport } from "../core/viewport";
import "./Modal.css";


/**
 * The band around a cover image narrower than the window: its ThumbHash likeness, stretched, instead of a white field
 *; a transparent image's own backdrop, so the band and the image read as one.
 */
const coverFill = (thumbhash: string | null | undefined) => {
  const p = decodePlaceholder(thumbhash);
  if (p?.backdrop) return `var(--td-image-backdrop-${p.backdrop})`;
  return p ? `center / cover no-repeat url("${p.url}"), var(--surface-card)` : "var(--surface-card)";
};

export interface ModalCover {
  src?: string;
  color?: string;
  /** The image's preview: drawn until it loads, at the image's width, so the strip doesn't shift when it arrives */
  preview?: ImagePreview;
}

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  cover?: ModalCover | null;
  /** Key · link · ⋯ · close */
  corner?: ReactNode;
  aside?: ReactNode;
  children?: ReactNode;
  width?: number | string;
  /** Force (true) or refuse (false) the phone sheet; default follows the viewport */
  sheet?: boolean;
  /** Spread onto the card (file-drop handlers) */
  rootProps?: Record<string, unknown>;
  "aria-label"?: string;
  style?: CSSProperties;
  /** Where focus starts on open (Base UI's initialFocus); default: the first tabbable control */
  initialFocus?: ComponentProps<typeof BaseDialog.Popup>["initialFocus"];
}

export function Modal({ open, onClose, title, cover, corner, aside, children, width, sheet: sheetProp, rootProps, style, initialFocus, ...rest }: ModalProps) {
  const vp = useViewport();
  const sheet = sheetProp ?? vp.phone;
  const [popupEl, setPopupEl] = useState<HTMLElement | null>(null);
  useToastHost(open ? popupEl : null);
  const titleRef = useRef<HTMLDivElement>(null);
  // State, not a ref: the measure re-runs when the aside mounts or unmounts.
  const [asideEl, setAsideEl] = useState<HTMLDivElement | null>(null);
  // The title row sits above the two-column body; cap it to the main column's width so it lines up.
  useLayoutEffect(() => {
    const t = titleRef.current, root = popupEl, a = asideEl;
    if (!t) return;
    // The aside node is read from the popup for the write: the state copy only re-runs this effect.
    const asideNode = root?.querySelector<HTMLElement>(":scope .td-modal-aside") ?? null;
    const measure = () => {
      if (asideNode) asideNode.style.width = "";
      if (!root || !a || sheet) {
        t.style.maxWidth = "";
        return;
      }
      // The aside is as wide as its content: rounded up to a whole pixel, so its text and glyphs (and the main
      // column beside it) sit on whole pixels. Settles in one pass: the next observation sees the same width.
      const aw = asideNode ? parseFloat(getComputedStyle(asideNode).width) : 0;
      if (asideNode && aw % 1) asideNode.style.width = `${Math.ceil(aw)}px`;
      const w = root.clientWidth - a.offsetWidth - 40;
      t.style.maxWidth = w > 0 ? `${w}px` : "";
    };
    measure();
    if (typeof ResizeObserver === "undefined" || !root) return;
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    if (a) ro.observe(a);
    return () => ro.disconnect();
  }, [popupEl, asideEl, sheet]);
  const flush = (!cover && !!title) || (sheet && !!title);
  const cornerEl = corner ? <div className={"td-modal-corner" + (flush ? " is-flush" : cover ? "" : " is-band")}>{corner}</div> : null;
  // On the sheet the aside is a section under the title row: first in the DOM as on screen, so Tab and a screen
  // reader meet it where it shows (it came after the whole thread, with the activity's last comment)
  const asideBlock = aside ? (
    <div className="td-modal-aside" ref={setAsideEl}>
      {aside}
    </div>
  ) : null;
  return (
    <BaseDialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="td-modal-backdrop" />
        <BaseDialog.Viewport className={"td-modal-viewport" + (sheet ? " is-sheet" : "")}>
          <BaseDialog.Popup className={"td-modal" + (sheet ? " is-sheet" : "")} ref={setPopupEl} aria-label={rest["aria-label"]} initialFocus={initialFocus} style={{ ...(width != null && !sheet ? { width } : null), ...style }} onKeyDown={trapTab} {...rootProps}>
            <PortalContainerContext value={popupEl}>
              {flush ? (
                <div className="td-modal-head">
                  <div className="td-modal-head-title" ref={titleRef}>
                    {title}
                  </div>
                  {cornerEl}
                </div>
              ) : (
                cornerEl
              )}
              {cover ? (
                <div className="td-modal-cover" style={cover.color ? { background: cover.color } : cover.src ? { background: coverFill(cover.preview?.thumbhash) } : undefined}>
                  {cover.src ? <PreviewImage src={cover.src} thumbhash={cover.preview?.thumbhash} alt="" style={cover.preview ? { aspectRatio: `${cover.preview.width} / ${cover.preview.height}` } : undefined} /> : null}
                </div>
              ) : null}
              <div className="td-modal-body">
                {sheet ? asideBlock : null}
                <div className={"td-modal-main" + (flush ? " is-flush" : "")}>
                  {flush ? null : title}
                  {children}
                </div>
                {sheet ? null : asideBlock}
              </div>
            </PortalContainerContext>
          </BaseDialog.Popup>
        </BaseDialog.Viewport>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}
