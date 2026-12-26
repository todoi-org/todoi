import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor, within } from "storybook/test";

import { useAppearanceStore } from "./appearance";
import { BulkBar, type BulkAction } from "./BulkBar";
import { ProjectPicker } from "./ProjectPicker";

// The shape useProjectActions.bulkActions builds for the Project screen.
const ACTIONS: BulkAction[] = [
  {
    id: "move",
    label: "Move to",
    icon: "arrow-right",
    options: [
      { value: "todo", label: "To-do", icon: "circle-todo" },
      { value: "doing", label: "Doing", icon: "circle-dot", iconColor: "var(--label-blue)" },
      { value: "done", label: "Done", icon: "circle-check", iconColor: "var(--success-icon)" },
      { value: null, label: "", divider: true },
      { value: "__move", label: "Move to another Project…", icon: "folder-input" },
    ],
  },
  { id: "label", label: "Label", icon: "tag", multi: true, options: [{ value: "l1", label: "Sales", swatch: "var(--label-blue)", checked: true }, { value: "l3", label: "Follow up", swatch: "var(--label-green)", checked: "mixed" }, { value: "l2", label: "Urgent", swatch: "var(--label-red)", checked: false }, { value: null, label: "", divider: true }, { value: "__new-label", label: "New label…", icon: "plus" }] },
  { id: "done", label: "Done", icon: "circle-check" },
  { id: "delete", label: "Delete", icon: "trash-2", danger: true },
];

