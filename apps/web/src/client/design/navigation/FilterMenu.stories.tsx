import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, waitFor } from "storybook/test";

import { getAppearance, useAppearanceStore } from "../core/appearance";
import { FilterMenu, type FilterMenuOption, type FilterMenuProps } from "./FilterMenu";

const SECTIONS: FilterMenuProps["sections"] = [["Labels", "label", true], ["Assignee", "assignee", true], ["Due date", "due"], ["Priority", "priority"]];
const AVAILABLE: FilterMenuOption[] = [
  { type: "label", value: "Sales", color: "var(--label-blue)" },
  { type: "label", value: "Urgent", color: "var(--label-red)" },
  { type: "assignee", value: "Todoi", icon: "user" },
  { type: "assignee", value: "Unassigned", icon: "user-x" },
  { type: "due", value: "Overdue", icon: "clock" },
  { type: "due", value: "Today", icon: "calendar-check" },
  { type: "due", value: "This week", icon: "calendar-range" },
  { type: "due", value: "No date", icon: "calendar-off" },
  { type: "priority", value: "High", icon: "flag", iconColor: "var(--label-orange)" },
];
const COUNTS = { "label:Sales": 12, "label:Urgent": 3, "assignee:Todoi": 8, "assignee:Unassigned": 5, "due:Overdue": 2, "due:Today": 1, "due:This week": 6, "due:No date": 9, "priority:High": 4 };
// A Project with many labels: eleven in the project's order, with their match counts.
const MANY: ReadonlyArray<[string, string, number]> = [["todoi-v2", "green", 65], ["production", "yellow", 0], ["backups", "orange", 0], ["github", "red", 3], ["nonprofit", "pink", 1], ["business", "blue", 2], ["setup", "teal", 1], ["research", "lime", 3], ["linear", "green", 1], ["search", "yellow", 1], ["ai", "orange", 3]];
const MANY_AVAILABLE: FilterMenuOption[] = [...MANY.map(([value, color]) => ({ type: "label", value, color: `var(--label-${color})` })), ...AVAILABLE.filter((f) => f.type !== "label")];
const MANY_COUNTS = { ...COUNTS, ...Object.fromEntries(MANY.map(([value, , n]) => [`label:${value}`, n])) };
const rowNames = (section: HTMLElement) => [...section.querySelectorAll(".td-filter-menu-row")].map((r) => r.getAttribute("aria-label"));

// Story state models the host; in the app this body sits in the SubNavbar's Filter Popover.
function ControlledFilterMenu(args: FilterMenuProps) {
  const [filters, setFilters] = useState(args.filters);
  const same = (a: { type: string; value: string }, b: { type: string; value: string }) => a.type === b.type && a.value === b.value;
  return (
    <div style={{ width: 296, background: "var(--surface-card)", borderRadius: "var(--radius-lg)", boxShadow: "var(--shadow-overlay)" }}>
      <FilterMenu
        {...args}
        filters={filters}
        onToggle={(f) => {
          setFilters((cur) => (cur.some((a) => same(a, f)) ? cur.filter((a) => !same(a, f)) : [...cur, { type: f.type, value: f.value }]));
          args.onToggle(f);
        }}
        onClear={args.onClear && (() => {
          setFilters([]);
          args.onClear?.();
        })}
      />
    </div>
  );
}

