import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, waitFor, within } from "storybook/test";

import { Button } from "./Button";
import { ConfirmDialog, Dialog, type DialogProps } from "./Dialog";
import { Select } from "./Select";
import { TextField } from "./TextField";

function ProjectDialog(args: DialogProps) {
  const [open, setOpen] = useState(args.open);
  const [group, setGroup] = useState<string | null>("marketing");
  return <>
    <Button onClick={() => setOpen(true)}>New Project</Button>
    <Dialog {...args} open={open} onClose={(reason) => { setOpen(false); args.onClose(reason); }}>
      <TextField aria-label="Project name" placeholder="Project name" />
      <Select aria-label="Project group" value={group} onChange={setGroup} options={[{ value: "marketing", label: "Marketing" }, { value: "sales", label: "Sales" }]} />
    </Dialog>
  </>;
}

const meta = {
  title: "Core/Dialog",
  component: Dialog,
  render: (args) => <ProjectDialog key={String(args.open)} {...args} />,
  args: { open: false, title: "Create a Project", onClose: fn() },
  parameters: { docs: { description: { component: "Base UI manages focus, Escape, and the modal portal. The caller owns open state. Nested pickers portal into the dialog so their focus and Escape handling stay inside the modal." } } },
} satisfies Meta<typeof Dialog>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Closed: Story = {};
export const Open: Story = { args: { open: true } };
export const NestedPicker: Story = {
  async play({ args, canvas, canvasElement, userEvent }) {
    const trigger = canvas.getByRole("button", { name: "New Project" });
    await userEvent.click(trigger);
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "Create a Project" });
    await waitFor(() => expect(dialog).toBeVisible());
    await userEvent.click(within(dialog).getByRole("combobox", { name: "Project group" }));
    await waitFor(() => expect(within(dialog).getByRole("option", { name: "Sales" })).toBeVisible());
    await userEvent.keyboard("{Escape}");
    await expect(dialog).toBeVisible();
    await waitFor(() => expect(page.queryByRole("option", { name: "Sales" })).not.toBeInTheDocument());
    await userEvent.keyboard("{Escape}");
    await expect(args.onClose).toHaveBeenCalledWith("escape");
    await waitFor(() => expect(trigger).toHaveFocus());
    await waitFor(() => expect(page.queryByRole("dialog")).not.toBeInTheDocument());
  },
};

export const ConfirmFocus: Story = {
  render: function Render() {
    const [open, setOpen] = useState(false);
    return <>
      <Button onClick={() => setOpen(true)}>Delete Project</Button>
      <ConfirmDialog open={open} danger title="Delete “Dealers & stock”?" body="Its Items move to the Trash for 90 days." confirmLabel="Delete Project" onConfirm={() => setOpen(false)} onClose={() => setOpen(false)} />
    </>;
  },
  // A destructive confirmation starts on Cancel, and Escape returns focus to what opened it.
  async play({ canvas, canvasElement, userEvent }) {
    const trigger = canvas.getByRole("button", { name: "Delete Project" });
    await userEvent.click(trigger);
    const dialog = await within(canvasElement.ownerDocument.body).findByRole("alertdialog", { name: "Delete “Dealers & stock”?" });
    await waitFor(() => expect(within(dialog).getAllByRole("button", { name: "Cancel" }).at(-1)).toHaveFocus());
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};

/** One Tab keydown, as the browser sends it: the trap must move focus in the same event, before Base UI's guards would (a frame later). */
const pressTab = (el: Element, shiftKey = false) => el.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey, bubbles: true, cancelable: true }));

/** Tab from the last control wraps to the first in the same keystroke, Shift+Tab from the first to the last: fast Tabs never reach the page behind. */
export const TabWraps: Story = {
  async play({ canvas, canvasElement, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: "New Project" }));
    const dialog = await within(canvasElement.ownerDocument.body).findByRole("dialog", { name: "Create a Project" });
    const close = within(dialog).getByRole("button", { name: "Close" });
    const group = within(dialog).getByRole("combobox", { name: "Project group" });
    group.focus();
    expect(pressTab(group)).toBe(false);
    await expect(close).toHaveFocus();
    expect(pressTab(close, true)).toBe(false);
    await expect(group).toHaveFocus();
    // Between the ends Tab is the browser's own
    const name = within(dialog).getByRole("textbox", { name: "Project name" });
    name.focus();
    expect(pressTab(name)).toBe(true);
    await expect(name).toHaveFocus();
  },
};

/** A ConfirmDialog over a Dialog keeps Tab to its own buttons; Escape closes it alone and focus returns to its opener inside the Dialog. */
export const ConfirmOverDialog: Story = {
  render: function Render() {
    const [open, setOpen] = useState(false);
    const [confirming, setConfirming] = useState(false);
    return <>
      <Button onClick={() => setOpen(true)}>Project settings</Button>
      <Dialog open={open} title="Project settings" onClose={() => setOpen(false)}>
        <TextField aria-label="Project name" defaultValue="Dealers & stock" />
        <Button variant="danger" onClick={() => setConfirming(true)}>Delete Project…</Button>
        <ConfirmDialog open={confirming} danger title="Delete “Dealers & stock”?" confirmLabel="Delete Project" onConfirm={() => setConfirming(false)} onClose={() => setConfirming(false)} />
      </Dialog>
    </>;
  },
  async play({ canvas, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: "Project settings" }));
    const dialog = await page.findByRole("dialog", { name: "Project settings" });
    const opener = within(dialog).getByRole("button", { name: "Delete Project…" });
    await userEvent.click(opener);
    const confirm = await page.findByRole("alertdialog", { name: "Delete “Dealers & stock”?" });
    const del = within(confirm).getByRole("button", { name: "Delete Project" });
    await waitFor(() => expect(within(confirm).getAllByRole("button", { name: "Cancel" }).at(-1)).toHaveFocus());
    del.focus();
    pressTab(del);
    // The confirm's first stop is its × (named Cancel), not a control of the Dialog under it
    await expect(within(confirm).getAllByRole("button", { name: "Cancel" })[0]).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(page.queryByRole("alertdialog")).not.toBeInTheDocument());
    await expect(dialog).toBeVisible();
    await waitFor(() => expect(opener).toHaveFocus());
  },
};
