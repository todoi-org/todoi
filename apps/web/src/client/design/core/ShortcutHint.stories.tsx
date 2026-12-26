import type { Meta, StoryObj } from "@storybook/react-vite";
import { useEffect, useState } from "react";
import { expect, waitFor } from "storybook/test";

import { Button } from "./Button";
import { KeyNav } from "./KeyNav";
import { MenuItem, MenuPopover } from "./Menu";
import { Popover } from "./Popover";
import { Keys, SHORTCUT_HINTS, ShortcutHint, useShortcutHints } from "./ShortcutHint";
import { Toast } from "./Toast";

const hint = (id: string) => ({ id, parts: SHORTCUT_HINTS[id]!.parts });

// The app shell owns the hook and renders one ShortcutHint; this models a pointer action that a key could have done.
function FilterButtonWithHint() {
  const { hint: active, suggest, reset } = useShortcutHints(true);
  // Fresh 3-show budget per story render; the real budget persists in localStorage.
  useEffect(() => reset(), [reset]);
  return (
    <>
      <Button variant="outline" icon="filter" onClick={() => suggest("filter")}>Filter</Button>
      <ShortcutHint hint={active} />
    </>
  );
}

// Keyboard focus on an item of a KeyNav collection shows that item's keys while focus stays on its items.
function FocusedItemWithHint() {
  const { hint: active } = useShortcutHints(true);
  return (
    <>
      <KeyNav itemSelector=".td-card" onItemKey={() => {}} style={{ display: "grid", gap: 8, maxWidth: 280 }}>
        <div className="td-card" data-drag-id="a" style={{ padding: 8 }}>First item</div>
        <div className="td-card" data-drag-id="b" style={{ padding: 8 }}>Second item</div>
      </KeyNav>
      <Button variant="outline">Elsewhere</Button>
      <ShortcutHint hint={active} />
    </>
  );
}

// Surfaces that name their keys with data-td-hint (DESIGN.md › Shortcut suggestions), each with one focusable place.
function SurfacesWithHint({ paused = false }: { paused?: boolean }) {
  const { hint: active } = useShortcutHints(true, { paused });
  const [sortOpen, setSortOpen] = useState(false);
  return (
    <div style={{ display: "grid", gap: 12, maxWidth: 360 }}>
      <KeyNav itemSelector=".td-list-row" data-td-item-hint="inbox-focus" onItemKey={() => {}}>
        <div className="td-list-row" data-drag-id="i1" style={{ padding: 8 }}>Inbox Item</div>
      </KeyNav>
      <table>
        <tbody>
          <tr className="td-table-row" tabIndex={0} aria-label="Open Website" data-td-hint="table-row">
            <td>Website</td>
            <td><button type="button">Settings for Website</button></td>
          </tr>
          <tr className="td-table-row" tabIndex={0} aria-label="Open Work" data-td-hint="group-row">
            <td>Work</td>
          </tr>
        </tbody>
      </table>
      <div data-td-hint="overlay-focus" role="group" aria-label="Item window">
        <Button variant="outline">Watch</Button>
        <textarea aria-label="Description" />
        <div data-td-hint="overlay-comment">
          <textarea aria-label="Comment" />
        </div>
      </div>
      <input aria-label="Search" data-td-hint="search-field" />
      <MenuPopover label="Create" tier="nav" placement="bottom-start" trigger={<button type="button">Create</button>}>
        <MenuItem icon="plus">New Item</MenuItem>
        <MenuItem icon="folder" drill>Move to Project</MenuItem>
      </MenuPopover>
      <Popover open={sortOpen} onOpenChange={setSortOpen} tier="toolbar" role="dialog" aria-label="Sort options" placement="bottom-start" trigger={<button type="button">Sort</button>}>
        <button type="button">Due date</button>
        <button type="button">Priority</button>
      </Popover>
      <ShortcutHint hint={active} />
    </div>
  );
}

// Arriving on List view shows its three keys until a key is used on the page.
function PageKeysWithHint({ delay = 0 }: { delay?: number }) {
  const { hint: active } = useShortcutHints(true, { page: { id: "list", arrival: "story" }, pageDelay: delay });
  return (
    <>
      <input aria-label="Title" />
      <ShortcutHint hint={active} />
    </>
  );
}

const hintText = (el: HTMLElement) => el.ownerDocument.querySelector(".td-hint")?.textContent ?? null;

