// SidebarTop — the first rows of the sidebar, which took over what was in the top bar: + Create, the account button
// and the sidebar toggle grouped at the row's outer end (on a phone or tablet sheet, × in the toggle's place), then
// the search field across the sidebar's width.
// Spec: DESIGN.md › Sidebar.
import type { ReactNode } from "react";

import "./SidebarTop.css";

export interface SidebarTopProps {
  /** + Create (a CreateMenu) */
  create?: ReactNode;
  /** The account button with the sidebar toggle, or a sheet's ×, as its child (an AccountMenu) */
  account?: ReactNode;
  /** The search field (a NavSearch) */
  search?: ReactNode;
  /** The side the sidebar docks on: the controls group at the row's outer end @default "right" */
  side?: "left" | "right";
}

export function SidebarTop({ create, account, search, side = "right" }: SidebarTopProps) {
  return (
    <div className="td-sidebar-top" data-side={side}>
      <div className="td-sidebar-toprow">
        {/* In the document in the order they are seen, so Tab and the arrow keys follow it on either side */}
        {side === "left" ? account : create}
        {side === "left" ? create : account}
      </div>
      {search ?? null}
    </div>
  );
}
