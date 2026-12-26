// PageHeader — the head of every page, in place of a top bar: the title row (the page's title, click to rename a
// Project or Back on the pages outside one; then, at the row's end, the connection pill and the Project's own buttons)
// and, under it, the views row a Project passes as children (the SubNavbar). While the sidebar is hidden
// (and on phones and tablets, where it is a sheet) the row ends with + Create, the account button and the sidebar
// toggle, after a short hairline: the spot they have at the top of the sidebar while it shows.
// Spec: DESIGN.md › Page header, Responsive.
import { useEffect, useRef, type CSSProperties, type KeyboardEvent, type ReactNode, type Ref } from "react";

import { acrossFrame, ARROW_STOP, arrowKey, arrowStops, inPopup, nearestStop, stepStop } from "../core/arrowNav";
import { skipTarget } from "../core/SkipLink";
import { PageTitle, type PageTitleProps } from "./NavControls";
import "./PageHeader.css";

export interface PageHeaderProps extends PageTitleProps {
  /** Stable identity of the screen/project; changing it discards the title draft. */
  titleKey?: string;
  /** Connectivity slot (ConnectionStatus) */
  status?: ReactNode;
  /** Where a Project's toolbar puts its own buttons (Members, Share): the SubNavbar renders them into
   * this element (its `projectSlot`), so they sit on the title row and keep one open-menu state with the views row */
  actionsRef?: Ref<HTMLDivElement>;
  /** The account button and the sidebar toggle, while the sidebar is hidden */
  edge?: ReactNode;
  /** + Create (a CreateMenu), on the inner side of `edge` and shown with it: adding Items never needs the sidebar
   * */
  create?: ReactNode;
  /** The side the sidebar docks on: the edge group sits on that side of the row @default "right" */
  sidebarSide?: "left" | "right";
  /** The Project whose buttons the row holds is still loading: they keep their places, hidden */
  pending?: boolean;
  style?: CSSProperties;
  className?: string;
  /** The views row */
  children?: ReactNode;
}

export function PageHeader({ title, titleKey, onTitleChange, onBack, backLabel, status, actionsRef, edge, create, sidebarSide = "right", pending, style, className, children }: PageHeaderProps) {
  // Back removes its own button, so focus goes to the project title that takes its place once the route has settled
  // and the title can be renamed. While loading, focus stays lost (on the body) and the wait goes on; focus that moved
  // on since, or another page with Back, ends it. A title that cannot be renamed takes no focus: focus follows the
  // route change as anywhere else.
  const headerRef = useRef<HTMLElement>(null);
  const wentBack = useRef(false);
  const hasBack = !!onBack && !onTitleChange;
  const editable = !!onTitleChange;
  useEffect(() => {
    if (!wentBack.current) return;
    const active = document.activeElement;
    if (hasBack || (active && active !== document.body)) {
      wentBack.current = false;
      return;
    }
    if (!editable) return;
    wentBack.current = false;
    headerRef.current?.querySelector<HTMLElement>("span.td-nav-title[data-editable]")?.focus();
  }, [hasBack, editable]);
  const back = onBack
    ? () => {
        wentBack.current = true;
        onBack();
      }
    : undefined;
  // The arrow keys on the header's buttons: ← / → walk the row (wrapping; Home and End jump; the title row runs on
  // into a docked sidebar's top row instead of wrapping on that side), ↑ / ↓ go to the button
  // straight above or below in the other row, and ↓ from the lowest row goes into the content, to the Item the view
  // would give focus first. The views row walks itself (SubNavbar, where landing on a view opens it); the Project's
  // buttons it renders into the title row walk with that row. A field (the title while renaming) and an open menu
  // keep their keys.
  // Taken on the way down (capture) and not passed on: a button that opens a menu would otherwise open it on ↓ or ↑,
  // and an arrow pressed to move must never land the person inside a menu. Enter,
  // Space and a click open it. Sideways in the views row is left to that row.
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const key = arrowKey(e);
    const from = e.target as HTMLElement;
    const head = e.currentTarget;
    if (!key || !head.contains(from) || !from.matches(ARROW_STOP) || inPopup(from)) return;
    if (key !== "up" && key !== "down" && from.closest(".td-subnav")) return;
    const rows = ([...head.children] as HTMLElement[]).filter((r) => arrowStops(r).length);
    const at = rows.findIndex((r) => r.contains(from));
    if (at < 0) return;
    let to: HTMLElement | undefined;
    if (key === "up" || key === "down") {
      const row = rows[at + (key === "up" ? -1 : 1)];
      if (row) to = nearestStop(from, arrowStops(row));
      else if (key === "down") {
        const main = head.parentElement?.querySelector<HTMLElement>("main");
        to = main ? skipTarget(main) : undefined;
        if (to && to === main && !main.hasAttribute("tabindex")) main.setAttribute("tabindex", "-1");
      }
    } else {
      const stops = arrowStops(rows[at]);
      // Past the title row's end on the sidebar's side: on into the sidebar's top row, which sits level with it
      if (at === 0 && key === sidebarSide && from === (key === "right" ? stops.at(-1) : stops[0])) to = acrossFrame("sidebar", key);
      to ??= stepStop(stops, from, key);
    }
    // ↑ on the top row has nowhere to go, and still must not scroll the page under a focused button
    e.preventDefault();
    e.stopPropagation();
    if (!to || to === from) return;
    to.focus();
    to.scrollIntoView?.({ block: "nearest" });
  };
  const edgeEl = edge ? (
    <div className="td-pagehead-edge">
      <span className="td-pagehead-sep" aria-hidden />
      {sidebarSide === "left" ? null : create}
      {edge}
      {sidebarSide === "left" ? create : null}
    </div>
  ) : null;
  return (
    <header ref={headerRef} onKeyDownCapture={onKeyDown} className={["td-pagehead", className ?? ""].join(" ").trim()} style={style} data-sidebar-side={sidebarSide} data-edge={edge ? "true" : undefined} data-pending={pending ? "true" : undefined}>
      <div className="td-pagehead-row">
        {sidebarSide === "left" ? edgeEl : null}
        <PageTitle key={`${titleKey ?? title}:${!!onTitleChange}`} title={title} onTitleChange={onTitleChange} onBack={back} backLabel={backLabel} />
        <div className="td-nav-spacer" />
        {/* Before the buttons, so the spacer absorbs the pill coming and going and no button moves */}
        {status ? <div className="td-nav-status">{status}</div> : null}
        <div ref={actionsRef} className="td-pagehead-actions" />
        {sidebarSide === "left" ? null : edgeEl}
      </div>
      {children ?? null}
    </header>
  );
}