const meta = {
  title: "Core/ShortcutHint",
  component: ShortcutHint,
  args: { hint: hint("item") },
  parameters: { docs: { description: { component: "The quiet \"Suggest shortcuts\" pill with kbd chips, at the bottom centre of the content area (above the Toast or the BulkBar while one is up; desktop width only, which the app shell decides with hintPillFits). The app shell owns useShortcutHints (after pointer actions: one at a time, gone after 6s or on any keypress, at most three shows per situation; keyboard focus on an item, a table row, the Item window, a navbar menu or panel, or the search field shows its keys for as long as focus stays there) and renders one ShortcutHint with its hint; SHORTCUT_HINTS names the situations. It is aria-hidden, a pointer-user nudge rather than an announcement. Keys renders the same chips for the ? dialog and Settings." } } },
} satisfies Meta<typeof ShortcutHint>;
export default meta;
type Story = StoryObj<typeof meta>;

export const ItemActions: Story = {};
export const SingleKey: Story = { args: { hint: hint("add-item") } };
export const Chord: Story = { args: { hint: hint("view-board") } };
export const Modified: Story = { args: { hint: hint("move-item") } };
export const Hidden: Story = {
  args: { hint: null },
  async play({ canvasElement }) {
    await expect(canvasElement.querySelector(".td-hint")).toBeNull();
  },
};
export const KeyChips: Story = {
  render: () => <Keys keys={["ctrl", "+", "shift", "+", "K"]} />,
};
export const SuggestAfterPointer: Story = {
  render: () => <FilterButtonWithHint />,
  async play({ canvas, canvasElement, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: "Filter" }));
    await waitFor(() => expect(canvasElement.querySelector(".td-hint")).toHaveTextContent("opens the filter menu"));
    await userEvent.keyboard("x");
    await waitFor(() => expect(canvasElement.querySelector(".td-hint")).toBeNull());
  },
};
export const KeyboardFocusOnItem: Story = {
  render: () => <FocusedItemWithHint />,
  async play({ canvasElement, userEvent }) {
    await userEvent.tab();
    await waitFor(() => expect(canvasElement.querySelector(".td-hint")).toHaveTextContent("all shortcuts"));
    await userEvent.keyboard("{ArrowDown}");
    await expect(canvasElement.querySelector(".td-hint")).toHaveTextContent("rename");
    await userEvent.tab();
    await waitFor(() => expect(canvasElement.querySelector(".td-hint")).toBeNull());
  },
};

export const PageKeys: Story = {
  render: () => <PageKeysWithHint />,
  async play({ canvas, canvasElement, userEvent }) {
    const doc = canvasElement.ownerDocument;
    await waitFor(() => expect(doc.querySelectorAll(".td-hint .td-hint-part")).toHaveLength(3));
    await expect(doc.querySelector(".td-hint")).toHaveTextContent("down / up");
    // A text field: the page's keys wait, and come back when it is left
    await userEvent.click(canvas.getByRole("textbox", { name: "Title" }));
    await waitFor(() => expect(doc.querySelector(".td-hint")).toBeNull());
    await userEvent.click(canvasElement);
    await waitFor(() => expect(doc.querySelector(".td-hint")).not.toBeNull());
    // A key used on the page: gone
    await userEvent.keyboard("b");
    await waitFor(() => expect(doc.querySelector(".td-hint")).toBeNull());
  },
};

/** A key used on the page before its keys come up (a slow load): they stay away for this visit. */
export const PageKeysAfterAKey: Story = {
  render: () => <PageKeysWithHint delay={300} />,
  async play({ canvasElement, userEvent }) {
    await userEvent.keyboard("b");
    await new Promise((r) => setTimeout(r, 600));
    await expect(canvasElement.ownerDocument.querySelector(".td-hint")).toBeNull();
  },
};

/** Bottom centre: on the window's centre here (the app gives --td-content-center-x, the content area's). */
export const Centred: Story = {
  args: { hint: hint("item-focus") },
  async play({ canvasElement }) {
    const pill = canvasElement.ownerDocument.querySelector<HTMLElement>(".td-hint")!;
    await waitFor(() => expect(getComputedStyle(pill).opacity).toBe("1"));
    const r = pill.getBoundingClientRect();
    await expect(Math.abs(r.left + r.width / 2 - window.innerWidth / 2)).toBeLessThanOrEqual(1);
    await expect(Math.round(window.innerHeight - r.bottom)).toBe(16);
  },
};

/** A narrow content area (a small desktop window with the sidebar open): the pill shows the keys that
 * fit inside it, from the first, each on one line, rather than squeezing them all in. */
