import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";

import { SuspendedPage } from "./SuspendedPage";

const meta = {
  title: "Auth/SuspendedPage",
  component: SuspendedPage,
  args: { actionLabel: "Log out", onAction: fn() },
  parameters: {
    layout: "fullscreen",
    docs: { description: { component: "A suspended account, on AuthShell: in place of the app once a signed-in tab hears so (Log out), and on the log-in page after a refused log-in (Back to log in). The address is a mailto link. `unsent` names changes this device still holds; they're sent if the person logs in here again." } },
  },
} satisfies Meta<typeof SuspendedPage>;
export default meta;
type Story = StoryObj<typeof meta>;

export const SignedIn: Story = {
  async play({ args, canvas, userEvent }) {
    await expect(canvas.getByRole("heading", { level: 1, name: "This account is suspended" })).toBeVisible();
    await expect(canvas.getByText(/ask whoever runs this server/)).toBeVisible();
    await expect(canvas.queryByText(/not sent yet/)).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "Log out" }));
    await expect(args.onAction).toHaveBeenCalledOnce();
  },
};
export const WithUnsentChanges: Story = {
  args: { unsent: 3 },
  async play({ canvas }) {
    await expect(canvas.getByText(/3 changes not sent yet stay on this device\./)).toBeVisible();
  },
};
export const AfterLogIn: Story = { args: { actionLabel: "Back to log in" } };
