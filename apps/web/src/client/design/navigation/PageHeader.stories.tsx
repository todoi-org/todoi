import type { Meta, StoryObj } from "@storybook/react-vite";
import { useEffect, useId, useState, type CSSProperties, type ReactNode } from "react";
import { expect, fn, waitFor, within } from "storybook/test";

import { ConnectionStatus } from "../core/ConnectionStatus";
import { applyViewportAttrs, getViewport } from "../core/viewport";
import { MembersMenu } from "./MembersMenu";
import { AccountMenu, CreateMenu, SidebarToggle, type NavUser } from "./NavControls";
import { PageHeader, type PageHeaderProps } from "./PageHeader";
import { DEFAULT_NAV, Sidebar } from "./Sidebar";
import { SidebarTop } from "./SidebarTop";
import { SubNavbar, type SubNavbarProps } from "./SubNavbar";

// The host's callbacks that PageHeader's own props don't carry (they belong to the parts it holds)
const onToggleSidebar = fn();
const onCreate = fn();
const onLogout = fn();
const onLogin = fn();
const onCreateAccount = fn();

const USER: NavUser = { name: "Todoi", email: "info@todoi.org", avatarColor: "var(--label-teal)" };
const membersMenu = (
  <MembersMenu
    members={[{ id: "u1", name: "Todoi", email: "info@todoi.org", color: "var(--label-teal)", role: "owner" }, { id: "u2", name: "Sam Vale", color: "var(--label-orange)", role: "editor" }]}
    currentUserId="u1"
    canManage
    visibility="shared"
    onVisibilityChange={() => {}}
    onChangeRole={() => {}}
    url="https://example.com/hs8d3kfw5t"
  />
);
/** A Project's toolbar, as the app passes it: Members and Share, and the saved-views toggle */
const NAV: Partial<SubNavbarProps> = {
  activeView: "board",
  projectUrl: "https://example.com/hs8d3kfw5t",
  visibility: "Shared",
  membersMenu,
  savedViewsToggle: true,
};

const accountMenu = (side: "left" | "right", toggle: ReactNode, signedIn = true) => (
  <AccountMenu user={signedIn ? USER : { name: "Guest" }} signedIn={signedIn} accountLabel={signedIn ? "Todoi" : undefined} onOpenAccount={fn()} onOpenSettings={fn()} onLogout={onLogout} onLogin={onLogin} onCreateAccount={onCreateAccount} side={side}>
    {toggle}
  </AccountMenu>
);
const createMenu = (side: "left" | "right") => <CreateMenu side={side} onCreate={onCreate} />;
/** What the app puts at the row's end while the sidebar is hidden: + Create, the account button and the toggle */
const edgeOf = (side: "left" | "right" = "right", signedIn = true) => ({ create: createMenu(side), edge: accountMenu(side, <SidebarToggle open={false} onToggle={onToggleSidebar} side={side} />, signedIn) });

interface ProjectPageProps extends PageHeaderProps {
  /** The Project's toolbar (a SubNavbar), wired as AppShell wires it; false for a page outside a Project */
  nav?: Partial<SubNavbarProps> | false;
}
/** The host (AppShell): the SubNavbar renders the Project's own buttons into the header's title row through
 * `actionsRef` → `projectSlot`, on a desktop and a tablet. */
function ProjectPage({ nav = NAV, ...header }: ProjectPageProps) {
  const savedViewsId = useId();
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const [savedViewsOpen, setSavedViewsOpen] = useState(false);
  return (
    <PageHeader {...header} actionsRef={setSlot}>
      {nav ? <SubNavbar {...nav} savedViewsId={savedViewsId} savedViewsOpen={savedViewsOpen} onSavedViewsToggle={setSavedViewsOpen} projectSlot={slot} /> : null}
    </PageHeader>
  );
}

// Rounded's page is the card surface, and its header draws with the surface's own ink (AppShell.css › .td-app-page)
const ROUNDED_PAGE = {
  "--chrome-canvas": "var(--surface-card)",
  "--chrome-text": "var(--ink-900)",
  "--chrome-text-dim": "var(--ink-600)",
  "--chrome-hover": "var(--action-subtle)",
  "--chrome-active": "var(--action-subtle-hover)",
  "--chrome-border": "var(--border-input)",
} as CSSProperties;

const meta = {
  title: "Navigation/PageHeader",
  component: PageHeader,
  render: (args) => <ProjectPage {...args} />,
  decorators: [
    (Story, { globals }) => (
      <div style={{ display: "flex", flexDirection: "column", minHeight: "100vh", background: "var(--chrome-canvas)", color: "var(--chrome-text)", ...(globals.theme === "minimal" ? null : ROUNDED_PAGE) }}>
        <Story />
      </div>
    ),
  ],
  args: { title: "Helicopter sales", titleKey: "p1", onTitleChange: fn(), sidebarSide: "right" },
  parameters: {
    // The header spans the page; padded layout would misrepresent its edges.
    layout: "fullscreen",
    docs: { description: { component: "The head of every page, in place of a top bar: the title row (the title, click to rename a Project or Back on the pages outside one; the connection pill; the Project's own buttons; while the sidebar is hidden, + Create, the account button and the sidebar toggle after a hairline) and under it the views row a Project passes as children. The Project's SubNavbar renders Members and Share into the title row through `actionsRef` (its `projectSlot`). These stories wire it as AppShell does." } },
  },
} satisfies Meta<typeof PageHeader>;
export default meta;
type Story = StoryObj<typeof meta>;