export const NarrowContent: Story = {
  render: () => (
    <div id="content" style={{ position: "fixed", inset: 0, width: 360, margin: "0 auto" }}>
      <ShortcutHint hint={hint("new-item-window")} />
    </div>
  ),
  async play({ canvasElement }) {
    const doc = canvasElement.ownerDocument;
    await waitFor(() => expect(doc.querySelector(".td-hint")).not.toBeNull());
    const pill = doc.querySelector<HTMLElement>(".td-hint")!;
    const parts = pill.querySelectorAll(".td-hint-part");
    await expect(parts.length).toBeGreaterThan(0);
    await expect(parts.length).toBeLessThan(SHORTCUT_HINTS["new-item-window"]!.parts.length);
    await expect(parts[0]).toHaveTextContent(/List$/);
    await expect(pill.offsetHeight).toBe(28);
    const r = pill.getBoundingClientRect();
    const area = doc.getElementById("content")!.getBoundingClientRect();
    await expect(r.left).toBeGreaterThanOrEqual(area.left + 16);
    await expect(r.right).toBeLessThanOrEqual(area.right - 16);
  },
};

/** A Toast up at the same time: the pill sits 8px above it, never over its Undo. */
export const AboveTheToast: Story = {
  render: () => (
    <>
      <Toast message="Moved “Fix the login” to Done" icon="check" actionLabel="Undo" onAction={() => {}} />
      <ShortcutHint hint={hint("item-focus")} />
    </>
  ),
  async play({ canvasElement }) {
    const doc = canvasElement.ownerDocument;
    await waitFor(() => expect(getComputedStyle(doc.querySelector(".td-hint")!).opacity).toBe("1"));
    await waitFor(() => expect(getComputedStyle(doc.querySelector(".td-toast")!).opacity).toBe("1"));
    const pill = doc.querySelector(".td-hint")!.getBoundingClientRect();
    const toast = doc.querySelector(".td-toast")!.getBoundingClientRect();
    await expect(Math.round(toast.top - pill.bottom)).toBe(8);
    await expect(Math.abs(pill.left + pill.width / 2 - (toast.left + toast.width / 2))).toBeLessThanOrEqual(1);
  },
};

/** Each surface's keys while keyboard focus is there; a control inside a table row has its own, typing elsewhere none. */
export const KeyboardFocusOnSurfaces: Story = {
  render: () => <SurfacesWithHint />,
  async play({ canvasElement, userEvent }) {
    const doc = canvasElement.ownerDocument;
    const text = () => hintText(canvasElement);
    await userEvent.tab();
    await waitFor(() => expect(text()).toContain("move to a Project"));
    await expect(text()).toContain("read / unread");
    // A table row, not a control inside it; a Project groups row also reorders
    await userEvent.tab();
    await waitFor(() => expect(text()).toContain("navigate"));
    await expect(text()).not.toContain("reorder");
    await userEvent.tab();
    await waitFor(() => expect(text()).toBe(null));
    await userEvent.tab();
    await waitFor(() => expect(text()).toContain("reorder"));
    // The Item window: its keys on a button, its typing keys in a field, a Comment's own
    await userEvent.tab();
    await waitFor(() => expect(text()).toContain("next / previous"));
    await userEvent.tab();
    await waitFor(() => expect(text()).toContain("cancel"));
    await userEvent.keyboard("abc");
    await expect(text()).toContain("save and close");
    await userEvent.tab();
    await waitFor(() => expect(text()).not.toContain("cancel"));
    await expect(text()).toContain("save and close");
    // The search field, typing included
    await userEvent.tab();
    await waitFor(() => expect(text()).toMatch(/↵\s*open/));
    await userEvent.keyboard("pay");
    await expect(text()).toContain("navigate");
    // A navbar menu, its sub-view row, and a navbar panel
    await userEvent.tab();
    await waitFor(() => expect(text()).toBe(null));
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(doc.querySelector('[role="menu"]')).not.toBeNull());
    await userEvent.keyboard("{Home}");
    await waitFor(() => expect(text()).toContain("pick"));
    await userEvent.keyboard("{End}");
    await waitFor(() => expect(text()).toMatch(/→\s*open/));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(text()).toBe(null));
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(doc.querySelector('[role="dialog"][aria-label="Sort options"]')).not.toBeNull());
    await waitFor(() => expect(text()).toContain("space"));
  },
};

/** Paused (narrower than desktop, or touch-first): keyboard focus shows nothing. */
export const PausedBelowDesktop: Story = {
  render: () => <SurfacesWithHint paused />,
  async play({ canvas, canvasElement, userEvent }) {
    await userEvent.tab();
    await userEvent.tab();
    await expect(canvas.getByRole("row", { name: "Open Website" })).toHaveFocus();
    await expect(hintText(canvasElement)).toBe(null);
  },
};
