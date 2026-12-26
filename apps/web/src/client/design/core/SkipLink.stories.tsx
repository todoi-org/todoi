import type { Meta, StoryObj } from "@storybook/react-vite";
import { useRef } from "react";
import { expect, waitFor } from "storybook/test";

import { SkipLink } from "./SkipLink";

/** A top bar's worth of buttons, then content: rows with a roving Tab stop, or none */
function Frame({ rows }: { rows: boolean | "calendar" }) {
  const main = useRef<HTMLElement>(null);
  return (
    <div>
      <SkipLink target={main} />
      <div style={{ display: "flex", gap: 8, padding: 8 }}>
        {["Search", "Create", "Account", "Hide sidebar", "Filter", "Sort"].map((n) => (
          <button key={n} type="button">
            {n}
          </button>
        ))}
      </div>
      <section ref={main} aria-label="Content" style={{ padding: 8 }}>
        {rows === "calendar" ? (
          // A calendar grid: its chips carry data-drag-id but aren't Tab stops; the current day is
          <div role="grid" aria-label="Calendar">
            <div role="row">
              {["Mon 7", "Tue 8", "Wed 9"].map((d, i) => (
                <div key={d} role="gridcell" tabIndex={i === 1 ? 0 : -1}>
                  {d}
                  {i === 0 ? (
                    <button type="button" data-drag-id="c0" tabIndex={-1}>
                      Fuel invoice
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : rows ? (
          <ul aria-label="To-do Items">
            {["Write the copy", "Call the dealer", "Order the stand"].map((t, i) => (
              <li key={t} data-drag-id={`i${i}`} tabIndex={i === 1 ? 0 : -1}>
                {t}
              </li>
            ))}
          </ul>
        ) : (
          <p>Settings</p>
        )}
      </section>
    </div>
  );
}

const meta = {
  title: "Core/SkipLink",
  component: SkipLink,
  parameters: { docs: { description: { component: "The app frame's first Tab stop, hidden until focused: Enter moves focus past the top bar and toolbar to the collection's current row (the roving Tab stop), else to the content." } } },
  args: { target: () => null },
  render: () => <Frame rows />,
} satisfies Meta<typeof SkipLink>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The first Tab shows it; Enter lands on the current row, not the first */
export const ToTheCurrentRow: Story = {
  async play({ canvas, userEvent }) {
    const link = canvas.getByRole("link", { name: "Skip to content" });
    await userEvent.tab();
    await expect(link).toHaveFocus();
    await waitFor(() => expect(link.getBoundingClientRect().top).toBeGreaterThanOrEqual(0));
    await userEvent.keyboard("{Enter}");
    await expect(canvas.getByText("Call the dealer")).toHaveFocus();
  },
};

/** No rows: the content takes focus, without becoming a Tab stop of its own */
export const ToTheContent: Story = {
  render: () => <Frame rows={false} />,
  async play({ canvas, userEvent }) {
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    const main = canvas.getByRole("region", { name: "Content" });
    await expect(main).toHaveFocus();
    await expect(main).toHaveAttribute("tabindex", "-1");
  },
};

/** A calendar: the current day, not the first chip */
export const ToTheCurrentDay: Story = {
  render: () => <Frame rows="calendar" />,
  async play({ canvas, userEvent }) {
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    await expect(canvas.getByRole("gridcell", { name: /Tue 8/ })).toHaveFocus();
  },
};