const titleRow = (root: HTMLElement) => root.querySelector<HTMLElement>(".td-pagehead-row")!;
const nameOf = (el: Element) => el.getAttribute("aria-label") ?? el.textContent?.trim() ?? "";
const visible = (el: Element) => el.getClientRects().length > 0;
/** Every button in the header and where it sits, for "nothing moved" checks (and their failure messages) */
const layout = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>(".td-pagehead button, .td-pagehead [role=button]")]
    .filter(visible)
    .map((b) => {
      const r = b.getBoundingClientRect();
      return `${nameOf(b)} ${r.left.toFixed(1)},${r.top.toFixed(1)} ${r.width.toFixed(1)}×${r.height.toFixed(1)}`;
    })
    .join("\n");
const settle = async () => {
  await document.fonts.ready;
  await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined)));
};
const mirrored = (toggle: HTMLElement) => getComputedStyle(toggle.querySelector("svg")!).transform === "matrix(-1, 0, 0, 1, 0, 0)";
/** Where a view tab's ink is, left to right: its glyph's box where it shows one, its word where the word shows */
function ink(tab: HTMLElement): { left: number; right: number } {
  const edges: number[] = [];
  const svg = tab.querySelector("svg");
  if (svg && getComputedStyle(svg).display !== "none") edges.push(svg.getBoundingClientRect().left, svg.getBoundingClientRect().right);
  if (parseFloat(getComputedStyle(tab).fontSize) > 0) {
    const range = tab.ownerDocument.createRange();
    for (const node of tab.childNodes) {
      if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim()) continue;
      range.selectNodeContents(node);
      edges.push(range.getBoundingClientRect().left, range.getBoundingClientRect().right);
    }
  }
  return { left: Math.min(...edges), right: Math.max(...edges) };
}

/**
 * A Project's page: the title row holds the Project's own buttons, Members and Share;
 * the views row under it starts on the title's edge and ends with the view tools, Views, Filter, Sort and Appearance.
 */
export const Project: Story = {
  async play({ canvas, canvasElement, userEvent }) {
    await settle();
    const row = titleRow(canvasElement);
    const group = canvas.getByRole("group", { name: "Project" });
    await expect(row.contains(group)).toBe(true);
    await expect(within(group).getAllByRole("button").map(nameOf)).toEqual(["Members", "Share"]);
    // On the title row's line: each button centred on it
    const middle = (r: DOMRect) => r.top + r.height / 2;
    const offCentre = within(group).getAllByRole("button").filter((b) => Math.abs(middle(b.getBoundingClientRect()) - middle(row.getBoundingClientRect())) > 0.5);
    await expect(offCentre.map((b) => `${nameOf(b)} ${middle(b.getBoundingClientRect())} (row ${middle(row.getBoundingClientRect())})`)).toEqual([]);
    // The views row: the views lead, the view tools sit at its right end, none of the Project's buttons
    const bar = canvas.getByRole("toolbar", { name: "Project views and actions" });
    await expect(bar).toHaveAttribute("data-split", "true");
    const tools = bar.querySelector<HTMLElement>(":scope > .td-subnav-actions")!;
    await expect([...tools.querySelectorAll<HTMLElement>(".td-subnav-action")].filter(visible).map(nameOf)).toEqual(["Show saved views", "Filter", "Sort", "Appearance"]);
    const barBox = bar.getBoundingClientRect();
    await expect(tools.getBoundingClientRect().right).toBeCloseTo(barBox.right - parseFloat(getComputedStyle(bar).paddingRight), 0);
    for (const name of ["Members", "Share"]) await expect(within(bar).queryByRole("button", { name })).toBeNull();
    // One line each
    await expect(new Set([...bar.querySelectorAll<HTMLElement>(".td-subnav-seg, .td-subnav-action")].filter(visible).map((b) => Math.round(middle(b.getBoundingClientRect())))).size).toBe(1);
    // The title starts on the edge the first view tab starts on
    const title = canvasElement.querySelector(".td-nav-title-text")!.getBoundingClientRect();
    const firstView = ink(within(bar).getByRole("button", { name: "List" }));
    await expect(Math.abs(title.left - firstView.left), `title ${title.left} · List ${firstView.left}`).toBeLessThanOrEqual(0.5);
    // The Project's buttons and the views row keep one open menu between them
    await userEvent.click(within(group).getByRole("button", { name: "Share" }));
    const page = within(canvasElement.ownerDocument.body);
    await page.findByRole("menu", { name: "Share Project" });
    await expect(bar).toHaveAttribute("data-open-menu", "share");
    await expect(group).toHaveAttribute("data-open-menu", "share");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(page.queryByRole("menu", { name: "Share Project" })).not.toBeInTheDocument());
  },
};
/** Renaming: the field is as wide as the typed text, from 240px up to the row's free space, and never pushes a control
 * to its right. --td-title-line (Minimal's underline) follows
 * the text too, floored at 24px and capped at the field. Left open, for the picture. */
