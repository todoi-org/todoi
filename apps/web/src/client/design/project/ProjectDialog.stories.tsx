import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, waitFor, within } from "storybook/test";

import { Button } from "../core/Button";
import { ProjectDialog, type ProjectDialogProps } from "./ProjectDialog";

const GROUPS = [{ id: "g1", name: "Helicopters Europe" }, { id: "g2", name: "Internal" }];
const PROJECTS = [{ id: "p1", name: "Helicopter sales", icon: "rocket" as const, color: "orange" as const }, { id: "p2", name: "Marketing site", icon: "globe" as const, color: "blue" as const }];

// Story state models the caller, which owns open state; the trigger shows where focus returns.
function DialogHost(args: ProjectDialogProps) {
  const [open, setOpen] = useState(args.open);
  return (
    <>
      <Button icon="plus" onClick={() => setOpen(true)}>{args.kind === "group" ? "New Project group" : "New Project"}</Button>
      <ProjectDialog
        {...args}
        open={open}
        onClose={() => {
          setOpen(false);
          args.onClose();
        }}
      />
    </>
  );
}

const meta = {
  title: "Project/ProjectDialog",
  component: ProjectDialog,
  render: (args) => <DialogHost key={String(args.open)} {...args} />,
  args: { open: true, kind: "project", groups: GROUPS, defaultGroupId: "g1", projects: PROJECTS, onCreateProject: fn(), onCreateGroup: fn(), onClose: fn() },
  parameters: { docs: { description: { component: "\"New Project\" or \"New Project group\" (or, with `editGroup`, \"Edit Project group\") on the shared Dialog. The caller owns open state and creates the Project or group; the form keeps its own draft and resets each time it opens. A returned promise keeps the dialog busy, and a rejection keeps every value and shows the reason. Enter creates, Escape cancels; the caller closes it after a successful create." } } },
} satisfies Meta<typeof ProjectDialog>;
export default meta;
type Story = StoryObj<typeof meta>;

const dialogOf = async (canvasElement: HTMLElement, name: string) => {
  const dialog = await within(canvasElement.ownerDocument.body).findByRole("dialog", { name });
  await waitFor(() => expect(dialog).toBeVisible());
  return within(dialog);
};

