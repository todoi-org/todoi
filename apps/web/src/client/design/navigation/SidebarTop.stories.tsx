import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor, within } from "storybook/test";

import { AccountMenu, CreateMenu, NavSearch, SidebarClose, SidebarToggle, type CreateKind } from "./NavControls";
import type { SearchSources } from "./SearchDropdown";
import { DEFAULT_NAV, Sidebar, type SidebarGroup } from "./Sidebar";
import { SidebarTop, type SidebarTopProps } from "./SidebarTop";

const SOURCES: SearchSources = {
  groups: [{ id: "g1", name: "Helicopters Europe", projects: [{}, {}] }],
  projects: [
    { id: "p1", name: "Helicopter sales", icon: "rocket", color: "var(--label-orange)", groupName: "Helicopters Europe" },
    { id: "p2", name: "Marketing site", icon: "globe", color: "var(--label-blue)", groupName: "Internal" },
  ],
  items: [{ id: "i1", projectId: "p1", itemId: "HE-115", title: "Prepare the helicopter quote", listName: "Doing" }],
  inbox: [{ id: "x1", projectId: null, title: "Call the helicopter insurer" }],
};
const GROUPS: SidebarGroup[] = [
  { id: "g1", name: "Helicopters Europe", projects: [{ id: "p1", name: "Helicopter sales", icon: "rocket", color: "var(--icon-orange)", iconColor: "orange" }, { id: "p2", name: "Maintenance plans", icon: "wrench", color: "var(--icon-teal)", iconColor: "teal" }] },
  { id: "g2", name: "Internal", projects: [{ id: "p3", name: "Marketing site", icon: "globe", color: "var(--icon-blue)", iconColor: "blue" }] },
];

// The host's callbacks (AppShell's): the parts SidebarTop holds take them, not SidebarTop
const onCreate = fn();
const onToggle = fn();
const onClose = fn();
const onLogout = fn();
const onCreateAccount = fn();
const onSearchSelect = fn();
const onSearchChange = fn();
const onSeeAll = fn();

interface PartsOptions {
  side?: "left" | "right";
  signedIn?: boolean;
  /** A phone or tablet sheet: × in the toggle's place */
  sheet?: boolean;
  kinds?: ReadonlyArray<CreateKind>;
}
/** What AppShell passes: + Create, the account button with the toggle (or ×) as its child, the search field */
const parts = ({ side = "right", signedIn = true, sheet = false, kinds }: PartsOptions = {}) => ({
  side,
  create: <CreateMenu side={side} kinds={kinds} onCreate={onCreate} />,
  account: (
    <AccountMenu
      user={signedIn ? { name: "Todoi", email: "info@todoi.org", avatarColor: "var(--label-teal)" } : { name: "Guest" }}
      signedIn={signedIn}
      accountLabel={signedIn ? "Todoi" : undefined}
      onOpenAccount={fn()}
      onOpenSettings={fn()}
      onLogout={onLogout}
      onLogin={fn()}
      onCreateAccount={onCreateAccount}
      side={side}
    >
      {sheet ? <SidebarClose onClose={onClose} /> : <SidebarToggle open onToggle={onToggle} side={side} />}
    </AccountMenu>
  ),
  search: <NavSearch side={side} sources={SOURCES} onSelect={onSearchSelect} onChange={onSearchChange} onSeeAll={onSeeAll} />,
});

/** The sidebar beside the page, docked on its side, with SidebarTop as its first rows (Sidebar's `top`) */
const docked = (args: SidebarTopProps, modal = false) => {
  const sidebar = <Sidebar groups={GROUPS} navItems={DEFAULT_NAV} activeId="p1" side={args.side} modal={modal} onClose={onClose} top={<SidebarTop {...args} />} />;
  return (
    <div style={{ display: "flex", height: "100vh", background: "var(--chrome-canvas)" }}>
      {args.side === "left" ? sidebar : null}
      <div style={{ flex: 1 }} />
      {args.side === "left" ? null : sidebar}
    </div>
  );
};

const meta = {
  title: "Navigation/SidebarTop",
  component: SidebarTop,
  args: parts(),
  render: (args) => docked(args),
  parameters: {
    layout: "fullscreen",
    docs: { description: { component: "The sidebar's first rows, which took over what the top bar held: + Create, then the account button grouped with the sidebar toggle at the row's outer end (on a phone or tablet sheet, × in the toggle's place), then the search field across the sidebar. The host passes the parts (CreateMenu, AccountMenu with SidebarToggle or SidebarClose as its child, NavSearch) and renders it through Sidebar's `top`. The search's suggestions are wider than the sidebar and open over the page." } },
  },
} satisfies Meta<typeof SidebarTop>;
export default meta;
type Story = StoryObj<typeof meta>;