export const RenameInProgress: Story = {
  async play({ canvas, canvasElement, userEvent }) {
    await settle();
    const before = layout(canvasElement);
    const share = canvas.getByRole("button", { name: "Share" });
    const shareLeft = share.getBoundingClientRect().left;
    const membersLeft = canvas.getByRole("button", { name: "Members" }).getBoundingClientRect().left;
    await userEvent.click(canvas.getByRole("button", { name: "Rename Project: Helicopter sales" }));
    const field = canvas.getByRole<HTMLInputElement>("textbox", { name: "Project name" });
    await expect(field).toHaveFocus();
    const width = () => field.getBoundingClientRect().width;
    const short = width();
    await expect(short).toBeGreaterThanOrEqual(240);
    await expect(short).toBeLessThan(270);
    // A long name widens it, only as far as the first control
    await userEvent.clear(field);
    await userEvent.type(field, "Helicopter sales and maintenance planning 2027");
    await expect(width()).toBeGreaterThan(short + 60);
    await expect(field.scrollWidth).toBeLessThanOrEqual(field.clientWidth);
    await expect(share.getBoundingClientRect().left, `before:\n${before}\nafter:\n${layout(canvasElement)}`).toBeCloseTo(shareLeft, 0);
    await expect(canvas.getByRole("button", { name: "Members" }).getBoundingClientRect().left).toBeCloseTo(membersLeft, 0);
    // The field stays clear of the first control after it
    await expect(field.getBoundingClientRect().right).toBeLessThanOrEqual(canvas.getByRole("button", { name: "Members" }).getBoundingClientRect().left);
    const line = () => parseFloat(field.style.getPropertyValue("--td-title-line"));
    await userEvent.clear(field);
    await expect(line()).toBe(24);
    await userEvent.type(field, "Helicopter sales 2027");
    await expect(line()).toBeGreaterThan(24);
    await expect(line()).toBeLessThan(field.clientWidth);
  },
};
/** Enter keeps the new name, Escape gives the old one back; neither leaves the field open. */
export const RenameTitle: Story = {
  async play({ args, canvas, userEvent }) {
    const rename = () => canvas.getByRole("button", { name: "Rename Project: Helicopter sales" });
    await userEvent.click(rename());
    await userEvent.type(canvas.getByRole("textbox", { name: "Project name" }), " draft");
    await userEvent.keyboard("{Escape}");
    await expect(args.onTitleChange).not.toHaveBeenCalled();
    await waitFor(() => expect(rename()).toHaveFocus());
    await userEvent.keyboard("{Enter}");
    const field = canvas.getByRole<HTMLInputElement>("textbox", { name: "Project name" });
    await expect(field).toHaveValue("Helicopter sales");
    await userEvent.clear(field);
    await userEvent.type(field, "Helicopter sales 2027{Enter}");
    await expect(args.onTitleChange).toHaveBeenCalledWith("Helicopter sales 2027");
    await expect(canvas.queryByRole("textbox", { name: "Project name" })).not.toBeInTheDocument();
  },
};
/** A Project title renames and never shows Back, even when the host passes one */
export const BackIgnoredOnProject: Story = {
  args: { onBack: fn(), backLabel: "Back to Projects" },
  async play({ canvas }) {
    await expect(canvas.queryByRole("button", { name: /Back to Projects/ })).not.toBeInTheDocument();
    await expect(canvas.getByRole("button", { name: "Rename Project: Helicopter sales" })).toBeInTheDocument();
  },
};
/** A page outside a Project (Settings, Account, Inbox, Projects, Project groups): the chevron and the title are one
 * Back button; no views row (Rounded closes the header with the views row's hairline). */
export const Back: Story = {
  args: { title: "Settings", titleKey: "settings", onTitleChange: undefined, onBack: fn(), backLabel: "Back to Helicopter sales" },
  render: (args) => <ProjectPage {...args} nav={false} />,
  async play({ args, canvas, canvasElement, globals, userEvent }) {
    const back = canvas.getByRole("button", { name: "Settings: Back to Helicopter sales" });
    await expect(back).toHaveAttribute("data-tip", "Back to Helicopter sales");
    await expect(back).toHaveAttribute("data-back", "true");
    await expect(canvas.queryByRole("toolbar")).not.toBeInTheDocument();
    const hairline = getComputedStyle(canvasElement.querySelector(".td-pagehead")!, "::after");
    if (globals.theme === "minimal") await expect(hairline.content).toBe("none");
    else await expect(hairline.height).toBe("1px");
    await userEvent.click(back);
    await expect(args.onBack).toHaveBeenCalledOnce();
    // The title's text is part of the button, not only the chevron
    await userEvent.click(canvas.getByText("Settings"));
    await expect(args.onBack).toHaveBeenCalledTimes(2);
    back.focus();
    await userEvent.keyboard("{Enter}");
    await expect(args.onBack).toHaveBeenCalledTimes(3);
  },
};
/** The Inbox, with the sidebar hidden: Back, then + Create, the account button and the toggle after the hairline */
export const InboxSidebarHidden: Story = {
  args: { title: "Inbox", titleKey: "inbox", onTitleChange: undefined, onBack: fn(), backLabel: "Back to Helicopter sales", ...edgeOf() },
  render: (args) => <ProjectPage {...args} nav={false} />,
  async play({ canvas, canvasElement }) {
    const buttons = [...titleRow(canvasElement).querySelectorAll("button")].filter(visible).map(nameOf);
    await expect(buttons).toEqual(["Inbox: Back to Helicopter sales", "Create", "Account: Todoi", "Show sidebar"]);
    await expect(canvas.getByRole("button", { name: "Show sidebar" })).toHaveAttribute("aria-expanded", "false");
  },
};
/** The sidebar hidden: + Create, the account button and the toggle end the row, after a short
 * hairline, the toggle's glyph mirrored. The account menu hangs from the pair, its right edge on the toggle's. */
