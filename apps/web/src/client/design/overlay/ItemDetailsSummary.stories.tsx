import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";

import { ItemDetailsSummary } from "./ItemDetailsSummary";

const meta = {
  title: "Overlay/ItemDetailsSummary",
  component: ItemDetailsSummary,
  // The field grid the disclosure controls (ItemOverlay renders the real one under the line)
  decorators: [(Story) => <div style={{ width: 390 }}><Story /><div id="item-fields" /></div>],
  args: {
    controls: "item-fields",
    open: false,
    onToggle: fn(),
    onPick: fn(),
    list: { name: "Doing", icon: "circle-dot", color: "var(--label-blue)" },
    status: { name: "To-do", icon: "circle-alert" },
    priority: { name: "High", color: "var(--priority-high)" },
    dates: { text: "Oct 5 · 14:00", short: "Oct 5", due: true, state: "overdue" },
    repeat: "Weekly on Mon",
    labels: [{ id: "lb1", name: "Sales", color: "blue" }, { id: "lb2", name: "Customer", color: "teal" }, { id: "lb3", name: "Rescue hoist", color: "orange" }],
    assignees: [{ id: "u1", name: "Todoi", color: "var(--label-blue)" }, { id: "u2", name: "Sam Vale", nickname: "sam", color: "var(--label-teal)" }],
  },
  parameters: { docs: { description: { component: "The phone Item sheet's Details line: the values an Item has set, each a chip that opens its own field (onPick), and a trailing disclosure (the chevron, named Details) for the whole field grid (onToggle). It fits by measure: List, the date and the assignees stay (the date's time if there is room), then Status, Priority, the Labels (first first) and Repeat join, each that fits whole, in that priority; if even the three don't fit, the List's name gives way. \"+n\" counts the values left out, and the disclosure's description lists them all. Open, it is a plain header. ItemOverlay renders it on the sheet, over the grid it controls." } } },
} satisfies Meta<typeof ItemDetailsSummary>;
export default meta;
type Story = StoryObj<typeof meta>;

/** 390px: List, the date and the assignees, what else fits, then "+n" for what left, after a hairline */
export const Default: Story = {
  async play({ args, canvas, canvasElement, userEvent }) {
    const toggle = canvas.getByRole("button", { name: "Details" });
    // The hairline leads the "+n ⌄" group: 1×16, centred on the line, 8px before "+n", and at least that after the last
    // chip's content (the room the line has left sits before it)
    const sep = toggle.querySelector(".td-details-sep")!.getBoundingClientRect();
    await expect([sep.width, sep.height]).toEqual([1, 16]);
    const line = toggle.parentElement!.getBoundingClientRect();
    await expect(Math.abs(sep.top + sep.height / 2 - (line.top + line.height / 2))).toBeLessThanOrEqual(0.5);
    const more = toggle.querySelector(".td-details-more")!.getBoundingClientRect();
    await expect(Math.round(more.left - sep.right)).toBe(8);
    const last = [...canvasElement.querySelectorAll(".td-details-line > button.td-details-chip .td-details-chip-face")].at(-1)!.getBoundingClientRect();
    await expect(sep.left - last.right).toBeGreaterThanOrEqual(7.5);
    await expect(toggle).toHaveAccessibleDescription("List: Doing; Status: To-do; Priority: High; Overdue: Oct 5 · 14:00; Repeat: Weekly on Mon; Labels: Sales, Customer, Rescue hoist; Assignees: Todoi, Sam Vale");
    await userEvent.click(canvas.getByRole("button", { name: "Overdue: Oct 5 · 14:00" }));
    await expect(args.onPick).toHaveBeenCalledWith("dates", expect.any(HTMLElement));
    await userEvent.click(toggle);
    await expect(args.onToggle).toHaveBeenCalledOnce();
  },
};
/** Wide enough for every value: no "+n" */
export const Roomy: Story = {
  decorators: [(Story) => <div style={{ width: 960 }}><Story /><div id="item-fields" /></div>],
  async play({ canvasElement }) {
    await expect(canvasElement.querySelectorAll("button.td-details-chip")).toHaveLength(7);
    await expect(canvasElement.querySelector("button .td-details-more")).toBeNull();
    await expect(canvasElement.querySelector("button .td-details-sep")).toBeNull();
  },
};
/** 320px and a long List name: every optional value and the date's time have left, and the name ends in an ellipsis */
export const Squeezed: Story = {
  decorators: [(Story) => <div style={{ width: 320 }}><Story /><div id="item-fields" /></div>],
  args: { list: { name: "Waiting for the customer's purchase order", icon: "circle-dot", color: "var(--label-blue)" }, assignees: [{ id: "u1", name: "Todoi" }, { id: "u2", name: "Sam Vale" }, { id: "u3", name: "Ana Ruiz" }] },
  async play({ canvas, canvasElement }) {
    await expect(canvas.getByRole("button", { name: "Overdue: Oct 5 · 14:00" })).toHaveTextContent("Oct 5");
    await expect(canvasElement.querySelector("button .td-details-more")).toHaveTextContent("+6");
    const name = canvasElement.querySelector<HTMLElement>('[data-chip="list"] .td-details-chip-text')!;
    await expect(name.scrollWidth).toBeGreaterThan(name.clientWidth);
  },
};
/** Open: a plain header, "Details" and the chevron turned up */
export const Open: Story = {
  args: { open: true },
  async play({ canvas, canvasElement }) {
    await expect(canvas.getByRole("button", { name: "Details" })).toHaveAttribute("aria-expanded", "true");
    await expect(canvasElement.querySelectorAll("button.td-details-chip")).toHaveLength(0);
  },
};
/** No date yet: Dates still has a chip, named and written "Dates", and a press opens its picker */
export const NoDates: Story = {
  args: { status: null, priority: null, dates: null, repeat: null, labels: [], assignees: [] },
  async play({ args, canvas, canvasElement, userEvent }) {
    const chip = canvas.getByRole("button", { name: "Dates" });
    await expect(chip).toHaveAttribute("data-empty", "true");
    await expect(canvasElement.querySelector('.td-details-line > [data-chip="dates"] .td-details-chip-text')).toHaveTextContent("Dates");
    await expect(canvas.getByRole("button", { name: "Details" })).toHaveAccessibleDescription("List: Doing");
    await userEvent.click(chip);
    await expect(args.onPick).toHaveBeenCalledWith("dates", expect.any(HTMLElement));
  },
};
/** An Inbox Item: "Inbox" opens Move to Project */
export const Inbox: Story = {
  args: { list: "inbox", status: null, repeat: null, labels: [], assignees: [], dates: { text: "Oct 9", short: "Oct 9", due: true, state: "default" } },
  async play({ args, canvas, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: "Inbox" }));
    await expect(args.onPick).toHaveBeenCalledWith("project", expect.any(HTMLElement));
  },
};
