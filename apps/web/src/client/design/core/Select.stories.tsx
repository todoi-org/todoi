import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, waitFor, within } from "storybook/test";

import { Select, type SelectProps, type SelectValue } from "./Select";

// Story state models the caller; the component keeps its actual Base UI behavior.
function ControlledSelect(args: SelectProps) {
  const [value, setValue] = useState<SelectValue>(args.value ?? null);
  return <Select {...args} value={value} onChange={(next, option) => { setValue(next); args.onChange?.(next, option); }} />;
}

const meta = {
  title: "Core/Select",
  component: Select,
  render: (args) => <ControlledSelect key={String(args.value)} {...args} />,
  args: {
    "aria-label": "Status",
    value: "todo",
    onChange: fn(),
    options: [{ value: "todo", label: "To do" }, { value: "doing", label: "Doing" }, { value: "done", label: "Done" }],
  },
  parameters: { docs: { description: { component: "A controlled value picker backed by Base UI Combobox. The caller updates value from onChange. Options filter automatically above eight entries; popups portal into a containing dialog when present." } } },
} satisfies Meta<typeof Select>;
export default meta;
type Story = StoryObj<typeof meta>;

export const ChooseStatus: Story = {
  async play({ args, canvas, canvasElement, userEvent }) {
    const trigger = canvas.getByRole("combobox", { name: "Status" });
    await userEvent.click(trigger);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByRole("option", { name: "Doing" }));
    await expect(args.onChange).toHaveBeenCalledWith("doing", expect.objectContaining({ value: "doing" }));
    await expect(trigger).toHaveTextContent("Doing");
    await waitFor(() => expect(page.queryByRole("option", { name: "Doing" })).not.toBeInTheDocument());
  },
};
export const Searchable: Story = {
  args: { "aria-label": "Time zone", value: null, options: Array.from({ length: 12 }, (_, i) => ({ value: `zone-${i}`, label: `Europe/City ${i + 1}` })) },
  async play({ canvas, canvasElement, userEvent }) {
    await userEvent.click(canvas.getByRole("combobox", { name: "Time zone" }));
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.type(await page.findByRole("combobox", { name: "Search…" }), "City 12");
    await expect(await page.findByRole("option", { name: "Europe/City 12" })).toBeVisible();
    await expect(page.queryByRole("option", { name: "Europe/City 2" })).not.toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(page.queryByRole("option", { name: "Europe/City 12" })).not.toBeInTheDocument());
  },
};
/** An option marked `empty` ("No priority") is a real choice, but the trigger reads as unset: muted like a placeholder. */
export const EmptyChoiceReadsAsUnset: Story = {
  args: { "aria-label": "Priority", value: "__none", options: [{ value: "HIGH", label: "High", icon: "flag" }, { value: "__none", label: "No priority", icon: "flag-off", empty: true }] },
  async play({ canvas }) {
    const value = canvas.getByRole("combobox", { name: "Priority" }).querySelector(".td-select-value");
    await expect(value).toHaveTextContent("No priority");
    await expect(value).toHaveAttribute("data-placeholder", "true");
  },
};
/** On a phone the list is a bottom sheet across the screen, whatever width the caller asks for the dropdown */
export const PhoneSheet: Story = {
  globals: { viewport: { value: "phone", isRotated: false } },
  args: { width: 184 },
  async play({ canvas, canvasElement, userEvent }) {
    await userEvent.click(canvas.getByRole("combobox", { name: "Status" }));
    const option = await within(canvasElement.ownerDocument.body).findByRole("option", { name: "Doing" });
    const sheet = option.closest<HTMLElement>(".td-popover")!;
    const win = canvasElement.ownerDocument.defaultView!;
    await waitFor(() => expect(Math.round(sheet.getBoundingClientRect().bottom)).toBe(win.innerHeight));
    await expect(sheet).toHaveAttribute("data-sheet", "true");
    const box = sheet.getBoundingClientRect();
    await expect([box.left, box.width]).toEqual([0, win.innerWidth]);
  },
};
export const Empty: Story = { args: { value: null, options: [], placeholder: "No Lists yet" } };
export const Disabled: Story = { args: { disabled: true } };
/** Its options still on their way: full ink, unlike Disabled, and it doesn't open until they're there. */
export const Busy: Story = {
  args: { busy: true, value: null, placeholder: "Loading…" },
  async play({ canvas, canvasElement, userEvent }) {
    const trigger = canvas.getByRole("combobox", { name: "Status" });
    await expect(trigger).toHaveAttribute("aria-busy", "true");
    await expect(canvasElement.ownerDocument.defaultView!.getComputedStyle(trigger).opacity).toBe("1");
    await userEvent.click(trigger);
    await new Promise((r) => setTimeout(r, 150));
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(within(canvasElement.ownerDocument.body).queryByRole("option", { name: "Doing" })).toBeNull();
  },
};
export const OpenList: Story = {
  // Ends with the popup open so the accessibility scan covers the portalled listbox.
  async play({ canvas, canvasElement, userEvent }) {
    await userEvent.click(canvas.getByRole("combobox", { name: "Status" }));
    const page = within(canvasElement.ownerDocument.body);
    const list = await page.findByRole("listbox", { name: "Status" });
    await waitFor(() => expect(list).toBeVisible());
  },
};
/** `create` ("New List" in the Item's List picker): the last row turns into a name field in place. ↵ makes the trimmed
 * name; one an option already has picks that option; Escape goes back to the row, a second one closes; nothing is made
 * by closing. A button after the listbox, so it is never read as a value. */