export const SidebarHidden: Story = {
  args: { ...edgeOf() },
  async play({ canvas, canvasElement, globals, userEvent }) {
    await settle();
    const row = titleRow(canvasElement);
    const buttons = [...row.querySelectorAll("button")].filter(visible).map(nameOf);
    await expect(buttons.slice(-4)).toEqual(["Share", "Create", "Account: Todoi", "Show sidebar"]);
    const sep = row.querySelector(".td-pagehead-sep")!;
    await expect(visible(sep)).toBe(true);
    await expect(sep.getBoundingClientRect().left).toBeGreaterThan(canvas.getByRole("button", { name: "Share" }).getBoundingClientRect().right);
    await expect(sep.getBoundingClientRect().right).toBeLessThan(canvas.getByRole("button", { name: "Create" }).getBoundingClientRect().left);
    // + Create opens its menu here, without the sidebar
    onCreate.mockClear();
    await userEvent.click(canvas.getByRole("button", { name: "Create" }));
    const kinds = await within(canvasElement.ownerDocument.body).findByRole("menu", { name: "Create" });
    await waitFor(() => expect(kinds).toBeVisible());
    await expect(within(kinds).getAllByRole("menuitem").map((r) => r.textContent)).toEqual(["New Item", "New List", "New Project", "New Project group"]);
    await userEvent.click(within(kinds).getByRole("menuitem", { name: "New Item" }));
    await expect(onCreate).toHaveBeenCalledWith("item");
    await waitFor(() => expect(kinds).not.toBeInTheDocument());
    const toggle = canvas.getByRole("button", { name: "Show sidebar" });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(toggle).toHaveAttribute("data-tip", "Show sidebar");
    await expect(mirrored(toggle)).toBe(true);
    onToggleSidebar.mockClear();
    await userEvent.click(toggle);
    await expect(onToggleSidebar).toHaveBeenCalledWith(true);
    // The account menu: the account row names the account and its address, then Settings and Log out
    const trigger = canvas.getByRole("button", { name: "Account: Todoi" });
    await userEvent.click(trigger);
    const page = within(canvasElement.ownerDocument.body);
    const menu = await page.findByRole("menu");
    await waitFor(() => expect(menu).toBeVisible());
    await settle();
    await expect(within(menu).getAllByRole("menuitem").map((r) => r.textContent)).toEqual(["Todoiinfo@todoi.org", "Settings", "Log out"]);
    await expect(within(menu).getByRole("menuitem", { name: "Todoi info@todoi.org" })).toBeVisible();
    // Hung from the pair: its right edge on the group's (the toggle's box in Rounded, its glyph in Minimal, whose 32px
    // targets hang 8px past their glyphs)
    const pair = toggle.closest(".td-nav-user")!.getBoundingClientRect();
    await expect(Math.abs(menu.getBoundingClientRect().right - pair.right)).toBeLessThanOrEqual(1);
    await expect(Math.abs(pair.right - (globals.theme === "minimal" ? toggle.querySelector("svg")! : toggle).getBoundingClientRect().right)).toBeLessThanOrEqual(1);
    await expect(menu.getBoundingClientRect().top).toBeGreaterThan(toggle.getBoundingClientRect().bottom);
    onLogout.mockClear();
    await userEvent.click(within(menu).getByRole("menuitem", { name: "Log out" }));
    await expect(onLogout).toHaveBeenCalledOnce();
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};
/** Minimal: the trailing controls are 32px targets around 16px glyphs, 32px apart, and keyboard focus draws the
 * toolbar's ring on each, 1px of ink 3px off the glyph (a 24px square), not a 2px ring round the target. */
export const SidebarHiddenFocus: Story = {
  args: { ...edgeOf() },
  async play({ canvas, globals, userEvent }) {
    if (globals.theme !== "minimal") return;
    const names = ["Create", "Account: Todoi", "Show sidebar"];
    const boxes = names.map((name) => canvas.getByRole("button", { name }).getBoundingClientRect());
    for (const box of boxes) await expect([box.width, box.height]).toEqual([32, 32]);
    const center = (r: DOMRect) => r.left + r.width / 2;
    for (const at of [1, 2]) await expect(center(boxes[at]!) - center(boxes[at - 1]!)).toBeCloseTo(32, 1);
    const ring = (el: HTMLElement) => {
      const cs = getComputedStyle(el);
      return { line: cs.outlineWidth, square: el.getBoundingClientRect().width + 2 * (parseFloat(cs.outlineOffset) + parseFloat(cs.outlineWidth)) };
    };
    // From the title, Tab walks the row in order: the Project's buttons, then the three
    canvas.getByRole("button", { name: "Rename Project: Helicopter sales" }).focus();
    for (const name of ["Members", "Share", "Create", "Account: Todoi", "Show sidebar"]) {
      await userEvent.tab();
      await expect(canvas.getByRole("button", { name })).toHaveFocus();
      if (names.includes(name)) await expect(ring(canvas.getByRole("button", { name }))).toEqual({ line: "1px", square: 24 });
    }
  },
};
/** The sidebar docked left and hidden: the toggle, the account button and + Create lead the row, then the hairline, then
 * the title. The account menu's left edge sits on the toggle's. */
export const SidebarLeft: Story = {
  args: { sidebarSide: "left", ...edgeOf("left") },
  async play({ canvas, canvasElement, globals, userEvent }) {
    await settle();
    const toggle = canvas.getByRole("button", { name: "Show sidebar" });
    const account = canvas.getByRole("button", { name: "Account: Todoi" });
    const title = canvas.getByRole("button", { name: "Rename Project: Helicopter sales" });
    const sep = titleRow(canvasElement).querySelector(".td-pagehead-sep")!.getBoundingClientRect();
    await expect(toggle.getBoundingClientRect().right).toBeLessThanOrEqual(account.getBoundingClientRect().left);
    const create = canvas.getByRole("button", { name: "Create" }).getBoundingClientRect();
    await expect(account.getBoundingClientRect().right).toBeLessThanOrEqual(create.left);
    await expect(create.right).toBeLessThanOrEqual(sep.left);
    await expect(sep.right).toBeLessThanOrEqual(title.getBoundingClientRect().left);
    await expect(mirrored(toggle)).toBe(true);
    await expect(toggle).toHaveAttribute("data-tip-side", "bottom-start");
    // The Project's buttons still end the row
    const buttons = [...titleRow(canvasElement).querySelectorAll("button")].filter(visible).map(nameOf);
    await expect(buttons.slice(-2)).toEqual(["Members", "Share"]);
    await userEvent.click(account);
    const menu = await within(canvasElement.ownerDocument.body).findByRole("menu");
    await waitFor(() => expect(menu).toBeVisible());
    await settle();
    const pair = toggle.closest(".td-nav-user")!.getBoundingClientRect();
    await expect(Math.abs(menu.getBoundingClientRect().left - pair.left)).toBeLessThanOrEqual(1);
    await expect(Math.abs(pair.left - (globals.theme === "minimal" ? toggle.querySelector("svg")! : toggle).getBoundingClientRect().left)).toBeLessThanOrEqual(1);
    await userEvent.keyboard("{Escape}");
  },
};

/** The sidebar's toggle and the header's are one control in two places: pressing it in the sidebar hides the sidebar
 * and gives it, the account button and + Create to the header, each where it stood (mirrored toggle glyph); pressing it
 * there brings the sidebar back. */
function Frame({ side, ...header }: ProjectPageProps & { side: "left" | "right" }) {
  const [open, setOpen] = useState(true);
  const toggle = (
    <SidebarToggle
      open={open}
      side={side}
      onToggle={(next) => {
        setOpen(next);
        onToggleSidebar(next);
      }}
    />
  );
  const sidebar = <Sidebar groups={[{ id: "g1", name: "Helicopters Europe", projects: [{ id: "p1", name: "Helicopter sales", icon: "rocket" }] }]} navItems={DEFAULT_NAV} activeId="p1" side={side} collapsed={!open} top={<SidebarTop side={side} create={createMenu(side)} account={accountMenu(side, toggle)} />} />;
  return (
    <div style={{ display: "flex", height: "100vh" }}>
      {side === "left" ? sidebar : null}
      <div style={{ flex: 1, minWidth: 0 }}>
        <ProjectPage {...header} sidebarSide={side} edge={open ? undefined : accountMenu(side, toggle)} create={createMenu(side)} />
      </div>
      {side === "right" ? sidebar : null}
    </div>
  );
}
export const SidebarToggleFlips: Story = {
  render: (args) => <Frame {...args} side="right" />,
  async play({ canvas, canvasElement, userEvent }) {
    onToggleSidebar.mockClear();
    const header = canvasElement.querySelector<HTMLElement>(".td-pagehead")!;
    const aside = canvasElement.querySelector("aside")!;
    const hide = within(aside).getByRole("button", { name: "Hide sidebar" });
    await expect(hide).toHaveAttribute("aria-expanded", "true");
    await expect(mirrored(hide)).toBe(false);
    await expect(within(header).queryByRole("button", { name: /sidebar/ })).toBeNull();
    await expect(within(header).queryByRole("button", { name: "Create" })).toBeNull();
    const glyph = hide.querySelector("svg")!.getBoundingClientRect();
    const places = (root: HTMLElement) => ["Create", "Account: Todoi"].map((name) => within(root).getByRole("button", { name }).getBoundingClientRect().left);
    const inSidebar = places(aside);
    await userEvent.click(hide);
    const show = await within(header).findByRole("button", { name: "Show sidebar" });
    await expect(show).toHaveAttribute("aria-expanded", "false");
    await expect(mirrored(show)).toBe(true);
    await expect(show).not.toHaveAttribute("aria-describedby");
    // The same glyph in the same box
    const shown = show.querySelector("svg")!.getBoundingClientRect();
    await expect([shown.width, shown.height]).toEqual([glyph.width, glyph.height]);
    // + Create and the account button stand where they stood once the sidebar has slid shut (within its hairline and a
    // rounded pixel)
    await waitFor(() => {
      const inHeader = places(header);
      expect(Math.max(...inSidebar.map((left, i) => Math.abs(inHeader[i]! - left))), `${inSidebar.join(", ")} → ${inHeader.join(", ")}`).toBeLessThanOrEqual(2);
    });
    await expect(aside).toHaveAttribute("aria-hidden", "true");
    await userEvent.click(show);
    await waitFor(() => expect(within(header).queryByRole("button", { name: /sidebar/ })).toBeNull());
    await expect(within(aside).getByRole("button", { name: "Hide sidebar" })).toHaveAttribute("aria-expanded", "true");
    await expect(onToggleSidebar.mock.calls).toEqual([[false], [true]]);
    await expect(canvas.getByRole("button", { name: "Rename Project: Helicopter sales" })).toBeInTheDocument();
  },
};
export const SidebarToggleFlipsLeft: Story = { ...SidebarToggleFlips, render: (args) => <Frame {...args} side="left" /> };

/** The story's host: what a play function changes from outside, as the app does (the connection drops). */
const host: { setOnline?: (online: boolean) => void } = {};
function GoesOffline(args: ProjectPageProps) {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    host.setOnline = setOnline;
    return () => {
      host.setOnline = undefined;
    };
  }, []);
  return <ProjectPage {...args} status={<ConnectionStatus online={online} pending={online ? 0 : 2} />} />;
}
/** The pill coming and going moves no button: the space before the buttons takes it. */
export const StatusPillMovesNothing: Story = {
  args: { ...edgeOf() },
  render: (args) => <GoesOffline {...args} />,
  async play({ canvasElement }) {
    await settle();
    const pill = () => canvasElement.querySelector(".td-pagehead .td-connection");
    await expect(pill()).toBeNull();
    const before = layout(canvasElement);
    host.setOnline?.(false);
    await waitFor(() => expect(pill()).not.toBeNull());
    await settle();
    await expect(layout(canvasElement)).toBe(before);
    host.setOnline?.(true);
    await waitFor(() => expect(pill()).toHaveTextContent(/Saved|Sent/));
    await expect(layout(canvasElement)).toBe(before);
  },
};
/** Not logged in: the account button says so, and its menu leads with "Not logged in" over Log in and Create account */
export const Guest: Story = {
  args: { ...edgeOf("right", false) },
  render: (args) => <ProjectPage {...args} nav={NAV} />,
  async play({ canvas, canvasElement, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: "Account (not logged in)" }));
    const page = within(canvasElement.ownerDocument.body);
    const menu = await page.findByRole("menu");
    await expect(within(menu).getByText("Not logged in")).toBeInTheDocument();
    await expect(within(menu).getAllByRole("menuitem").map((r) => r.textContent)).toEqual(["Account", "Settings", "Log in", "Create account"]);
    onCreateAccount.mockClear();
    await userEvent.click(within(menu).getByRole("menuitem", { name: "Create account" }));
    await expect(onCreateAccount).toHaveBeenCalledOnce();
    await waitFor(() => expect(page.queryByRole("menu")).not.toBeInTheDocument());
  },
};
/** A long name truncates: it keeps the row to one line and ends before the first button after it */
export const LongTitle: Story = {
  args: { title: "Helicopter sales and after-market maintenance contracts for Belgium, the Netherlands, Luxembourg and the rest of the Benelux region", ...edgeOf() },
  async play({ canvas, canvasElement }) {
    await settle();
    const text = canvasElement.querySelector<HTMLElement>(".td-nav-title-text")!;
    await expect(text.scrollWidth).toBeGreaterThan(text.clientWidth);
    await expect(getComputedStyle(text).textOverflow).toBe("ellipsis");
    const title = canvas.getByRole("button", { name: /^Rename Project/ }).getBoundingClientRect();
    await expect(title.right).toBeLessThanOrEqual(canvas.getByRole("button", { name: "Members" }).getBoundingClientRect().left);
    const row = titleRow(canvasElement).getBoundingClientRect();
    for (const button of [...titleRow(canvasElement).querySelectorAll("button")].filter(visible)) {
      const box = button.getBoundingClientRect();
      // Minimal's 32px targets hang 8px past their glyphs, so the glyph ends on the row's edge; Rounded's +, account and
      // sidebar buttons hang 12px into the gutter, where they stand in the sidebar
      const hang = document.documentElement.dataset.theme === "minimal" ? 8 : button.closest(".td-pagehead-edge") ? 12 : 0;
      await expect(box.right, nameOf(button)).toBeLessThanOrEqual(row.right + hang + 0.5);
      await expect(box.top + box.height / 2, nameOf(button)).toBeCloseTo(row.top + row.height / 2, 0);
    }
  },
};
/** A tablet (820px): as on a desktop, the Project's own buttons sit on the title row, Members and Share, and the views row holds the views and the four
 * view tools on one line, side by side, with no ⋯ More to fold them into. Nothing runs past the screen. */
