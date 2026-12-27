import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor, within } from "storybook/test";

import { Comment } from "./Comment";

const MEMBERS = [
  { id: "u1", name: "Todoi", color: "var(--label-blue)" },
  { id: "u2", name: "Sam Vale", nickname: "sam", color: "var(--label-teal)" },
];

const meta = {
  title: "Overlay/Comment",
  component: Comment,
  decorators: [(Story) => <div style={{ maxWidth: 520 }}><Story /></div>],
  args: {
    author: "Todoi",
    color: "var(--label-blue)",
    meta: "2 hours ago",
    text: "@sam can you check the **delivery dates** against HE-120 before Friday?",
    members: MEMBERS,
    reactions: [{ emoji: "👍", count: 2, mine: true, by: ["Todoi", "Sam Vale"] }],
    mine: true,
    onReact: fn(),
    onEdit: fn(),
    onDelete: fn(),
    onReply: fn(),
    onOpenKey: fn(),
  },
  parameters: { docs: { description: { component: "One comment or activity row in the overlay's thread. Comments render Markdown with mentions and item keys, reaction chips plus a picker, Reply for anyone, and Edit / two-step Delete when `mine`. The thread owns the data: onEdit may return a promise and editing stays open until it resolves, showing the reason when it rejects. variant=\"activity\" is one sentence around the bold actor." } } },
} satisfies Meta<typeof Comment>;
export default meta;
type Story = StoryObj<typeof meta>;

export const MyComment: Story = {
  async play({ args, canvas, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: "Edit" }));
    const field = canvas.getByRole("textbox", { name: "Edit Comment" });
    await expect(field).toHaveFocus();
    await userEvent.clear(field);
    await userEvent.type(field, "Dates confirmed with the customer.");
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await expect(args.onEdit).toHaveBeenCalledWith("Dates confirmed with the customer.");
    await waitFor(() => expect(canvas.queryByRole("textbox", { name: "Edit Comment" })).not.toBeInTheDocument());
  },
};
export const EditFails: Story = {
  args: { onEdit: fn(() => Promise.reject(new Error("you're offline"))) },
  async play({ canvas, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: "Edit" }));
    await userEvent.type(canvas.getByRole("textbox", { name: "Edit Comment" }), " Thanks!");
    await userEvent.click(canvas.getByRole("button", { name: "Save" }));
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Couldn't save: you're offline");
    await expect(canvas.getByRole("button", { name: "Retry" })).toBeEnabled();
    await expect(canvas.getByRole("textbox", { name: "Edit Comment" })).toHaveValue("@sam can you check the **delivery dates** against HE-120 before Friday? Thanks!");
  },
};
export const DeleteWithConfirm: Story = {
  async play({ args, canvas, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: "Delete" }));
    await expect(canvas.getByText("Delete this Comment?")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Delete" }));
    await expect(args.onDelete).toHaveBeenCalledOnce();
  },
};
export const React: Story = {
  async play({ args, canvas, canvasElement, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: /^👍 2/ }));
    await expect(args.onReact).toHaveBeenCalledWith("👍");
    // Add reaction is a quiet glyph at the end of the Reply · Edit · Delete row, not a box among the chips
    const add = canvas.getByRole("button", { name: "Add reaction" });
    await expect(add.closest(".td-comment-actions")).not.toBeNull();
    await userEvent.click(add);
    const page = within(canvasElement.ownerDocument.body);
    const picker = await page.findByRole("dialog", { name: "Reactions" });
    await expect(within(picker).getAllByRole("button")).toHaveLength(18);
    await userEvent.click(within(picker).getByRole("button", { name: "React 🎉" }));
    await expect(args.onReact).toHaveBeenLastCalledWith("🎉");
    await waitFor(() => expect(page.queryByRole("dialog", { name: "Reactions" })).not.toBeInTheDocument());
  },
};
export const SomeoneElses: Story = {
  args: { author: "Sam Vale", color: "var(--label-teal)", mine: false, edited: "Sep 14", text: "Booked the hangar for **Thursday**. See HE-116.", reactions: [] },
  async play({ args, canvas, userEvent }) {
    await expect(canvas.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "Reply" }));
    await expect(args.onReply).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("link", { name: "HE-116" }));
    await expect(args.onOpenKey).toHaveBeenCalledWith("HE-116");
  },
};
export const Activity: Story = {
  args: { variant: "activity", author: "Sam Vale", meta: "yesterday", text: undefined, children: "moved this Item from To do to Doing" },
};

export const Collaborators: Story = {
  args: { ...Activity.args, source: { agent: "Claude" }, children: "added this Item to To do" },
};

/** In the Item, an agent's row says its AI and who answers for it. */
export const AgentWithModel: Story = {
  args: { ...Activity.args, author: "Hermes", source: { agent: "Hermes", agentOnly: true, model: "Claude Opus 5.6", answersTo: [{ name: "Robin" }] }, children: "added this Item" },
  async play({ canvasElement }) {
    await expect(canvasElement.querySelector(".td-comment-body")!.textContent!.replace(/\s+/g, " ")).toContain("agent Hermes (Claude Opus 5.6), for Robin, added this Item");
  },
};
/** An agent may answer for an agent: the chain is followed to its person. One that names no person says so. */
export const AgentChain: Story = {
  render: (args) => (
    <div style={{ display: "grid", gap: 12 }}>
      <Comment {...args} author="Scout" source={{ agent: "Scout", agentOnly: true, model: "Claude Haiku 5.5", answersTo: [{ name: "Hermes", agent: true, model: "Claude Opus 5.6" }, { name: "Robin" }] }} />
      <Comment {...args} author="Sam Verhoeven" source={{ agent: "Scout", answersTo: [{ name: "Hermes", agent: true }] }} />
    </div>
  ),
  args: { ...Activity.args, children: "added this Item" },
  async play({ canvas, canvasElement }) {
    const [chain, open] = [...canvasElement.querySelectorAll(".td-comment-body")].map((el) => el.textContent!.replace(/\s+/g, " "));
    await expect(chain).toContain("Scout (Claude Haiku 5.5), for Hermes (Claude Opus 5.6), for Robin, added this Item");
    await expect(open).toContain("Sam Verhoeven with Scout, for Hermes (no person named), added this Item");
    // Each agent in the sentence has the glyph, read as the word.
    await expect(canvas.getAllByRole("img", { name: "agent" })).toHaveLength(3);
  },
};