const meta = {
  title: "Core/BulkBar",
  component: BulkBar,
  args: { count: 3, actions: ACTIONS, onAction: fn(), onClear: fn() },
  parameters: {
    layout: "fullscreen",
    docs: { description: { component: "The fixed bottom-centre toolbar shown while items are selected. The caller owns the selection and passes `actions`; plain actions fire onAction(id) directly, actions with options open a Menu and fire onAction(id, value). Each call should apply to the whole selection and raise one undo toast. Renders nothing when count is 0." } },
  },
} satisfies Meta<typeof BulkBar>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Selection: Story = {
  async play({ args, canvas, canvasElement, userEvent }) {
    const bar = canvas.getByRole("toolbar", { name: "Actions for 3 selected items" });
    await userEvent.click(within(bar).getByRole("button", { name: "Done" }));
    await expect(args.onAction).toHaveBeenLastCalledWith("done");

    const move = within(bar).getByRole("button", { name: "Move to" });
    await userEvent.click(move);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByRole("menuitem", { name: "Doing" }));
    await expect(args.onAction).toHaveBeenLastCalledWith("move", "doing");
    await waitFor(() => expect(page.queryByRole("menu")).not.toBeInTheDocument());
    await waitFor(() => expect(move).toHaveFocus());

    await userEvent.click(within(bar).getByRole("button", { name: "Clear selection" }));
    await expect(args.onClear).toHaveBeenCalledOnce();
  },
};
export const KeyboardRoving: Story = {
  async play({ args, canvas, userEvent }) {
    const bar = canvas.getByRole("toolbar", { name: "Actions for 3 selected items" });
    // One Tab stop; ←/→ rove between the buttons (WAI-ARIA toolbar), wrapping at the ends.
    await userEvent.tab();
    await expect(within(bar).getByRole("button", { name: "Move to" })).toHaveFocus();
    await expect(within(bar).getByRole("button", { name: "Label" })).toHaveAttribute("tabindex", "-1");
    await userEvent.keyboard("{ArrowRight}");
    await expect(within(bar).getByRole("button", { name: "Label" })).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}");
    const clear = within(bar).getByRole("button", { name: "Clear selection" });
    await expect(clear).toHaveFocus();
    // Clear is the last button: the × that repeated it, navy on navy, is gone
    await expect(within(bar).queryByRole("button", { name: "Close" })).not.toBeInTheDocument();
    await userEvent.keyboard("{ArrowRight}");
    await expect(within(bar).getByRole("button", { name: "Move to" })).toHaveFocus();
    await userEvent.keyboard("{ArrowLeft}{Enter}");
    await expect(args.onClear).toHaveBeenCalledOnce();
  },
};
export const LabelMenu: Story = {
  async play({ args, canvas, canvasElement, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: "Label" }));
    const page = within(canvasElement.ownerDocument.body);
    const menu = await page.findByRole("menu", { name: "Label" });
    // Labels combine, so the rows are checkboxes: on all of the selection, on some (a dash), or on none
    await expect(within(menu).getByRole("menuitemcheckbox", { name: "Sales" })).toHaveAttribute("aria-checked", "true");
    await expect(within(menu).getByRole("menuitemcheckbox", { name: "Follow up" })).toHaveAttribute("aria-checked", "mixed");
    await waitFor(() => expect(within(menu).getByRole("menuitem", { name: "New label…" })).toBeVisible());
    // Each label shows its colour (the tile had no size inside the row's label)
    await expect(menu.querySelector<HTMLElement>(".td-bulk-dot")!.getBoundingClientRect().width).toBeGreaterThan(0);
    await userEvent.click(within(menu).getByRole("menuitemcheckbox", { name: "Urgent" }));
    await expect(args.onAction).toHaveBeenCalledWith("label", "l2");
    await waitFor(() => expect(page.queryByRole("menu")).not.toBeInTheDocument());
  },
};
const pickProject = fn();
/** "Move to another Project…" carries a panel: the option list swaps for the ProjectPicker inside the same menu. */
export const AnotherProject: Story = {
  args: {
    actions: ACTIONS.map((a) =>
      a.id === "move" && a.options
        ? { ...a, options: a.options.map((o) => (o.value === "__move" ? { ...o, panel: (close: () => void, back: () => void) => <ProjectPicker projects={[{ id: "p2", name: "Hangar renovation", lists: [{ id: "h1", name: "Backlog" }] }]} count={3} onBack={back} onPick={(p, l) => { close(); pickProject(p.id, l.id); }} /> } : o)) }
        : a,
    ),
  },
  async play({ args, canvas, canvasElement, userEvent }) {
    const move = canvas.getByRole("button", { name: "Move to" });
    await userEvent.click(move);
    const page = within(canvasElement.ownerDocument.body);
    const menu = await page.findByRole("menu", { name: "Move to" });
    await userEvent.click(within(menu).getByRole("menuitem", { name: "Move to another Project…" }));
    await waitFor(() => expect(within(menu).getByRole("combobox", { name: "Search Projects…" })).toHaveFocus());
    // ← / → move the caret in the field, not the toolbar's focus
    await userEvent.keyboard("ha{ArrowLeft}{ArrowRight}");
    await expect(within(menu).getByRole("combobox", { name: "Search Projects…" })).toHaveFocus();
    await userEvent.click(within(menu).getByRole("button", { name: "Back" }));
    await expect(await within(menu).findByRole("menuitem", { name: "Doing" })).toBeVisible();
    await userEvent.click(within(menu).getByRole("menuitem", { name: "Move to another Project…" }));
    await userEvent.click(await within(menu).findByRole("option", { name: /Hangar renovation/ }));
    await userEvent.click(within(menu).getByRole("option", { name: "Backlog" }));
    await expect(pickProject).toHaveBeenCalledWith("p2", "h1");
    await expect(args.onAction).not.toHaveBeenCalled();
    await waitFor(() => expect(page.queryByRole("menu")).not.toBeInTheDocument());
  },
};
export const OneItem: Story = { args: { count: 1 } };
/** Clear carries no key chip, also while Appearance › Suggest shortcuts is on. */
export const ClearHasNoKeyChip: Story = {
  async play({ canvas, canvasElement }) {
    // The preview resets the appearance store around every story, so nothing is restored here.
    useAppearanceStore.getState().set({ suggestShortcuts: true });
    await expect(canvas.getByRole("button", { name: "Clear selection" })).toHaveTextContent(/^Clear$/);
    await expect(canvasElement.querySelector("kbd")).toBeNull();
  },
};
export const WithoutClear: Story = { args: { onClear: undefined } };
export const NoSelection: Story = {
  args: { count: 0 },
  async play({ canvas }) {
    await expect(canvas.queryByRole("toolbar")).not.toBeInTheDocument();
  },
};