const settle = async () => {
  await document.fonts.ready;
  await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined)));
};
const mirrored = (toggle: HTMLElement) => getComputedStyle(toggle.querySelector("svg")!).transform === "matrix(-1, 0, 0, 1, 0, 0)";
const topOf = (root: HTMLElement) => root.querySelector<HTMLElement>(".td-sidebar-top")!;
/** Where a control's ink is: a glyph's drawn shapes (without their stroke), or the avatar's disc */
function ink(control: HTMLElement): DOMRect {
  const avatar = control.querySelector<HTMLElement>(".td-avatar, .td-nav-guest");
  if (avatar) return avatar.getBoundingClientRect();
  const shapes = [...control.querySelectorAll("svg > *")].map((s) => s.getBoundingClientRect());
  const left = Math.min(...shapes.map((r) => r.left));
  const right = Math.max(...shapes.map((r) => r.right));
  return new DOMRect(left, shapes[0]!.top, right - left, shapes[0]!.height);
}
/**
 * The row's three controls, Create, the account button and the toggle (or ×), from the window's left: evenly spaced.
 * Rounded's glyphs differ in size (a 20px plus, a 28px avatar disc), so the ink is evenly apart; Minimal's are all
 * 16px glyphs, so their centres are.
 */
async function expectEvenlySpaced(root: HTMLElement, minimal: boolean, outer: string) {
  const row = topOf(root).querySelector<HTMLElement>(".td-sidebar-toprow")!;
  const controls = [within(row).getByRole("button", { name: "Create" }), within(row).getByRole("button", { name: /^Account/ }), within(row).getByRole("button", { name: outer })].sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
  const boxes = controls.map(ink);
  const steps = minimal ? boxes.slice(1).map((b, i) => b.left + b.width / 2 - (boxes[i]!.left + boxes[i]!.width / 2)) : boxes.slice(1).map((b, i) => b.left - boxes[i]!.right);
  const said = controls.map((c, i) => `${c.getAttribute("aria-label")} ${boxes[i]!.left.toFixed(1)}–${boxes[i]!.right.toFixed(1)}`).join(" · ");
  await expect(Math.abs(steps[0]! - steps[1]!), `${minimal ? "centres" : "gaps"} ${steps.map((s) => s.toFixed(1)).join(", ")}: ${said}`).toBeLessThanOrEqual(1);
}
/** The search's suggestions open over the page: wider than the sidebar, under the field, inside the window, their
 * outer edge on the field's. */
async function expectSuggestionsPlaced(root: HTMLElement, side: "left" | "right") {
  const field = within(topOf(root)).getByRole("combobox", { name: "Search" });
  const dropdown = root.ownerDocument.querySelector<HTMLElement>(".td-search-dropdown")!;
  await waitFor(() => expect(dropdown).toBeVisible());
  await settle();
  const box = dropdown.getBoundingClientRect();
  const wrap = field.closest(".td-nav-search")!.getBoundingClientRect();
  const sidebar = root.querySelector("aside")!.getBoundingClientRect();
  const doc = root.ownerDocument.documentElement;
  await expect(box.width, `dropdown ${box.width} · sidebar ${sidebar.width}`).toBeGreaterThan(sidebar.width);
  await expect(box.top).toBeGreaterThanOrEqual(wrap.bottom);
  await expect(box.top - wrap.bottom).toBeLessThanOrEqual(8);
  const inside = { left: box.left >= 0, right: box.right <= doc.clientWidth, top: box.top >= 0, bottom: box.bottom <= doc.clientHeight };
  await expect(inside, `dropdown ${box.left}–${box.right} × ${box.top}–${box.bottom} in ${doc.clientWidth} × ${doc.clientHeight}`).toEqual({ left: true, right: true, top: true, bottom: true });
  if (side === "right") await expect(Math.abs(box.right - wrap.right)).toBeLessThanOrEqual(1);
  else await expect(Math.abs(box.left - wrap.left)).toBeLessThanOrEqual(1);
}