export const Tablet: Story = {
  globals: { viewport: { value: "tablet", isRotated: false } },
  args: { ...edgeOf() },
  async play({ canvas, canvasElement }) {
    await waitFor(() => expect(canvasElement.ownerDocument.documentElement.clientWidth).toBe(820));
    const bar = canvas.getByRole("toolbar", { name: "Project views and actions" });
    await waitFor(() => expect(bar).toHaveAttribute("data-split", "true"));
    await settle();
    const row = titleRow(canvasElement);
    const group = canvas.getByRole("group", { name: "Project" });
    await expect(row.contains(group)).toBe(true);
    await expect(within(group).getAllByRole("button").filter(visible).map(nameOf)).toEqual(["Members", "Share"]);
    const middle = (r: DOMRect) => r.top + r.height / 2;
    const offCentre = within(group).getAllByRole("button").filter((b) => Math.abs(middle(b.getBoundingClientRect()) - middle(row.getBoundingClientRect())) > 0.5);
    await expect(offCentre.map(nameOf)).toEqual([]);
    const tools = bar.querySelector<HTMLElement>(":scope > .td-subnav-actions")!;
    await expect([...tools.querySelectorAll<HTMLElement>(".td-subnav-action")].filter(visible).map(nameOf)).toEqual(["Show saved views", "Filter", "Sort", "Appearance"]);
    await expect(within(bar).queryByRole("button", { name: /^More/ })).toBeNull();
    for (const name of ["Members", "Share"]) await expect(within(bar).queryByRole("button", { name })).toBeNull();
    await expect(new Set([...bar.querySelectorAll<HTMLElement>(".td-subnav-seg, .td-subnav-action")].filter(visible).map((b) => Math.round(middle(b.getBoundingClientRect())))).size).toBe(1);
    // Side by side: none overlapping the one before it
    const shown = [...bar.querySelectorAll<HTMLElement>(".td-subnav-seg, .td-subnav-action")].filter(visible).sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    await expect(shown.slice(1).filter((b, i) => b.getBoundingClientRect().left < shown[i]!.getBoundingClientRect().right - 0.5).map(nameOf)).toEqual([]);
    const doc = canvasElement.ownerDocument.documentElement;
    const outside = [...canvasElement.querySelectorAll<HTMLElement>(".td-pagehead button, .td-pagehead [role=button]")].filter(visible).filter((b) => b.getBoundingClientRect().left < 0 || b.getBoundingClientRect().right > doc.clientWidth);
    await expect(outside.map((b) => `${nameOf(b)} ${b.getBoundingClientRect().left}–${b.getBoundingClientRect().right} of ${doc.clientWidth}`)).toEqual([]);
  },
};
/** A phone: the views row is the compact row (its own fit ladder), + Create and the account pair end the title row,
 * and nothing runs past the screen. The title still starts on the first view's ink, and the views are evenly apart. */