export const NewProject: Story = {
  async play({ args, canvasElement, userEvent }) {
    const dialog = await dialogOf(canvasElement, "New Project");
    const create = dialog.getByRole("button", { name: "Create Project" });
    const name = dialog.getByRole("textbox", { name: "Project name" });
    await expect(name).toHaveFocus();
    // Create before a name marks the name field and goes back to it; typing clears the mark
    await userEvent.click(dialog.getByRole("radio", { name: /Blank/ }));
    await userEvent.click(create);
    await expect(args.onCreateProject).not.toHaveBeenCalled();
    await expect(name).toHaveAttribute("aria-invalid", "true");
    await expect(name).toHaveAccessibleDescription("Give the Project a name");
    await expect(name).toHaveFocus();
    await userEvent.type(name, "Spare parts");
    await expect(name).not.toHaveAttribute("aria-invalid");
    await userEvent.click(dialog.getByRole("radio", { name: /Three steps/ }));
    await userEvent.click(create);
    await expect(args.onCreateProject).toHaveBeenCalledWith(expect.objectContaining({ name: "Spare parts", groupId: "g1", templateId: "simple", copyFrom: null, visibility: "private", icon: "list-checks", color: "blue" }));
  },
};
/** Start from is one Tab stop: the arrow keys move and select. Kanban opens on the Board. */
export const StartFromIsARadioGroup: Story = {
  async play({ args, canvasElement, userEvent }) {
    const dialog = await dialogOf(canvasElement, "New Project");
    await userEvent.type(dialog.getByRole("textbox", { name: "Project name" }), "Intake");
    const blank = dialog.getByRole("radio", { name: /Blank/ });
    await expect(blank).toHaveAttribute("tabindex", "0");
    await expect(dialog.getByRole("radio", { name: /Kanban/ })).toHaveAttribute("tabindex", "-1");
    blank.focus();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    const kanban = dialog.getByRole("radio", { name: /Kanban/ });
    await expect(kanban).toHaveFocus();
    await expect(kanban).toBeChecked();
    await expect(blank).toHaveAttribute("tabindex", "-1");
    await userEvent.keyboard("{Enter}");
    await expect(args.onCreateProject).toHaveBeenCalledWith(expect.objectContaining({ templateId: "intake", defaultView: "board", icon: "kanban" }));
  },
};
/** An account with no Project group yet can still create: the host makes one. */
export const NoGroupYet: Story = {
  args: { groups: [], defaultGroupId: undefined },
  async play({ args, canvasElement, userEvent }) {
    const dialog = await dialogOf(canvasElement, "New Project");
    await expect(dialog.queryByRole("combobox", { name: "Project group" })).toBeNull();
    await userEvent.type(dialog.getByRole("textbox", { name: "Project name" }), "First{Enter}");
    await expect(args.onCreateProject).toHaveBeenCalledWith(expect.objectContaining({ name: "First", groupId: null }));
  },
};
/** Rounded leads with the icon tile (a pencil on its corner); Minimal, which shows no project glyphs, leads with the name. */
export const IconTileFollowsTheme: Story = {
  async play({ canvasElement }) {
    const dialog = await dialogOf(canvasElement, "New Project");
    const minimal = canvasElement.ownerDocument.documentElement.dataset.theme === "minimal";
    await expect(dialog.queryAllByRole("button", { name: "Change icon and color" })).toHaveLength(minimal ? 0 : 1);
    await expect(dialog.getByRole("combobox", { name: "Project group" })).toBeVisible();
  },
};
export const CopyExisting: Story = {
  async play({ args, canvasElement, userEvent }) {
    const dialog = await dialogOf(canvasElement, "New Project");
    await userEvent.type(dialog.getByRole("textbox", { name: "Project name" }), "Sales 2027");
    await userEvent.click(dialog.getByRole("radio", { name: /Copy an existing Project/ }));
    await expect(dialog.getByRole("combobox", { name: "Project to copy" })).toHaveTextContent("Helicopter sales");
    await userEvent.click(dialog.getByRole("textbox", { name: "Project name" }));
    await userEvent.keyboard("{Enter}");
    await expect(args.onCreateProject).toHaveBeenCalledWith(expect.objectContaining({ templateId: "copy", copyFrom: "p1", lists: null }));
  },
};
export const CreateFails: Story = {
  args: { onCreateProject: fn(() => Promise.reject(new Error("the name is already taken"))) },
  async play({ canvasElement, userEvent }) {
    const dialog = await dialogOf(canvasElement, "New Project");
    await userEvent.type(dialog.getByRole("textbox", { name: "Project name" }), "Helicopter sales{Enter}");
    await expect(await dialog.findByText(/Couldn't create the Project: the name is already taken/)).toBeVisible();
    await expect(dialog.getByRole("textbox", { name: "Project name" })).toHaveValue("Helicopter sales");
  },
};
/** "Projects page" in the hint is a link when the app passes `onOpenProjects`. */
export const NewGroup: Story = {
  args: { kind: "group", onOpenProjects: fn() },
  async play({ args, canvasElement, userEvent }) {
    const dialog = await dialogOf(canvasElement, "New Project group");
    await userEvent.click(dialog.getByRole("button", { name: "Projects page" }));
    await expect(args.onOpenProjects).toHaveBeenCalledOnce();
    await userEvent.type(dialog.getByRole("textbox", { name: "Group name" }), "Helicopters Europe");
    await expect(dialog.getByRole("textbox", { name: "Item ID prefix" })).toHaveValue("HE");
    await userEvent.click(dialog.getByRole("button", { name: "Create Project group" }));
    await expect(args.onCreateGroup).toHaveBeenCalledWith({ name: "Helicopters Europe", keyPrefix: "HE" });
  },
};
/** Edit group (Account › Projects, the group's ⋯): the same form filled in; a renamed group keeps its prefix until it is typed over. */
export const EditGroup: Story = {
  args: { kind: "group", editGroup: { name: "Marketing & PR", keyPrefix: "MP" }, onSaveGroup: fn() },
  async play({ args, canvasElement, userEvent }) {
    const dialog = await dialogOf(canvasElement, "Edit Project group");
    const name = dialog.getByRole("textbox", { name: "Group name" });
    await expect(name).toHaveValue("Marketing & PR");
    await userEvent.clear(name);
    await userEvent.type(name, "Marketing");
    await expect(dialog.getByRole("textbox", { name: "Item ID prefix" })).toHaveValue("MP");
    await userEvent.click(dialog.getByRole("button", { name: "Save" }));
    await expect(args.onSaveGroup).toHaveBeenCalledWith({ name: "Marketing", keyPrefix: "MP" });
    await expect(args.onCreateGroup).not.toHaveBeenCalled();
  },
};
export const EscapeCancels: Story = {
  args: { open: false },
  async play({ args, canvas, canvasElement, userEvent }) {
    const trigger = canvas.getByRole("button", { name: "New Project" });
    await userEvent.click(trigger);
    const dialog = await dialogOf(canvasElement, "New Project");
    await waitFor(() => expect(dialog.getByRole("textbox", { name: "Project name" })).toHaveFocus());
    await userEvent.keyboard("{Escape}");
    await expect(args.onClose).toHaveBeenCalledOnce();
    await waitFor(() => expect(within(canvasElement.ownerDocument.body).queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};
