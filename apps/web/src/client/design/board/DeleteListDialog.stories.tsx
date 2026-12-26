import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor, within } from "storybook/test";

import { DeleteListDialog } from "./DeleteListDialog";

const LISTS = [{ id: "todo", name: "To-do", icon: "circle" as const }, { id: "done", name: "Done", icon: "circle-check" as const }];

const meta = {
  title: "Board/DeleteListDialog",
  component: DeleteListDialog,
  args: { name: "Ideas", items: 3, lists: LISTS, onConfirm: fn(), onClose: fn() },
  parameters: { docs: { description: { component: "List ⋯ › Delete List for a list that still has items: move them to another List of the Project, the first by default, or delete them with it (the List goes to the Trash with them; Restore there, or Undo in the toast, brings them back). An empty list needs no dialog. The host mounts it while it is open." } } },
} satisfies Meta<typeof DeleteListDialog>;
export default meta;
type Story = StoryObj<typeof meta>;

const dialogOf = async (canvasElement: HTMLElement) => {
  const dialog = await within(canvasElement.ownerDocument.body).findByRole("alertdialog", { name: "Delete the List “Ideas”?" });
  await waitFor(() => expect(dialog).toBeVisible());
  return within(dialog);
};

export const MoveTheItems: Story = {
  async play({ args, canvasElement, userEvent }) {
    const dialog = await dialogOf(canvasElement);
    await expect(dialog.getByText("It has 3 items.")).toBeVisible();
    await expect(dialog.getByRole("radio", { name: "Move them to another List" })).toBeChecked();
    await expect(dialog.getByRole("combobox", { name: "List to move the Items to" })).toHaveTextContent("To-do");
    // Danger: focus starts on the Cancel button (the ✕ shares its name)
    await expect(canvasElement.ownerDocument.activeElement).toHaveTextContent("Cancel");
    await userEvent.click(dialog.getByRole("button", { name: "Delete List" }));
    await expect(args.onConfirm).toHaveBeenCalledWith({ itemsTo: "todo" });
  },
};

export const DeleteThemToo: Story = {
  async play({ args, canvasElement, userEvent }) {
    const dialog = await dialogOf(canvasElement);
    await userEvent.click(dialog.getByRole("radio", { name: "Delete them too" }));
    await expect(dialog.queryByRole("combobox", { name: "List to move the Items to" })).not.toBeInTheDocument();
    await expect(dialog.getByText("The List goes to the Trash with them.")).toBeVisible();
    await userEvent.click(dialog.getByRole("button", { name: "Delete List" }));
    await expect(args.onConfirm).toHaveBeenCalledWith({ withItems: true });
  },
};

/** The project's only list: its items can only go to the Trash with it */
export const OnlyList: Story = {
  args: { items: 1, lists: [] },
  async play({ args, canvasElement, userEvent }) {
    const dialog = await dialogOf(canvasElement);
    await expect(dialog.getByRole("radio", { name: "Move it to another List" })).toBeDisabled();
    await expect(dialog.getByRole("radio", { name: "Delete it too" })).toBeChecked();
    await userEvent.click(dialog.getByRole("button", { name: "Delete List" }));
    await expect(args.onConfirm).toHaveBeenCalledWith({ withItems: true });
  },
};

/** Archived Items go where the live ones go, so the dialog counts them */
export const WithArchivedItems: Story = {
  args: { items: 1, archived: 1 },
  async play({ canvasElement, userEvent }) {
    const dialog = await dialogOf(canvasElement);
    await expect(dialog.getByText("It has 1 item (and 1 archived).")).toBeVisible();
    await userEvent.click(dialog.getByRole("radio", { name: "Delete them too" }));
    await expect(dialog.getByText("The List goes to the Trash with them, the archived one too.")).toBeVisible();
  },
};