export const Phone: Story = {
  globals: { viewport: { value: "phone", isRotated: false } },
  args: { ...edgeOf() },
  async play({ canvas, canvasElement }) {
    const bar = canvas.getByRole("toolbar", { name: "Project views and actions" });
    // The viewport may still be on its way from the desktop's width, where the bar is split
    await waitFor(() => expect(bar).not.toHaveAttribute("data-split"));
    await waitFor(() => expect(bar).toHaveAttribute("data-fit"));
    await settle();
    const buttons = [...titleRow(canvasElement).querySelectorAll("button")].filter(visible).map(nameOf);
    await expect(buttons.slice(-3)).toEqual(["Create", "Account: Todoi", "Show sidebar"]);
    // Nothing past the screen's edge (asked again until the viewport has settled at the phone's width)
    const doc = canvasElement.ownerDocument.documentElement;
    await waitFor(() => {
      const outside = [...canvasElement.querySelectorAll<HTMLElement>(".td-pagehead button, .td-pagehead [role=button]")].filter(visible).filter((b) => b.getBoundingClientRect().left < 0 || b.getBoundingClientRect().right > doc.clientWidth);
      expect(outside.map((b) => `${nameOf(b)} ${b.getBoundingClientRect().left}–${b.getBoundingClientRect().right} of ${doc.clientWidth}`)).toEqual([]);
    });
    const title = canvasElement.querySelector(".td-nav-title-text")!.getBoundingClientRect();
    const firstView = ink(within(bar).getByRole("button", { name: "List" }));
    await expect(Math.abs(title.left - firstView.left), `title ${title.left} · List ${firstView.left}`).toBeLessThanOrEqual(0.5);
    const tabs = ["List", "Board", "Calendar"].map((name) => ink(within(bar).getByRole("button", { name })));
    const gaps = tabs.slice(1).map((t, i) => t.left - tabs[i]!.right);
    await expect(Math.abs(gaps[0]! - gaps[1]!), `gaps between the views ${gaps.map((g) => g.toFixed(1)).join(", ")}`).toBeLessThanOrEqual(1);
  },
};

