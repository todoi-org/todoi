import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";

import { POINTER_ARROW, STAGE_CLASS, TourBar } from "./TourBar";

const meta = {
  title: "Overlay/TourBar",
  component: TourBar,
  args: { state: "playing", caption: "Check it off", chapter: 2, chapters: 6, onStart: fn(), onTogglePause: fn(), onExit: fn() },
  parameters: {
    layout: "fullscreen",
    docs: {
      description: {
        component:
          "The welcome tour's bar, fixed at the bottom centre like the BulkBar. It offers the tour in a new workspace (`invite`), says what the pointer is doing while the tour plays (`preparing`, `playing`: one line per part of the story, Pause and Exit), and closes it (`closing`: the last words while the pointer hands the app back; `done`: the same words with Replay and Close). `note` is one line with nothing to press. The app wires it to the tour's store (app/tour/TourHost); the bar holds no state of its own. The pointer that plays the tour is drawn by app/tour/pointer.ts with the classes in `STAGE_CLASS`.",
      },
    },
  },
} satisfies Meta<typeof TourBar>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Playing: Story = {
  async play({ args, canvas, userEvent }) {
    const bar = canvas.getByRole("region", { name: "Welcome tour" });
    await expect(bar).toHaveTextContent("Check it off");
    // The bar fades in.
    await waitFor(() => expect(canvas.getByText("2/6")).toBeVisible());
    await expect(bar).toHaveTextContent("Tour2/6, part 2 of 6");
    await userEvent.click(canvas.getByRole("button", { name: /Pause/ }));
    await expect(args.onTogglePause).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: /Exit/ }));
    await expect(args.onExit).toHaveBeenCalledOnce();
  },
};

/** Paused: the line says so, and the button turns into Play. */
export const Paused: Story = {
  args: { paused: true },
  async play({ canvas }) {
    await expect(canvas.getByRole("region", { name: "Welcome tour" })).toHaveTextContent("Paused");
    await waitFor(() => expect(canvas.getByRole("button", { name: /Play/ })).toBeVisible());
  },
};

/** While the temporary project is made: no part of the story yet, and only Exit. */
export const Preparing: Story = {
  args: { state: "preparing", caption: "Setting up…", chapter: 0 },
  async play({ canvas }) {
    await expect(canvas.queryByRole("button", { name: /Pause/ })).toBeNull();
    await waitFor(() => expect(canvas.getByRole("button", { name: /Exit/ })).toBeVisible());
  },
};

/** The offer in a workspace nothing has been added to yet. */
export const Invite: Story = {
  args: { state: "invite", caption: "New to Todoi?" },
  async play({ args, canvas, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: "Start tour" }));
    await expect(args.onStart).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "No thanks" }));
    await expect(args.onExit).toHaveBeenCalledOnce();
  },
};

/** After "No thanks": where the tour is, said once. */
export const Note: Story = {
  args: { state: "note", caption: "Find the tour under Settings › Help" },
  async play({ canvas }) {
    await expect(canvas.queryByRole("button")).toBeNull();
  },
};

/** The person pressed something while the pointer has the app: the bar says why nothing happened, for a moment. */
export const Aside: Story = {
  args: { aside: "Tour is playing" },
  async play({ canvas }) {
    await expect(canvas.getByRole("region", { name: "Welcome tour" })).toHaveTextContent("Tour is playing");
  },
};

/** The last words, while the pointer hands the app back: Replay and Close hold their place but cannot be used yet. */
export const Closing: Story = {
  args: { state: "closing", caption: "Tour complete" },
  async play({ canvasElement }) {
    await expect(canvasElement.querySelector(".td-tour-actions")).toHaveAttribute("inert");
    await expect(canvasElement.querySelector(".td-tour-check")).not.toBeNull();
  },
};

export const Done: Story = {
  args: { state: "done", caption: "Tour complete" },
  async play({ args, canvas, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: "Replay" }));
    await expect(args.onStart).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Close" }));
    await expect(args.onExit).toHaveBeenCalledOnce();
  },
};

/** The pointer the tour draws over the app: an arrow with a soft disc at its tip, and a fingertip on a touch screen. */
export const Pointer: Story = {
  render: (args) => (
    <>
      <div className={STAGE_CLASS.stage} aria-hidden="true">
        <div className={STAGE_CLASS.cursor} data-shown="true" style={{ transform: "translate(8rem,6rem)" }} dangerouslySetInnerHTML={{ __html: POINTER_ARROW }} />
        <div className={STAGE_CLASS.cursor} data-shown="true" data-pressed="true" style={{ transform: "translate(14rem,6rem)" }} dangerouslySetInnerHTML={{ __html: POINTER_ARROW }} />
        <div className={STAGE_CLASS.cursor} data-shown="true" data-touch="true" style={{ transform: "translate(20rem,6rem)" }} />
      </div>
      <TourBar {...args} />
    </>
  ),
  async play({ canvasElement }) {
    await expect(canvasElement.querySelectorAll(`.${STAGE_CLASS.cursor}`)).toHaveLength(3);
  },
};
