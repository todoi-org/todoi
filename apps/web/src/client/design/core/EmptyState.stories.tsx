import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";

import { useAppearanceStore } from "./appearance";
import { EmptyState } from "./EmptyState";

const meta = {
  title: "Core/EmptyState",
  component: EmptyState,
  args: {
    icon: "list",
    title: "No Lists yet",
    action: { label: "Add a List", icon: "plus", shortcut: "shift N", onClick: fn() },
    secondary: { label: "Add To-do, Doing, Done", onClick: fn() },
  },
  parameters: { docs: { description: { component: "The one block for every “nothing to show” situation: glyph, one title, at most one hint and up to two actions. Use surface=\"chrome\" on the app canvas and surface=\"card\" (often compact) inside a list or section; tone=\"danger\" with role=\"alert\" for failed loads. The caller supplies the action handlers." } } },
} satisfies Meta<typeof EmptyState>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Canvas: Story = {
  async play({ args, canvas, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: /Add a List/ }));
    await expect(args.action?.onClick).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "Add To-do, Doing, Done" }));
    await expect(args.secondary?.onClick).toHaveBeenCalledOnce();
  },
};
/** An action's key chip is a shortcut suggestion: it follows Appearance › Suggest shortcuts; the action itself stays. */
export const KeyFollowsSuggestShortcuts: Story = {
  async play({ canvas, canvasElement }) {
    // The preview resets the appearance store around every story, so nothing is restored here.
    const { set } = useAppearanceStore.getState();
    const key = () => canvasElement.querySelector(".td-empty-kbd");
    set({ suggestShortcuts: true });
    await waitFor(() => expect(key()).toHaveTextContent("shift N"));
    set({ suggestShortcuts: false });
    await waitFor(() => expect(key()).toBeNull());
    await expect(canvas.getByRole("button", { name: "Add a List" })).toBeInTheDocument();
  },
};
export const InCard: Story = {
  decorators: [(Story) => <div style={{ maxWidth: 340, background: "var(--surface-card)" }}><Story /></div>],
  args: { surface: "card", compact: true, icon: "inbox", title: "Your Inbox is empty", hint: "Items you capture here can be dragged onto a Project later.", action: undefined, secondary: undefined },
};
export const LoadFailed: Story = {
  args: { tone: "danger", role: "alert", icon: "cloud-off", title: "We could not load this Project", hint: "Please check the connection and try again.", action: { label: "Retry", icon: "refresh-cw", onClick: fn() }, secondary: { label: "Details", onClick: fn() }, footer: <>If the issue persists, please <a href="https://github.com/todoi-org/todoi/issues">report it</a>.</> },
  async play({ args, canvas, userEvent }) {
    await expect(canvas.getByRole("alert")).toHaveTextContent("We could not load this Project");
    await expect(canvas.getByRole("link", { name: "report it" })).toHaveAttribute("href", "https://github.com/todoi-org/todoi/issues");
    await userEvent.click(canvas.getByRole("button", { name: "Retry" }));
    await expect(args.action?.onClick).toHaveBeenCalledOnce();
  },
};
/** A link to a Project that isn't there (ProjectScreen): an answer, not a failure, so no danger tone and no Retry; one way on, to what home opens. */
export const ProjectNotFound: Story = {
  args: { icon: "search-x", title: "This Project doesn't exist", hint: "It was deleted forever, or the link is incomplete.", action: { label: "Go to Helicopter sales", icon: "arrow-right", onClick: fn() }, secondary: undefined },
  async play({ args, canvas, userEvent }) {
    await expect(canvas.getByText("This Project doesn't exist")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "Go to Helicopter sales" }));
    await expect(args.action?.onClick).toHaveBeenCalledOnce();
  },
};
export const DisabledAction: Story = {
  args: { action: { label: "Add a List", icon: "plus", disabled: true, onClick: fn() }, secondary: undefined },
  async play({ canvas }) {
    await expect(canvas.getByRole("button", { name: "Add a List" })).toBeDisabled();
  },
};
export const TitleOnly: Story = { args: { icon: undefined, hint: undefined, action: undefined, secondary: undefined, title: "Nothing due this week" } };