/** Docked right: Create, the account button and the toggle at the row's right end, level with the page's title row;
 * the search field across the sidebar under them. The toggle says the sidebar shows. */
export const Default: Story = {
  async play({ canvas, canvasElement, globals }) {
    await settle();
    const row = topOf(canvasElement).querySelector<HTMLElement>(".td-sidebar-toprow")!;
    const order = within(row).getAllByRole("button").sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    await expect(order.map((b) => b.getAttribute("aria-label"))).toEqual(["Create", "Account: Todoi", "Hide sidebar"]);
    const toggle = canvas.getByRole("button", { name: "Hide sidebar" });
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(mirrored(toggle)).toBe(false);
    // The pair sits at the row's outer (right) end
    const pad = parseFloat(getComputedStyle(topOf(canvasElement)).paddingRight);
    const outer = (globals.theme === "minimal" ? toggle.querySelector("svg")! : toggle).getBoundingClientRect();
    await expect(Math.abs(topOf(canvasElement).getBoundingClientRect().right - pad - outer.right), `toggle ends at ${outer.right}`).toBeLessThanOrEqual(1);
    // The field is under the row, across the row's width
    const field = canvas.getByRole("combobox", { name: "Search" }).closest(".td-nav-search")!.getBoundingClientRect();
    await expect(field.top).toBeGreaterThanOrEqual(row.getBoundingClientRect().bottom);
    await expect(Math.abs(field.width - row.getBoundingClientRect().width)).toBeLessThanOrEqual(1);
    // Level with the title row: the row starts as far from the sidebar's top as the page's header pads its own
    await expect(row.getBoundingClientRect().top - canvasElement.querySelector("aside")!.getBoundingClientRect().top).toBe(globals.theme === "minimal" ? 20 : 16);
    await expectEvenlySpaced(canvasElement, globals.theme === "minimal", "Hide sidebar");
  },
};
/** + Create: New Item, New List, New Project, New Project group; a pick goes to the host and closes the menu. The
 * menu hangs under the button, its right edge on the button's. */
export const CreateMenuOpen: Story = {
  async play({ canvas, canvasElement, userEvent }) {
    onCreate.mockClear();
    const trigger = canvas.getByRole("button", { name: "Create" });
    await userEvent.click(trigger);
    const page = within(canvasElement.ownerDocument.body);
    const menu = await page.findByRole("menu");
    await waitFor(() => expect(menu).toBeVisible());
    await settle();
    await expect(within(menu).getAllByRole("menuitem").map((r) => r.textContent)).toEqual(["New Item", "New List", "New Project", "New Project group"]);
    const box = menu.getBoundingClientRect();
    await expect(box.top).toBeGreaterThan(trigger.getBoundingClientRect().bottom);
    await expect(Math.abs(box.right - trigger.getBoundingClientRect().right)).toBeLessThanOrEqual(1);
    await expect(box.right).toBeLessThanOrEqual(canvasElement.ownerDocument.documentElement.clientWidth);
    await userEvent.click(within(menu).getByRole("menuitem", { name: "New List" }));
    await expect(onCreate).toHaveBeenCalledWith("list");
    await waitFor(() => expect(page.queryByRole("menu")).not.toBeInTheDocument());
  },
};
/** Outside a Project there is nothing to add a List to: New List isn't offered */
export const CreateMenuOutsideAProject: Story = {
  args: parts({ kinds: ["item", "project", "group"] }),
  async play({ canvas, canvasElement, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: "Create" }));
    const menu = await within(canvasElement.ownerDocument.body).findByRole("menu");
    await expect(within(menu).getAllByRole("menuitem").map((r) => r.textContent)).toEqual(["New Item", "New Project", "New Project group"]);
    await userEvent.keyboard("{Escape}");
  },
};
/** The account menu hangs from the pair, its right edge on the group's: the account row names the account and its
 * address, then Settings and Log out; focus comes back to the account button. */
