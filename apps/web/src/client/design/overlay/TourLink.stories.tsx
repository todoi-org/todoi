import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";

import { BoardView } from "../board/BoardView";
import { ListColumn } from "../board/ListColumn";
import { ListSection } from "../list/ListSection";
import { ListView } from "../list/ListView";
import { TourLink } from "./TourLink";

const meta = {
  title: "Overlay/TourLink",
  component: TourLink,
  args: { onStart: fn() },
  parameters: { docs: { description: { component: "The quiet way into the welcome tour in a first, empty Project, passed as `after` to ListView or BoardView, beside \"Add List\". A link, never a banner or a pop-up. The app shows it to the Project's owner while none of their Projects has Items, no tour has been started on the device and the tour bar's own offer is not up, and drops it with the first Item." } } },
} satisfies Meta<typeof TourLink>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Basic: Story = {
  async play({ args, canvas, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: "Take the 30-second tour" }));
    await expect(args.onStart).toHaveBeenCalledOnce();
  },
};

/** An empty first Project in the List view: one empty List, then "Add List" and the link. */
export const InAnEmptyList: Story = {
  parameters: { layout: "fullscreen" },
  render: (args) => (
    <div style={{ height: 360 }}>
      <ListView onAddList={fn()} after={<TourLink {...args} />}>
        <ListSection listId="todo" name="To do" count={0} />
      </ListView>
    </div>
  ),
  async play({ canvas }) {
    await expect(canvas.getByRole("button", { name: "Add List" })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Take the 30-second tour" })).toBeVisible();
  },
};

/** The same on the Board: under "Add List". */
export const OnAnEmptyBoard: Story = {
  parameters: { layout: "fullscreen" },
  render: (args) => (
    <div style={{ height: 360 }}>
      <BoardView onAddList={fn()} after={<TourLink {...args} />}>
        <ListColumn listId="todo" name="To do" count={0} />
      </BoardView>
    </div>
  ),
  async play({ canvas }) {
    await expect(canvas.getByRole("button", { name: "Take the 30-second tour" })).toBeVisible();
  },
};
