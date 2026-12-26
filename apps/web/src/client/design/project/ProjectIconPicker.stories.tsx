import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, waitFor, within } from "storybook/test";

import type { IconColor } from "../../../shared/enums";
import type { IconName } from "../core/Icon";
import { PROJECT_ICONS, ProjectIconPicker, type ProjectIconPickerProps } from "./ProjectIconPicker";

// Story state models the caller, which owns the Project's icon and colour.
function ControlledPicker(args: ProjectIconPickerProps) {
  const [value, setValue] = useState<{ icon: IconName | null | undefined; color: IconColor | string | null | undefined }>({ icon: args.icon, color: args.color });
  return (
    <ProjectIconPicker
      {...args}
      icon={value.icon}
      color={value.color}
      onChange={(v) => {
        setValue(v);
        args.onChange(v);
      }}
    />
  );
}

const meta = {
  title: "Project/ProjectIconPicker",
  component: ProjectIconPicker,
  render: (args) => <ControlledPicker {...args} />,
  args: { icon: "rocket", color: "orange", onChange: fn() },
  parameters: { docs: { description: { component: "The project glyph and colour in one Popover: the icon-color row lists use (Automatic, then the theme's eleven icon colors in the current mode's own shade) above a radio grid of project glyphs. The caller owns the value through onChange; picking a colour keeps the popover open, picking a glyph closes it and returns focus to the tile. Use `caption` for the labelled trigger in forms." } } },
} satisfies Meta<typeof ProjectIconPicker>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Tile: Story = {
  async play({ args, canvas, canvasElement, userEvent }) {
    const trigger = canvas.getByRole("button", { name: "Change icon and color" });
    await userEvent.click(trigger);
    const page = within(canvasElement.ownerDocument.body);
    const dialog = within(await page.findByRole("dialog", { name: "Change icon and color" }));
    const colors = within(dialog.getByRole("group", { name: "Icon color" }));
    await expect(colors.getAllByRole("button")).toHaveLength(12);
    await expect(colors.getByRole("button", { name: "Orange" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(colors.getByRole("button", { name: "Teal" }));
    await expect(args.onChange).toHaveBeenCalledWith({ icon: "rocket", color: "teal" });
    await expect(colors.getByRole("button", { name: "Teal" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(dialog.getByRole("radio", { name: "lightbulb" }));
    await expect(args.onChange).toHaveBeenLastCalledWith({ icon: "lightbulb", color: "teal" });
    await waitFor(() => expect(page.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};
/** Every project glyph in themed rows of six; the newer ones pick like the first eighteen */
export const AllIcons: Story = {
  async play({ args, canvas, canvasElement, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: "Change icon and color" }));
    const dialog = within(await within(canvasElement.ownerDocument.body).findByRole("dialog", { name: "Change icon and color" }));
    const grid = within(dialog.getByRole("radiogroup", { name: "Icon" }));
    await expect(grid.getAllByRole("radio")).toHaveLength(PROJECT_ICONS.length);
    await expect(PROJECT_ICONS.length % 6).toBe(0);
    await userEvent.click(grid.getByRole("radio", { name: "paw-print" }));
    await expect(args.onChange).toHaveBeenLastCalledWith({ icon: "paw-print", color: "orange" });
  },
};
/** The New Project dialog's tile: a pencil on the corner says it can be changed (none while disabled) */
export const EditBadge: Story = {
  args: { size: 36, iconSize: 18, editBadge: true },
  async play({ canvasElement }) {
    await expect(canvasElement.querySelector(".td-project-icon-picker-badge")).toBeInTheDocument();
  },
};
export const Large: Story = { args: { size: 48, iconSize: 24 } };
/** No color is Automatic: the plain ink, and the Automatic swatch is pressed; picking it again clears a color */
export const NoValue: Story = {
  args: { icon: null, color: null },
  async play({ args, canvas, canvasElement, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: "Change icon and color" }));
    const dialog = within(await within(canvasElement.ownerDocument.body).findByRole("dialog", { name: "Change icon and color" }));
    await expect(dialog.getByRole("button", { name: "Automatic color" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(dialog.getByRole("button", { name: "Lime" }));
    await userEvent.click(dialog.getByRole("button", { name: "Automatic color" }));
    await expect(args.onChange).toHaveBeenLastCalledWith({ icon: "kanban", color: null });
  },
};
/** A Project stored before icon colors (a label color) shows as its icon color: yellow reads as amber */
export const OldLabelColor: Story = {
  args: { color: "yellow" },
  async play({ canvas, canvasElement, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: "Change icon and color" }));
    const dialog = within(await within(canvasElement.ownerDocument.body).findByRole("dialog", { name: "Change icon and color" }));
    await expect(dialog.getByRole("button", { name: "Amber" })).toHaveAttribute("aria-pressed", "true");
  },
};
export const Disabled: Story = {
  args: { disabled: true },
  async play({ canvas }) {
    await expect(canvas.getByRole("button", { name: "Change icon and color" })).toBeDisabled();
  },
};
