import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor, within } from "storybook/test";

import { ActivityLog, type ActivityEntryView } from "./ActivityLog";

// Local times with a fixed `now` keep the day groups and relative times deterministic.
const NOW = new Date("2026-10-07T15:00:00").getTime();
const ENTRIES: ActivityEntryView[] = [
  { id: "a1", type: "item", actor: "Todoi", actorColor: "var(--label-teal)", text: "moved the quote to Doing", key: "HE-115", time: "2026-10-07T14:52:00" },
  { id: "a2", type: "comment", actor: "Sam Vale", actorColor: "var(--label-orange)", text: "commented on", key: "HE-112", time: "2026-10-07T11:20:00" },
  { id: "a3", type: "list", actor: "Todoi", actorColor: "var(--label-teal)", text: "added the List Backlog", time: "2026-10-06T16:05:00" },
  { id: "a4", type: "member", actor: "Todoi", actorColor: "var(--label-teal)", text: "invited noor@todoi.org as an editor", time: "2026-10-03T09:30:00" },
  { id: "a5", type: "settings", actor: "Sam Vale", actorColor: "var(--label-orange)", text: "made the Project shared", time: "2026-09-12T10:00:00" },
  { id: "a6", type: "item", actor: "Sam Vale", actorColor: "var(--label-orange)", text: "completed", key: "HE-98", time: "2025-12-18T08:45:00" },
];

const meta = {
  title: "Project/ActivityLog",
  component: ActivityLog,
  decorators: [(Story) => <div style={{ maxWidth: 600 }}><Story /></div>],
  args: { entries: ENTRIES, now: NOW, onOpenEntry: fn() },
  parameters: { docs: { description: { component: "The read-only project log, grouped by day with relative times. The caller supplies the entries (and `now` for stable times); the log keeps only its kind/person filters and shows the newest 10 entries, the rest behind \"See all activity\". Item keys become buttons when onOpenEntry is given. ProjectPanel composes it as its Activity section." } } },
} satisfies Meta<typeof ActivityLog>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Populated: Story = {
  async play({ args, canvas, userEvent }) {
    await expect(canvas.getByText("Today")).toBeVisible();
    await expect(canvas.getByText("Yesterday")).toBeVisible();
    await expect(canvas.getByText("8 minutes ago")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "HE-115" }));
    await expect(args.onOpenEntry).toHaveBeenCalledWith(expect.objectContaining({ id: "a1", key: "HE-115" }));
  },
};
export const FilterByKind: Story = {
  async play({ canvas, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("combobox", { name: "Kind" }));
    await userEvent.click(await page.findByRole("option", { name: "Comments" }));
    await expect(canvas.getByText("1 entry · filtered")).toBeVisible();
    await userEvent.click(canvas.getByRole("combobox", { name: "Person" }));
    await userEvent.click(await page.findByRole("option", { name: "Todoi" }));
    await expect(canvas.getByText("Nothing matches these filters")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Show all activity" }));
    await expect(canvas.getByText("6 entries")).toBeVisible();
    await waitFor(() => expect(page.queryByRole("listbox")).not.toBeInTheDocument());
  },
};
export const SeeAll: Story = {
  args: { preview: 3 },
  async play({ canvas, userEvent }) {
    await expect(canvas.getAllByRole("listitem")).toHaveLength(3);
    await userEvent.click(canvas.getByRole("button", { name: "See all activity · 3 more" }));
    await expect(canvas.getAllByRole("listitem")).toHaveLength(6);
    await expect(canvas.queryByRole("button", { name: /See all activity/ })).not.toBeInTheDocument();
    // The link is gone, so focus lands on the first row it showed
    await expect(canvas.getAllByRole("listitem")[3]).toHaveFocus();
  },
};
export const ReadOnlyKeys: Story = { args: { onOpenEntry: undefined, filters: false } };
export const Empty: Story = { args: { entries: [] } };
/** Account › My activity: one person's entries from several Projects, each naming its Project, filtered by Project instead of person. */
export const AcrossProjects: Story = {
  args: {
    entries: [
      { id: "m1", type: "item", actor: "You", actorName: "Robin Ito", actorColor: "var(--label-teal)", text: "moved “Pricing page” from To-do to Doing", key: "MP-112", itemId: "i1", project: { id: "p1", name: "Helicopters Europe website" }, time: "2026-10-07T14:52:00" },
      { id: "m2", type: "comment", actor: "You", actorName: "Robin Ito", actorColor: "var(--label-teal)", text: "commented on “Booth layout”", key: "TS-4", itemId: "i2", project: { id: "p2", name: "Trade show 2027" }, time: "2026-10-07T11:20:00" },
      { id: "m3", type: "list", actor: "You", actorName: "Robin Ito", actorColor: "var(--label-teal)", text: "added the List Backlog", project: { id: "p2", name: "Trade show 2027" }, time: "2026-10-06T16:05:00" },
    ],
    emptyTitle: "No activity yet",
    emptyHint: "What you change in your Projects shows up here.",
  },
  async play({ args, canvas, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    await expect(canvas.getByText("· Helicopters Europe website")).toBeVisible();
    await expect(canvas.queryByRole("combobox", { name: "Person" })).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("combobox", { name: "Project" }));
    await userEvent.click(await page.findByRole("option", { name: "Trade show 2027" }));
    await expect(canvas.getByText("2 entries · filtered")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "TS-4" }));
    await expect(args.onOpenEntry).toHaveBeenCalledWith(expect.objectContaining({ itemId: "i2", project: { id: "p2", name: "Trade show 2027" } }));
    await waitFor(() => expect(page.queryByRole("listbox")).not.toBeInTheDocument());
  },
};

export const Collaborators: Story = {
  args: {
    entries: [
      { ...ENTRIES[1]!, type: "item", agent: "Claude Opus 5.5", text: "added" },
      { ...ENTRIES[0]!, actor: "Codex", agentOnly: true, agent: "Codex", text: "added" },
      { ...ENTRIES[2]!, actor: "Sam Vale", actorColor: "var(--label-orange)", channel: "API" },
      { ...ENTRIES[3]!, agent: "Agent", text: "renamed" },
    ],
  },
  // Beside a person the glyph stands for the word "agent", aloud too; an agent nobody named is already called "Agent"
  async play({ canvas }) {
    await expect(canvas.getAllByRole("img", { name: "agent" })).toHaveLength(1);
    await expect(canvas.getByRole("img", { name: "agent" }).nextElementSibling).toHaveTextContent("Claude Opus 5.5");
  },
};

export const FilterByCollaborator: Story = {
  args: Collaborators.args,
  async play({ canvas, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("combobox", { name: "Person" }));
    await userEvent.click(await page.findByRole("option", { name: "Sam Vale" }));
    await expect(canvas.getByText("2 entries · filtered")).toBeVisible();
    for (const label of ["Claude Opus 5.5", "API"]) await expect(canvas.getByText(label)).toBeVisible();
    await expect(canvas.queryByText("Codex")).not.toBeInTheDocument();
  },
};