export const AccountMenuOpen: Story = {
  async play({ canvas, canvasElement, userEvent }) {
    onLogout.mockClear();
    const trigger = canvas.getByRole("button", { name: "Account: Todoi" });
    await userEvent.click(trigger);
    const page = within(canvasElement.ownerDocument.body);
    const menu = await page.findByRole("menu");
    await waitFor(() => expect(menu).toBeVisible());
    await settle();
    await expect(within(menu).getByRole("menuitem", { name: "Todoi info@todoi.org" })).toBeVisible();
    await expect(within(menu).getAllByRole("menuitem").map((r) => r.getAttribute("aria-label") ?? r.textContent)).toEqual(["Todoiinfo@todoi.org", "Settings", "Log out"]);
    const pair = trigger.closest(".td-nav-user")!.getBoundingClientRect();
    await expect(Math.abs(menu.getBoundingClientRect().right - pair.right)).toBeLessThanOrEqual(1);
    await expect(menu.getBoundingClientRect().top).toBeGreaterThan(pair.bottom);
    await userEvent.click(within(menu).getByRole("menuitem", { name: "Log out" }));
    await expect(onLogout).toHaveBeenCalledOnce();
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};
/** Not logged in: the account button says so, and its menu leads with "Not logged in" */
export const Guest: Story = {
  args: parts({ signedIn: false }),
  async play({ canvas, canvasElement, globals, userEvent }) {
    onCreateAccount.mockClear();
    await userEvent.click(canvas.getByRole("button", { name: "Account (not logged in)" }));
    const page = within(canvasElement.ownerDocument.body);
    const menu = await page.findByRole("menu");
    await expect(within(menu).getByText("Not logged in")).toBeInTheDocument();
    await expect(within(menu).getAllByRole("menuitem").map((r) => r.textContent)).toEqual(["Account", "Settings", "Log in", "Create account"]);
    await userEvent.click(within(menu).getByRole("menuitem", { name: "Create account" }));
    await expect(onCreateAccount).toHaveBeenCalledOnce();
    await waitFor(() => expect(page.queryByRole("menu")).not.toBeInTheDocument());
    await expectEvenlySpaced(canvasElement, globals.theme === "minimal", "Hide sidebar");
  },
};
/** A phone's sheet: × in the toggle's place (a smaller glyph, pulled in to keep its distance), and no other close row */
export const Sheet: Story = {
  args: parts({ sheet: true }),
  globals: { viewport: { value: "phone", isRotated: false } },
  render: (args) => docked(args, true),
  async play({ canvasElement, globals, userEvent }) {
    onClose.mockClear();
    const page = within(canvasElement.ownerDocument.body);
    const sheet = await page.findByRole("dialog", { name: "Sidebar" });
    await waitFor(() => expect(sheet).toBeVisible());
    await waitFor(() => expect(sheet.getAnimations()).toHaveLength(0));
    const close = within(sheet).getAllByRole("button", { name: "Hide sidebar" });
    await expect(close).toHaveLength(1);
    await expect(close[0]!.closest(".td-sidebar-toprow")).not.toBeNull();
    await expect(within(sheet).getByRole("combobox", { name: "Search" })).toBeVisible();
    await expectEvenlySpaced(sheet, globals.theme === "minimal", "Hide sidebar");
    await userEvent.click(close[0]!);
    await expect(onClose).toHaveBeenCalledOnce();
  },
};
/** Docked left: the row mirrors, the toggle at its outer (left) end, then the account button, then Create; the
 * account menu's left edge on the pair's. */
export const DockedLeft: Story = {
  args: parts({ side: "left" }),
  async play({ canvas, canvasElement, globals, userEvent }) {
    await settle();
    const row = topOf(canvasElement).querySelector<HTMLElement>(".td-sidebar-toprow")!;
    const order = within(row).getAllByRole("button").sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    await expect(order.map((b) => b.getAttribute("aria-label"))).toEqual(["Hide sidebar", "Account: Todoi", "Create"]);
    const toggle = canvas.getByRole("button", { name: "Hide sidebar" });
    await expect(toggle).toHaveAttribute("data-tip-side", "bottom-start");
    await expect(mirrored(toggle)).toBe(false);
    const pad = parseFloat(getComputedStyle(topOf(canvasElement)).paddingLeft);
    const outer = (globals.theme === "minimal" ? toggle.querySelector("svg")! : toggle).getBoundingClientRect();
    await expect(Math.abs(outer.left - (topOf(canvasElement).getBoundingClientRect().left + pad)), `toggle starts at ${outer.left}`).toBeLessThanOrEqual(1);
    await expectEvenlySpaced(canvasElement, globals.theme === "minimal", "Hide sidebar");
    await userEvent.click(canvas.getByRole("button", { name: "Account: Todoi" }));
    const menu = await within(canvasElement.ownerDocument.body).findByRole("menu");
    await waitFor(() => expect(menu).toBeVisible());
    await settle();
    const pair = toggle.closest(".td-nav-user")!.getBoundingClientRect();
    await expect(Math.abs(menu.getBoundingClientRect().left - pair.left)).toBeLessThanOrEqual(1);
    await userEvent.keyboard("{Escape}");
  },
};
/** Search's suggestions: wider than the sidebar, so they open over the page, under the field, inside the window. The
 * field drives them as a combobox: it controls the listbox and points at the highlighted option. */
export const SearchSuggestions: Story = {
  async play({ canvas, canvasElement, userEvent }) {
    onSearchSelect.mockClear();
    const field = canvas.getByRole("combobox", { name: "Search" });
    await expect(field).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(field);
    const results = await canvas.findByRole("listbox", { name: "Search results" });
    await expectSuggestionsPlaced(canvasElement, "right");
    const first = within(results).getByRole("option", { name: /Helicopter sales/ });
    await expect(field).toHaveAttribute("aria-expanded", "true");
    await expect(field).toHaveAttribute("aria-controls", results.id);
    await expect(field).toHaveAttribute("aria-activedescendant", first.id);
    await userEvent.keyboard("{ArrowDown}");
    await expect(field).toHaveAttribute("aria-activedescendant", within(results).getByRole("option", { name: /Marketing site/ }).id);
    await userEvent.type(field, "zeppelin");
    await expect(canvas.getByRole("status")).toHaveTextContent("No Projects or Items match “zeppelin”");
    await expect(field).toHaveAttribute("aria-expanded", "false");
    await expect(field).not.toHaveAttribute("aria-activedescendant");
    await userEvent.clear(field);
    await userEvent.type(field, "quote");
    await expect(onSearchChange).toHaveBeenLastCalledWith("quote", true);
    await expect(field).toHaveAttribute("aria-activedescendant", canvas.getByRole("option", { name: /HE-115/ }).id);
    await userEvent.keyboard("{Enter}");
    await expect(onSearchSelect).toHaveBeenCalledWith("item", "i1", expect.objectContaining({ itemId: "HE-115" }));
    await waitFor(() => expect(canvas.queryByRole("listbox")).not.toBeInTheDocument());
    await expect(field).toHaveValue("");
  },
};
export const SearchSuggestionsLeft: Story = {
  args: parts({ side: "left" }),
  async play({ canvas, canvasElement, userEvent }) {
    await userEvent.click(canvas.getByRole("combobox", { name: "Search" }));
    await canvas.findByRole("listbox", { name: "Search results" });
    await expectSuggestionsPlaced(canvasElement, "left");
  },
};
/** Tab walks out of the search, not through its suggestions (the arrows do that), and leaving closes them so they never
 * cover the next control; the query stays. */
export const SearchTabOut: Story = {
  async play({ canvas, canvasElement, userEvent }) {
    const field = canvas.getByRole("combobox", { name: "Search" });
    await userEvent.click(field);
    await userEvent.type(field, "quote");
    const results = await canvas.findByRole("listbox", { name: "Search results" });
    for (const option of within(results).getAllByRole("option")) await expect(option).toHaveAttribute("tabindex", "-1");
    const wrap = canvasElement.querySelector(".td-nav-search")!;
    for (let i = 0; i < 5 && wrap.contains(document.activeElement); i++) await userEvent.tab();
    await expect(wrap.contains(document.activeElement)).toBe(false);
    await waitFor(() => expect(canvas.queryByRole("listbox")).not.toBeInTheDocument());
    await expect(field).toHaveValue("quote");
  },
};
/** "See all results" (shift+↵) closes the suggestions and hands the query to the host, which opens the Search page. */
export const SearchAll: Story = {
  async play({ canvas, userEvent }) {
    onSeeAll.mockClear();
    onSearchSelect.mockClear();
    const field = canvas.getByRole("combobox", { name: "Search" });
    await userEvent.click(field);
    await userEvent.type(field, "quote");
    // The dropdown fades in from nothing
    await waitFor(() => expect(canvas.getByRole("button", { name: /See all results/ })).toBeVisible());
    await userEvent.keyboard("{Shift>}{Enter}{/Shift}");
    await expect(onSeeAll).toHaveBeenCalledWith("quote");
    await expect(onSearchSelect).not.toHaveBeenCalled();
    await waitFor(() => expect(canvas.queryByRole("listbox")).not.toBeInTheDocument());
    await expect(field).toHaveValue("");
  },
};