/*
 * Rounded on a touch phone: the views row's ladder is actions → words → folded. While they fit, the views keep their
 * words beside Filter, Sort and ⋯ (data-fit="folded", data-views="words"); a narrower phone gets their glyphs. Either
 * way the row is one line with nothing overlapping or past its edge, and the first view's ink is on the title's edge.
 * (Touch is forced with html[data-force-touch]: Storybook's viewport only sets the width.)
 */
const PHONE_WIDTHS = {
  phone390: { name: "Phone 390", styles: { width: "390px", height: "844px" }, type: "mobile" },
  phone320: { name: "Phone 320", styles: { width: "320px", height: "640px" }, type: "mobile" },
};
const touchPhone = (viewport: keyof typeof PHONE_WIDTHS) => ({
  parameters: { viewport: { options: PHONE_WIDTHS } },
  globals: { viewport: { value: viewport, isRotated: false } },
  args: { ...edgeOf() },
  beforeEach() {
    const root = document.documentElement;
    root.setAttribute("data-force-touch", "true");
    applyViewportAttrs(getViewport());
    return () => {
      root.removeAttribute("data-force-touch");
      applyViewportAttrs(getViewport());
    };
  },
});
/** The views row on a phone: one line, its controls side by side (none overlapping, none past the row or the screen),
 * the first view's ink on the title's edge. Returns the row's shown controls, left to right. */