const meta = {
  title: "Navigation/FilterMenu",
  component: FilterMenu,
  render: (args) => <ControlledFilterMenu {...args} />,
  args: { sections: SECTIONS, available: AVAILABLE, filters: [], counts: COUNTS, onToggle: fn(), onClear: fn() },
  parameters: { docs: { description: { component: "The Filter action's panel, rendered as the body of the SubNavbar's toolbar-tier Popover. The host owns the active filters; each row is a checkbox that calls onToggle with its option. Labels and Assignee list the values with the most matches first and, past four rows, show the top three (plus any picked) and a Show n more row. The search field filters rows by value or section across every value, and Escape clears the query before it reaches the Popover." } } },
} satisfies Meta<typeof FilterMenu>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  async play({ args, canvas, userEvent }) {
    await expect(canvas.getByRole("textbox", { name: "Search filter options" })).toHaveFocus();
    const sales = canvas.getByRole("checkbox", { name: "Sales" });
    await userEvent.click(sales);
    await expect(args.onToggle).toHaveBeenCalledWith(expect.objectContaining({ type: "label", value: "Sales" }));
    await expect(sales).toHaveAttribute("aria-checked", "true");
    canvas.getByRole("checkbox", { name: "Overdue" }).focus();
    await userEvent.keyboard(" ");
    await expect(args.onToggle).toHaveBeenLastCalledWith(expect.objectContaining({ type: "due", value: "Overdue" }));
  },
};
export const WithActiveFilters: Story = {
  args: { filters: [{ type: "label", value: "Urgent" }, { type: "priority", value: "High" }] },
  async play({ args, canvas, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: "Clear all" }));
    await expect(args.onClear).toHaveBeenCalledOnce();
    await expect(canvas.queryByRole("button", { name: "Clear all" })).not.toBeInTheDocument();
  },
};
/** "Show closed Items" sits under the filters as a switch, and the whole row toggles it. */
export const ShowClosedItems: Story = {
  args: { showClosed: false, onShowClosedChange: fn() },
  async play({ args, canvas, userEvent }) {
    const sw = canvas.getByRole("switch", { name: "Show closed Items" });
    await expect(sw).toHaveAttribute("aria-checked", "false");
    await userEvent.click(sw);
    await expect(args.onShowClosedChange).toHaveBeenLastCalledWith(true);
    await userEvent.click(canvas.getByText("Show closed Items"));
    await expect(args.onShowClosedChange).toHaveBeenCalledTimes(2);
  },
};
/** Suggest shortcuts adds an F · X · esc footer (X only while filters are set); with it off there is none. */
export const ShortcutFooter: Story = {
  args: { filters: [{ type: "label", value: "Urgent" }] },
  async play({ canvasElement }) {
    const { set } = useAppearanceStore.getState();
    const before = getAppearance().suggestShortcuts;
    const footer = () => canvasElement.querySelector(".td-filter-menu-foot");
    try {
      set({ suggestShortcuts: true });
      await waitFor(() => expect(footer()).toHaveTextContent(/F opens this menu.*X clears filters.*esc close/));
      await expect(footer()).toHaveAttribute("aria-hidden", "true");
      set({ suggestShortcuts: false });
      await waitFor(() => expect(footer()).toBeNull());
    } finally {
      set({ suggestShortcuts: before });
    }
  },
};
export const Search: Story = {
  async play({ canvas, userEvent }) {
    const field = canvas.getByRole("textbox", { name: "Search filter options" });
    await userEvent.type(field, "assign");
    await expect(canvas.getByRole("checkbox", { name: "Unassigned" })).toBeVisible();
    await expect(canvas.queryByRole("checkbox", { name: "Sales" })).not.toBeInTheDocument();
    await userEvent.clear(field);
    await userEvent.type(field, "zeppelin");
    await expect(canvas.getByText("No filters match “zeppelin”")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect(field).toHaveValue("");
  },
};
/** Due date has four values: Overdue · Today · This week · No date. They OR together. */
export const DueValues: Story = {
  args: { filters: [{ type: "due", value: "Today" }] },
  async play({ args, canvas, userEvent }) {
    const due = canvas.getByRole("group", { name: "Due date" });
    const rows = [...due.querySelectorAll(".td-filter-menu-row")].map((r) => r.getAttribute("aria-label"));
    await expect(rows).toEqual(["Overdue", "Today", "This week", "No date"]);
    await expect(canvas.getByRole("checkbox", { name: "Today" })).toHaveAttribute("aria-checked", "true");
    await userEvent.click(canvas.getByRole("checkbox", { name: "This week" }));
    await expect(args.onToggle).toHaveBeenLastCalledWith(expect.objectContaining({ type: "due", value: "This week" }));
    await expect(canvas.getByRole("checkbox", { name: "This week" })).toHaveAttribute("aria-checked", "true");
  },
};
/**
 * Many labels: Labels lists the most-matched first and shows three, plus a picked one further down,
 * then "Show 7 more", so the other filter types stay in view. Search reaches every label. Enter on Show more reveals the
 * rest and focuses the first row it added; Show fewer folds them again, keeping the rows picked meanwhile.
 */
export const ManyLabels: Story = {
  args: { available: MANY_AVAILABLE, counts: MANY_COUNTS, filters: [{ type: "label", value: "linear" }] },
  async play({ args, canvas, userEvent }) {
    const labels = canvas.getByRole("group", { name: "Labels" });
    await expect(rowNames(labels)).toEqual(["todoi-v2", "github", "research", "linear"]);
    await expect(canvas.getByRole("button", { name: "Show 7 more" })).toHaveAttribute("aria-expanded", "false");
    await expect(canvas.queryByRole("checkbox", { name: "production" })).not.toBeInTheDocument();
    // Search reaches the hidden ones; clearing it brings the short section back
    const field = canvas.getByRole("textbox", { name: "Search filter options" });
    await userEvent.type(field, "prod");
    await expect(canvas.getByRole("checkbox", { name: "production" })).toBeVisible();
    await expect(canvas.queryByRole("button", { name: /^Show/ })).not.toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await expect(rowNames(labels)).toEqual(["todoi-v2", "github", "research", "linear"]);
    // Keyboard: Enter on Show 7 more (a new one: the search unmounted the first), focus lands on the first row it added; Space picks it
    canvas.getByRole("button", { name: "Show 7 more" }).focus();
    await userEvent.keyboard("{Enter}");
    await expect(rowNames(labels)).toEqual(["todoi-v2", "github", "research", "ai", "business", "nonprofit", "setup", "linear", "search", "production", "backups"]);
    await expect(canvas.getByRole("checkbox", { name: "ai" })).toHaveFocus();
    await expect(canvas.getByRole("button", { name: "Show fewer" })).toHaveAttribute("aria-expanded", "true");
    await userEvent.keyboard(" ");
    await expect(args.onToggle).toHaveBeenLastCalledWith(expect.objectContaining({ type: "label", value: "ai" }));
    await userEvent.click(canvas.getByRole("button", { name: "Show fewer" }));
    await expect(rowNames(labels)).toEqual(["todoi-v2", "github", "research", "ai", "linear"]);
    // Unpicking a row keeps it in place until the menu closes
    await userEvent.click(canvas.getByRole("checkbox", { name: "linear" }));
    await expect(canvas.getByRole("checkbox", { name: "linear" })).toHaveAttribute("aria-checked", "false");
    await expect(canvas.getByRole("button", { name: "Show 6 more" })).toBeVisible();
    // Sections with a fixed set of values keep their order and every row
    await expect(rowNames(canvas.getByRole("group", { name: "Due date" }))).toEqual(["Overdue", "Today", "This week", "No date"]);
  },
};
/** Four labels show all four: a "Show 1 more" row would take the place of the row it hides. */
export const FourLabels: Story = {
  args: { available: MANY_AVAILABLE.filter((f) => f.type !== "label" || ["todoi-v2", "production", "backups", "github"].includes(f.value)), counts: MANY_COUNTS },
  async play({ canvas }) {
    await expect(rowNames(canvas.getByRole("group", { name: "Labels" }))).toEqual(["todoi-v2", "github", "production", "backups"]);
    await expect(canvas.queryByRole("button", { name: /^Show/ })).not.toBeInTheDocument();
  },
};
