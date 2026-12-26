import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor, within } from "storybook/test";

import { NewItemDialog } from "./NewItemDialog";

const projects = [
  { id: "p1", name: "Helicopters Europe website", icon: "kanban" as const, group: "Marketing", lists: [{ id: "l1", name: "To do" }, { id: "l2", name: "Doing" }] },
  { id: "p2", name: "Spring launch", icon: "rocket" as const, group: "Marketing", lists: [{ id: "l3", name: "Ideas" }] },
];

const meta = {
  title: "Overlay/NewItemDialog",
  component: NewItemDialog,
  args: {
    open: true,
    onClose: fn(),
    onSubmit: fn(),
    onPickDestination: fn(),
    destination: { project: "Helicopters Europe website", list: "Doing" },
    lists: [{ id: "l1", name: "To do" }, { id: "l2", name: "Doing" }],
    listId: "l2",
    onPickList: fn(),
    labels: [{ id: "lb1", name: "design", color: "purple" }],
    members: [{ id: "u1", name: "Robin Ito", nickname: "robin" }],
    quickAdd: { labels: [{ text: "design", color: "purple" }], members: [{ name: "Robin Ito", nickname: "robin" }], lists: [{ name: "To do", value: "l1" }, { name: "Doing", value: "l2" }] },
    projects,
  },
  parameters: { docs: { description: { component: "N: a new Item from anywhere, in the focused Item's List or the one used last, on the item overlay's shell: the title field (the A field's quick-add syntax), Description and Subitems, and an aside with List, Status, Priority, Project (the ProjectPicker), Dates, Labels and Assignees. Enter, ctrl+Enter or Add Item adds it, and the app opens it in the item overlay." } } },
} satisfies Meta<typeof NewItemDialog>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  async play({ args, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "New Item" });
    const field = within(dialog).getByRole("textbox", { name: "Item title" });
    await waitFor(() => expect(field).toHaveFocus());
    await userEvent.keyboard("Write the brief #design !high{Enter}");
    await expect(args.onSubmit).toHaveBeenCalledWith(expect.objectContaining({ title: "Write the brief", priority: "High" }), expect.objectContaining({ subitems: [], description: "" }));
  },
};

/** The aside's fields and the Subitems go with the title */
export const WithFields: Story = {
  async play({ args, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "New Item" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Add a Subitem" }));
    const sub = await within(dialog).findByPlaceholderText("Subitem title");
    await waitFor(() => expect(sub).toHaveFocus());
    await userEvent.keyboard("Book the hangar{Enter}");
    await within(dialog).findByText("Book the hangar");
    await userEvent.click(within(dialog).getByRole("combobox", { name: "Priority" }));
    await userEvent.click(await page.findByRole("option", { name: /Low/ }));
    await waitFor(() => expect(page.queryByRole("listbox")).toBeNull());
    await userEvent.click(within(dialog).getByRole("textbox", { name: "Item title" }));
    await userEvent.keyboard("Plan the shoot{Enter}");
    await expect(args.onSubmit).toHaveBeenCalledWith(expect.objectContaining({ title: "Plan the shoot" }), expect.objectContaining({ priority: "LOW", subitems: [{ title: "Book the hangar", done: false }] }));
  },
};

/** alt + a letter opens a field's picker from the title, which keeps its text: M List, S Status, P Priority, D Dates,
 * L Labels, A Assignees */
export const FieldKeys: Story = {
  async play({ args, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "New Item" });
    const field = within(dialog).getByRole("textbox", { name: "Item title" });
    const doc = canvasElement.ownerDocument;
    // A closing picker hands focus back (to its trigger, or the window) a few frames later: back to the title after that
    const backToTitle = async () => {
      await waitFor(() => expect(doc.querySelector(".td-popover[data-open]")).toBeNull());
      await new Promise((resolve) => setTimeout(resolve, 150));
      field.focus();
      await waitFor(() => expect(field).toHaveFocus());
    };
    await waitFor(() => expect(field).toHaveFocus());
    await userEvent.keyboard("Plan the shoot");
    await userEvent.keyboard("{Alt>}p{/Alt}");
    await userEvent.click(await page.findByRole("option", { name: /Low/ }));
    await backToTitle();
    await expect(field).toHaveValue("Plan the shoot");
    for (const [key, name] of [["s", "Status"], ["m", "List"], ["l", "Labels"], ["a", "Assignees"], ["d", "Dates"]] as const) {
      await userEvent.keyboard(`{Alt>}${key}{/Alt}`);
      await waitFor(() => expect([...doc.querySelectorAll(".td-popover[data-open]")].map((p) => p.getAttribute("aria-label"))).toContain(name));
      // Escape belongs to the picker once its focus has moved in
      await waitFor(() => expect(doc.activeElement?.closest(".td-popover[data-open]")).not.toBeNull());
      await userEvent.keyboard("{Escape}");
      await backToTitle();
    }
    await expect(field).toHaveValue("Plan the shoot");
    await userEvent.keyboard("{Enter}");
    await expect(args.onSubmit).toHaveBeenCalledWith(expect.objectContaining({ title: "Plan the shoot" }), expect.objectContaining({ priority: "LOW" }));
  },
};

export const ChangeDestination: Story = {
  async play({ args, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "New Item" });
    await userEvent.click(within(dialog).getByRole("button", { name: /Project: Helicopters Europe website › Doing/ }));
    await userEvent.click(await page.findByRole("option", { name: /Spring launch/ }));
    await userEvent.click(await page.findByRole("option", { name: /Ideas/ }));
    await expect(args.onPickDestination).toHaveBeenCalledWith(expect.objectContaining({ id: "p2" }), expect.objectContaining({ id: "l3" }));
  },
};

export const ListsLoading: Story = {
  args: { destination: { project: "Spring launch" } },
  async play({ canvasElement }) {
    const dialog = await within(canvasElement.ownerDocument.body).findByRole("dialog", { name: "New Item" });
    await expect(within(dialog).getByRole("button", { name: "Add Item" })).toBeDisabled();
  },
};

export const Cancel: Story = {
  async play({ args, canvasElement, userEvent }) {
    const dialog = await within(canvasElement.ownerDocument.body).findByRole("dialog", { name: "New Item" });
    await waitFor(() => expect(within(dialog).getByRole("textbox", { name: "Item title" })).toHaveFocus());
    await userEvent.keyboard("{Escape}");
    await expect(args.onClose).toHaveBeenCalled();
  },
};
