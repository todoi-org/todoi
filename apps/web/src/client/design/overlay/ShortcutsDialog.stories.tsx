import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, waitFor, within } from "storybook/test";

import { Button } from "../core/Button";
import { ShortcutsDialog, type ShortcutsDialogProps } from "./ShortcutsDialog";

function HelpButton(args: ShortcutsDialogProps) {
  const [open, setOpen] = useState(args.open);
  return <>
    <Button onClick={() => setOpen(true)}>Keyboard shortcuts</Button>
    <ShortcutsDialog {...args} open={open} onClose={() => { setOpen(false); args.onClose(); }} />
  </>;
}

const meta = {
  title: "Overlay/ShortcutsDialog",
  component: ShortcutsDialog,
  render: (args) => <HelpButton key={String(args.open)} {...args} />,
  args: { open: true, onClose: fn() },
  parameters: { docs: { description: { component: "The ? cheat sheet in a core Dialog, rendered from the canonical SHORTCUTS registry so the docs never drift from behaviour. The caller owns `open`; pass `sections` only to show a subset (Settings › Keyboard renders the same registry)." } } },
} satisfies Meta<typeof ShortcutsDialog>;
export default meta;
type Story = StoryObj<typeof meta>;

export const AllShortcuts: Story = {
  async play({ args, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "Keyboard shortcuts" });
    await waitFor(() => expect(dialog).toBeVisible());
    await userEvent.keyboard("{Escape}");
    await expect(args.onClose).toHaveBeenCalled();
    await waitFor(() => expect(page.queryByRole("dialog")).not.toBeInTheDocument());
  },
};
export const CustomSections: Story = {
  args: {
    sections: [
      { title: "Item", rows: [[["E"], "Edit the title"], [["ctrl", "+", "↵"], "Save and close"]] },
      { title: "Navigation", rows: [[["ctrl", "+", "K"], "Jump to an Item"], [["?"], "Show this list"]] },
    ],
    note: "Shortcuts pause while you’re typing in a field.",
  },
  async play({ canvasElement }) {
    const dialog = await within(canvasElement.ownerDocument.body).findByRole("dialog", { name: "Keyboard shortcuts" });
    // Section titles are the level below the dialog's own heading.
    await expect(within(dialog).getByRole("heading", { level: 2, name: "Keyboard shortcuts" })).toBeVisible();
    await expect(within(dialog).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Item", "Navigation"]);
  },
};
export const Searching: Story = {
  async play({ args, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "Keyboard shortcuts" });
    const search = within(dialog).getByRole("textbox", { name: "Search shortcuts" });
    // Focus starts in the search, so typing works at once; the sections shrink to the rows that match
    await waitFor(() => expect(search).toHaveFocus());
    const headings = () => within(dialog).queryAllByRole("heading", { level: 3 });
    const all = headings().length;
    await userEvent.type(search, "jump");
    await expect(within(dialog).getByText(/Command palette/)).toBeVisible();
    await expect(headings().map((h) => h.textContent)).toEqual(["Go to"]);
    await userEvent.clear(search);
    await userEvent.type(search, "ctrl k");
    await expect(within(dialog).getByText(/Command palette/)).toBeVisible();
    await expect(headings().length).toBeLessThan(all);
    // Nothing matches: an empty state, no headings
    await userEvent.clear(search);
    await userEvent.type(search, "zzzz");
    await expect(within(dialog).getByText("No shortcuts match")).toBeVisible();
    await expect(headings()).toHaveLength(0);
    // Esc empties the search first and keeps the dialog; the next Esc closes it
    await userEvent.keyboard("{Escape}");
    await expect(search).toHaveValue("");
    await expect(args.onClose).not.toHaveBeenCalled();
    await expect(headings()).toHaveLength(all);
    await userEvent.keyboard("{Escape}");
    await expect(args.onClose).toHaveBeenCalled();
    await waitFor(() => expect(page.queryByRole("dialog")).not.toBeInTheDocument());
  },
};
export const Closed: Story = { args: { open: false } };
