import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, waitFor, within } from "storybook/test";

import { ICON_COLORS, type IconColor } from "../../../shared/enums";
import { ItemCard } from "../board/ItemCard";
import { ListColumn } from "../board/ListColumn";
import { iconLabel } from "../core/IconPicker";
import { ProjectBackgroundPicker, type ProjectBackgroundPickerProps } from "./ProjectBackgroundPicker";
import { projectBackgroundProps } from "./projectBackground";

// Story state models the caller, which owns the Project's background.
function ControlledPicker(args: ProjectBackgroundPickerProps) {
  const [value, setValue] = useState(args.value ?? null);
  return (
    <ProjectBackgroundPicker
      {...args}
      value={value}
      onChange={(v) => {
        setValue(v);
        args.onChange(v);
      }}
    />
  );
}

const meta = {
  title: "Project/ProjectBackgroundPicker",
  component: ProjectBackgroundPicker,
  render: (args) => <ControlledPicker {...args} />,
  args: { value: null, onChange: fn(), placement: "bottom-start" },
  parameters: { docs: { description: { component: "A Project's background, in Project settings › Appearance: a tile in the background as the current theme and mode draw it, opening None and the eleven icon colors (IconColorRow). A pick closes the popover; the caller owns the value through onChange. The views wear it through `projectBackgroundProps` (project/projectBackground.ts), which sets the theme's soft floor for that color as their canvas." } } },
} satisfies Meta<typeof ProjectBackgroundPicker>;
export default meta;
type Story = StoryObj<typeof meta>;

/** None, then a pick: the popover offers None and the eleven, closes on a pick, and the tile takes the floor */
export const None: Story = {
  async play({ args, canvas, canvasElement, userEvent }) {
    const trigger = canvas.getByRole("button", { name: "Change background color" });
    await userEvent.click(trigger);
    const dialog = within(await within(canvasElement.ownerDocument.body).findByRole("dialog", { name: "Change background color" }));
    const row = within(dialog.getByRole("group", { name: "Background color" }));
    await expect(row.getAllByRole("button")).toHaveLength(ICON_COLORS.length + 1);
    await expect(row.getByRole("button", { name: "None" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(row.getByRole("button", { name: "Teal" }));
    await expect(args.onChange).toHaveBeenLastCalledWith("teal");
    await waitFor(() => expect(canvasElement.ownerDocument.body.querySelector('[role="dialog"]')).toBeNull());
    await expect(trigger.style.background).toBe("var(--project-bg-teal)");
  },
};

/** A background picked: its swatch is pressed, and None takes it away */
export const Picked: Story = {
  args: { value: "violet" },
  async play({ args, canvas, canvasElement, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: "Change background color" }));
    const row = within(await within(canvasElement.ownerDocument.body).findByRole("group", { name: "Background color" }));
    await expect(row.getByRole("button", { name: "Violet" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(row.getByRole("button", { name: "None" }));
    await expect(args.onChange).toHaveBeenLastCalledWith(null);
  },
};

/** An Editor or Viewer sees the background but can't change it */
export const Disabled: Story = { args: { value: "amber", disabled: true } };

/** Each floor as the current theme and mode draw it, with a List and a card standing on it: switch Theme and Mode in the toolbar to review all four */
export const Floors: Story = {
  render: () => (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(4, max-content)", gap: 8 }}>
      {([null, ...ICON_COLORS] as Array<IconColor | null>).map((c) => (
        <div key={c ?? "none"} {...projectBackgroundProps(c)} style={{ background: "var(--chrome-canvas)", color: "var(--chrome-text)", padding: 12 }}>
          <div style={{ marginBottom: 8 }}>{c ? iconLabel(c) : "None"}</div>
          <ListColumn listId={`list-${c ?? "none"}`} name="Doing" count={1} statusRole="DOING">
            <ItemCard dragId={`card-${c ?? "none"}`} itemId="HE-115" title="Prepare the helicopter quote" labels={[{ color: "orange", text: "Sales" }]} />
          </ListColumn>
        </div>
      ))}
    </div>
  ),
  async play({ canvasElement }) {
    // Every floor is the theme's own token for its color
    for (const c of ICON_COLORS) {
      const floor = canvasElement.querySelector<HTMLElement>(`[data-project-bg="${c}"]`)!;
      await expect(getComputedStyle(floor).getPropertyValue("--chrome-canvas").trim()).toBe(getComputedStyle(canvasElement.ownerDocument.documentElement).getPropertyValue(`--project-bg-${c}`).trim());
    }
  },
};