export const CreateOption: Story = {
  args: { "aria-label": "Move to List", create: { label: "New List", placeholder: "List name", maxLength: 120, onCreate: fn() } },
  async play({ args, canvas, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole("combobox", { name: "Move to List" });
    await userEvent.click(trigger);
    const listbox = await page.findByRole("listbox", { name: "Move to List" });
    await expect(within(listbox).queryByText("New List")).toBeNull();
    await userEvent.click(await page.findByRole("button", { name: "New List" }));
    const field = page.getByRole("textbox", { name: "New List" });
    await waitFor(() => expect(field).toHaveFocus());
    await expect(field).toHaveAttribute("maxlength", "120");
    // Blank: nothing happens, the field stays
    await userEvent.keyboard("   {Enter}");
    await expect(field).toBeInTheDocument();
    await expect(args.create!.onCreate).not.toHaveBeenCalled();
    // Escape: back to the row, picker still open; a second Escape closes it
    await userEvent.keyboard("{Escape}");
    const row = page.getByRole("button", { name: "New List" });
    await waitFor(() => expect(row).toHaveFocus());
    await expect(page.getByRole("listbox", { name: "Move to List" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(page.queryByRole("listbox", { name: "Move to List" })).not.toBeInTheDocument());
    await expect(args.create!.onCreate).not.toHaveBeenCalled();
    // A name an option has picks it
    await userEvent.click(trigger);
    await userEvent.click(await page.findByRole("button", { name: "New List" }));
    await userEvent.keyboard("  DOING {Enter}");
    await expect(args.onChange).toHaveBeenCalledWith("doing", expect.objectContaining({ value: "doing" }));
    await expect(args.create!.onCreate).not.toHaveBeenCalled();
    await waitFor(() => expect(page.queryByRole("listbox", { name: "Move to List" })).not.toBeInTheDocument());
    // A new name is made, trimmed, and the picker closes
    await userEvent.click(trigger);
    await userEvent.click(await page.findByRole("button", { name: "New List" }));
    await userEvent.keyboard("  Ideas {Enter}");
    await expect(args.create!.onCreate).toHaveBeenCalledTimes(1);
    await expect(args.create!.onCreate).toHaveBeenCalledWith("Ideas");
    await waitFor(() => expect(page.queryByRole("listbox", { name: "Move to List" })).not.toBeInTheDocument());
  },
};
/** With the filter field (more than 8 options), the row starts from what was typed there */
export const CreateFromFilter: Story = {
  args: { "aria-label": "Move to List", value: "list-0", options: Array.from({ length: 10 }, (_, i) => ({ value: `list-${i}`, label: `List ${i + 1}` })), create: { label: "New List", placeholder: "List name", maxLength: 120, onCreate: fn() } },
  async play({ args, canvas, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("combobox", { name: "Move to List" }));
    await userEvent.type(await page.findByRole("combobox", { name: "Search…" }), "Research");
    await expect(await page.findByText("No matches")).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "New List" }));
    await expect(page.getByRole("textbox", { name: "New List" })).toHaveValue("Research");
    await userEvent.keyboard("{Enter}");
    await expect(args.create!.onCreate).toHaveBeenCalledTimes(1);
    await expect(args.create!.onCreate).toHaveBeenCalledWith("Research");
  },
};
