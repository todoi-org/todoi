import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";

import { LoginLinkPage } from "./LoginLinkPage";

const meta = {
  title: "Auth/LoginLinkPage",
  component: LoginLinkPage,
  args: { stage: "checking", onBackToLogin: fn() },
  parameters: {
    layout: "fullscreen",
    docs: { description: { component: "Where the link in “Your Todoi login link” lands, on AuthShell: “Logging you in…” while the page spends the link (the app then opens where the log-in was headed), or a link that was used already or is past its 15 minutes, with Back to log in to ask for a new one." } },
  },
} satisfies Meta<typeof LoginLinkPage>;
export default meta;
type Story = StoryObj<typeof meta>;

export const LoggingIn: Story = {
  async play({ canvas }) {
    await expect(canvas.getByRole("heading", { name: "Logging you in…" })).toBeVisible();
    await expect(canvas.queryByRole("button")).toBeNull();
  },
};
export const Expired: Story = {
  args: { stage: "expired" },
  async play({ args, canvas, userEvent }) {
    await expect(canvas.getByRole("heading", { name: "This login link has expired" })).toBeVisible();
    await expect(canvas.getByText(/stop working after 15 minutes/)).toBeVisible();
    const back = canvas.getByRole("button", { name: "Back to log in" });
    await userEvent.click(back);
    await expect(args.onBackToLogin).toHaveBeenCalledOnce();
  },
};