async function expectPhoneRow(canvasElement: HTMLElement, bar: HTMLElement, edge = 0.5) {
  await settle();
  const doc = canvasElement.ownerDocument.documentElement;
  const shown = [...bar.querySelectorAll<HTMLElement>(".td-subnav-seg, .td-subnav-action")].filter(visible).sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
  const middles = new Set(shown.map((b) => Math.round(b.getBoundingClientRect().top + b.getBoundingClientRect().height / 2)));
  await expect(middles.size, `${shown.map(nameOf).join(", ")} on ${[...middles].join(", ")}`).toBe(1);
  const overlaps = shown.slice(1).filter((b, i) => b.getBoundingClientRect().left < shown[i]!.getBoundingClientRect().right - 0.5);
  await expect(overlaps.map((b) => nameOf(b))).toEqual([]);
  // (On touch, Rounded's actions hang 6px into the header's gutter by design, so the last glyph ends under the sidebar toggle's)
  const hang = Math.max(0, -parseFloat(getComputedStyle(bar.querySelector(":scope > .td-subnav-actions")!).marginRight));
  await expect(bar.scrollWidth, `the row's content ${bar.scrollWidth}px in ${bar.clientWidth}px + ${hang}px hang`).toBeLessThanOrEqual(bar.clientWidth + hang);
  const outside = shown.filter((b) => b.getBoundingClientRect().left < 0 || b.getBoundingClientRect().right > doc.clientWidth);
  await expect(outside.map((b) => `${nameOf(b)} ${b.getBoundingClientRect().left}–${b.getBoundingClientRect().right} of ${doc.clientWidth}`)).toEqual([]);
  const title = canvasElement.querySelector(".td-nav-title-text")!.getBoundingClientRect();
  const firstView = ink(within(bar).getByRole("button", { name: "List" }));
  await expect(Math.abs(title.left - firstView.left), `title ${title.left} · List ${firstView.left}`).toBeLessThanOrEqual(edge);
  return shown;
}
/** A 390px touch phone: Rounded's views are words, beside Filter, Sort and ⋯ (the rest folded behind ⋯), with room
 * between Calendar's word and Filter. Minimal keeps its own ladder (its views are words at every level). */
export const PhoneViewWords: Story = {
  ...touchPhone("phone390"),
  async play({ canvas, canvasElement, globals }) {
    const bar = canvas.getByRole("toolbar", { name: "Project views and actions" });
    await waitFor(() => expect(canvasElement.ownerDocument.documentElement.clientWidth).toBe(390));
    if (globals.theme === "minimal") {
      await waitFor(() => expect(bar).toHaveAttribute("data-fit"));
      await expect(bar).not.toHaveAttribute("data-views");
      await expectPhoneRow(canvasElement, bar);
      return;
    }
    await waitFor(() => expect(bar).toHaveAttribute("data-views", "words"));
    await expect(bar).toHaveAttribute("data-fit", "folded");
    const shown = await expectPhoneRow(canvasElement, bar);
    await expect(shown.map(nameOf)).toEqual(["List", "Board", "Calendar", "Filter", "Sort", "More"]);
    for (const name of ["List", "Board", "Calendar"]) {
      const tab = within(bar).getByRole("button", { name });
      await expect(parseFloat(getComputedStyle(tab).fontSize)).toBeGreaterThan(0);
      await expect(tab).not.toHaveClass("td-tooltip-labeled");
    }
    const calendar = ink(within(bar).getByRole("button", { name: "Calendar" }));
    const filter = within(bar).getByRole("button", { name: "Filter" }).querySelector("svg")!.getBoundingClientRect();
    await expect(filter.left - calendar.right, `Calendar's word ends at ${calendar.right}, Filter's glyph starts at ${filter.left}`).toBeGreaterThanOrEqual(8);
  },
};
/** A 320px touch phone: too narrow for the words, so Rounded's views are glyphs (still on the title's edge). */
export const PhoneViewGlyphs: Story = {
  ...touchPhone("phone320"),
  async play({ canvas, canvasElement, globals }) {
    const bar = canvas.getByRole("toolbar", { name: "Project views and actions" });
    await waitFor(() => expect(canvasElement.ownerDocument.documentElement.clientWidth).toBe(320));
    await waitFor(() => expect(bar).toHaveAttribute("data-fit", "folded"));
    await expect(bar).not.toHaveAttribute("data-views");
    // (Minimal's 32px-shrunk targets at 320px put List's word 0.7px off the title's edge, as before the words level)
    const shown = await expectPhoneRow(canvasElement, bar, globals.theme === "minimal" ? 1 : 0.5);
    await expect(shown.map(nameOf)).toEqual(["List", "Board", "Calendar", "Filter", "Sort", "More"]);
    if (globals.theme !== "minimal") for (const name of ["List", "Board", "Calendar"]) await expect(getComputedStyle(within(bar).getByRole("button", { name })).fontSize).toBe("0px");
  },
};
