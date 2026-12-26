import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, waitFor } from "storybook/test";

import { Avatar } from "../core/Avatar";
import { Button } from "../core/Button";
import { IconButton } from "../core/IconButton";
import { MenuButton, MenuDivider, MenuItem } from "../core/Menu";
import { Segmented } from "../core/Segmented";
import { Select } from "../core/Select";
import { Switch } from "../core/Switch";
import { MonoValue, SettingsCard, SettingsLink, SettingsPageFrame, SettingsShell, StatusDot, type SettingsPage, type SettingsShellProps } from "./SettingsShell";

// Row controls own their state here; in the app they read and write the preferences store.
function PrefSwitch({ label, initial = false }: { label: string; initial?: boolean }) {
  const [on, setOn] = useState(initial);
  return <Switch aria-label={label} checked={on} onChange={setOn} />;
}
function TimeFormat() {
  const [value, setValue] = useState<"24h" | "12h">("24h");
  return <Segmented aria-label="Time format" value={value} onChange={setValue} options={[{ id: "24h", label: "24-hour" }, { id: "12h", label: "12-hour" }]} />;
}

const PAGES: SettingsPage[] = [
  {
    id: "settings",
    title: "Settings",
    sections: [
      {
        id: "general",
        label: "General",
        icon: "settings-2",
        groups: [
          {
            id: "date",
            title: "Language and time",
            rows: [
              { id: "language", label: "Language", hint: "Menus, buttons and dates. Smart date recognition reads this language", control: <Select aria-label="Language" value="en" options={[{ value: "en", label: "English" }]} onChange={() => undefined} /> },
              { id: "timeFormat", label: "Time format", hint: "14:00 or 2:00 pm on Items and in the calendar", control: <TimeFormat /> },
              { id: "showCompleted", label: "Show closed Items", hint: "Keep done and canceled Items visible instead of hiding them", control: <PrefSwitch label="Show closed Items" initial /> },
              { id: "smartDates", label: "Smart date recognition", hint: "Read “due fri” or “tomorrow” as a date while you type", control: <PrefSwitch label="Smart date recognition" /> },
              { id: "checkedMove", label: "Checked Items move to Done", hint: "A Project setting, shared with its members", control: <Button icon="arrow-right">Projects</Button> },
              // Greyed out: an option that isn't available yet
              { id: "emailDigest", label: "Weekly summary", hint: "What changed in your Projects, by email", disabled: true, control: <span className="td-settings-status">Coming soon</span> },
            ],
          },
        ],
      },
      {
        id: "storage",
        label: "Storage & sync",
        icon: "refresh-cw",
        hint: "Where your work lives",
        groups: [
          {
            id: "offline",
            title: "Offline editing",
            heading: "This device",
            rows: [
              { id: "online", label: "Connection", hint: "Edits are saved on this device before they are sent", control: <StatusDot on label="Online" /> },
              { id: "install", label: "Install app", hint: "Available once the app ships as a PWA", control: <Button icon="monitor-down" disabled>Install</Button> },
            ],
          },
          { id: "conflicts", title: "Needs review", tone: "warn", rows: [], empty: "Nothing waiting for review." },
        ],
      },
      {
        id: "labels",
        label: "Labels",
        icon: "tag",
        groups: [
          {
            id: "labels",
            title: "Labels",
            sub: "Helicopter sales",
            rows: [
              { id: "l1", label: "Sales", swatch: "var(--label-blue)", control: <Button variant="ghost">Edit</Button> },
              { id: "l2", label: "Urgent", swatch: "var(--label-red)", control: <Button variant="ghost">Edit</Button> },
            ],
          },
        ],
      },
    ],
  },
  {
    id: "account",
    title: "Account",
    sections: [
      {
        id: "profile",
        label: "Profile",
        icon: "user",
        groups: [
          {
            id: "identity",
            title: "Profile",
            lead: (
              <div style={{ display: "flex", gap: 12, alignItems: "center", padding: 16 }}>
                <Avatar name="Todoi" color="var(--label-teal)" size={40} decorative />
                <b>Todoi</b>
              </div>
            ),
            rows: [{ id: "email", label: "Email", hint: "Used to log in", control: <MonoValue value="info@todoi.org" /> }],
          },
          {
            id: "pj-g-marketing",
            title: "Marketing & PR",
            // The group's own ⋯ (Account › Projects: New Project here, Edit group, Delete group)
            action: (
              <MenuButton label="Options for Marketing & PR" tooltip="Group options" placement="bottom-end" tier="detached" size={28} iconSize={16}>
                <MenuItem icon="plus">New Project here</MenuItem>
                <MenuItem icon="pencil">Edit group</MenuItem>
                <MenuDivider />
                <MenuItem icon="trash-2" danger disabled title="Move or delete its Projects first">
                  Delete group
                </MenuItem>
              </MenuButton>
            ),
            rows: [
              {
                id: "pj-site",
                label: "Website",
                icon: "globe",
                iconColor: "var(--label-orange)",
                hint: "Owner · Shared · 21 items",
                control: <IconButton name="trash-2" label="Delete Website" tooltip="Delete Project" size={28} iconSize={16} />,
                rows: [
                  { id: "pj-site-members", label: "Members and invites", icon: "users", hint: "Roles and invites live in Project settings", control: <Button icon="users">Open</Button> },
                ],
              },
              { id: "pj-social", label: "Social Media", icon: "megaphone", iconColor: "var(--label-pink)", hint: "Owner · Private · 1 item", control: <IconButton name="trash-2" label="Delete Social Media" tooltip="Delete Project" size={28} iconSize={16} />, rows: [{ id: "pj-social-storage", label: "Storage", icon: "database", hint: "Only in Todoi", control: <MonoValue value="Todoi database" /> }] },
            ],
          },
          {
            id: "tokens",
            title: "API tokens",
            rows: [{ id: "token", label: "tdi_live_•••• 4f2a", mono: true, hint: "Created 12 Sep", keywords: ["secret"], control: <SettingsLink href="https://example.com/docs/api" label="Docs" /> }],
          },
        ],
      },
    ],
  },
];

// Story state models the router: the page and section come from the URL in the app, and the page the
// visit started on stays first in the nav.
function RoutedShell(args: SettingsShellProps) {
  const [loc, setLoc] = useState({ page: args.page, section: args.section });
  return (
    <SettingsShell
      {...args}
      lead={args.lead ?? args.page}
      page={loc.page}
      section={loc.section}
      onNavigate={(page, section) => {
        setLoc({ page, section });
        args.onNavigate(page, section);
      }}
    />
  );
}

const meta = {
  title: "Settings/SettingsShell",
  component: SettingsShell,
  render: (args) => <RoutedShell {...args} />,
  decorators: [(Story) => <div style={{ display: "flex", flexDirection: "column", height: "100vh" }}><Story /></div>],
  args: { pages: PAGES, page: "settings", section: "general", onNavigate: fn() },
  parameters: {
    layout: "fullscreen",
    docs: { description: { component: "The shell for /settings and /account: a page nav on the chrome and one card per group of rows (a label, optional hint and exactly one control). The caller declares every page as data and owns navigation through onNavigate; the shell keeps only the search query, which filters rows on every page into breadcrumbed cards. SettingsPageFrame and SettingsCard give a page without the nav the same canvas and cards." } },
  },
} satisfies Meta<typeof SettingsShell>;
export default meta;
type Story = StoryObj<typeof meta>;

export const General: Story = {
  async play({ canvas, canvasElement, userEvent }) {
    const smart = canvas.getByRole("switch", { name: "Smart date recognition" });
    await userEvent.click(smart);
    await expect(smart).toHaveAttribute("aria-checked", "true");
    // The label leads its row: the choice, the segments, the button and the state word beside it are
    // no heavier and no larger than it is, in either theme.
    const type = (el: Element) => (({ fontSize, fontWeight }) => `${fontSize} ${fontWeight}`)(getComputedStyle(el));
    const label = type(canvas.getByText("Language"));
    const beside = [...canvasElement.querySelectorAll(".td-settings-row-control :is(.td-btn, .td-segmented-btn, .td-settings-status)")];
    await expect(beside.map((el) => `${el.textContent} ${type(el)}`)).toEqual(["English", "24-hour", "12-hour", "Projects", "Coming soon"].map((text) => `${text} ${label}`));
  },
};
export const Navigate: Story = {
  async play({ args, canvas, canvasElement, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: "Storage & sync" }));
    await expect(args.onNavigate).toHaveBeenCalledWith("settings", "storage");
    await expect(canvas.getByRole("button", { name: "Storage & sync" })).toHaveAttribute("aria-current", "true");
    // A page with sections is titled with the section's name (the page header names the page), in every theme
    const title = canvas.getByRole("heading", { level: 1 });
    await expect(title).toHaveAccessibleName("Storage & sync");
    await expect(title).toHaveTextContent("SettingsStorage & sync");
    await expect(title.querySelector(".td-settings-titlepage")).not.toBeVisible();
    // Under it only what the title doesn't say: the hint, not the section's name again. The crumb line is hidden in
    // Minimal, so assert presence rather than visibility.
    const crumb = title.parentElement!.querySelector(".td-settings-crumb");
    await expect(crumb).toHaveTextContent(/^Where your work lives$/);
    await expect(canvas.queryByText("Storage & sync · Where your work lives")).toBeNull();
    await expect(canvas.getByText("Nothing waiting for review.")).toBeVisible();
    // A group's heading opens a subsection above its card.
    await expect(canvas.getByRole("heading", { level: 2, name: "This device" })).toBeVisible();
    // A section with neither a title of its own nor a hint has no crumb
    await userEvent.click(canvas.getByRole("button", { name: "General" }));
    await expect(canvas.getByRole("heading", { level: 1, name: "General" })).toBeVisible();
    await expect(canvasElement.querySelector(".td-settings-crumb")).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "Profile" }));
    await expect(args.onNavigate).toHaveBeenLastCalledWith("account", "profile");
    // A page with one section keeps its own name
    await expect(canvas.getByRole("heading", { level: 1, name: "Account" })).toBeVisible();
  },
};
export const Search: Story = {
  async play({ args, canvas, userEvent }) {
    const field = canvas.getByRole("textbox", { name: "Search settings" });
    await userEvent.type(field, "secret");
    await expect(canvas.getByRole("heading", { level: 1, name: "Search" })).toBeVisible();
    // Announced from a status region of its own, which (unlike the crumb) every theme keeps rendered.
    const status = canvas.getByRole("status");
    await expect(status).toHaveTextContent("1 setting match “secret”. Enter opens the first result");
    await expect(status).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Open Account › Profile" }));
    await expect(args.onNavigate).toHaveBeenCalledWith("account", "profile");
    await expect(field).toHaveValue("");
    await waitFor(() => expect(canvas.getByRole("heading", { level: 1, name: "Account" })).toBeVisible());
  },
};
/** A card whose content is its body (Account › My activity's log): a search on its section, title or note finds it and
 *  leads there; the body (which loads its own data) shows only in its section. */
export const SearchFindsBodyCard: Story = {
  args: {
    pages: PAGES.map((p) => (p.id !== "account" ? p : { ...p, sections: [...p.sections, { id: "activity", label: "My activity", icon: "history", groups: [{ id: "my-activity", title: "Recent changes", note: "Your latest changes, up to 50, in the Projects you’re in.", rows: [], body: <p>The activity log</p> }] }] })),
  },
  async play({ args, canvas, userEvent }) {
    await userEvent.type(canvas.getByRole("textbox", { name: "Search settings" }), "my activity");
    await expect(canvas.getByRole("status")).toHaveTextContent("1 setting match “my activity”");
    await expect(canvas.queryByText("The activity log")).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "Open Account › My activity" }));
    await expect(args.onNavigate).toHaveBeenCalledWith("account", "activity");
  },
};
export const SearchKeyboard: Story = {
  async play({ args, canvas, userEvent }) {
    const field = canvas.getByRole("textbox", { name: "Search settings" });
    // A subsection heading is searchable, but search results show only the cards.
    await userEvent.type(field, "this device");
    await expect(canvas.getByRole("heading", { level: 2, name: "Offline editing" })).toBeVisible();
    await expect(canvas.getByText("Install app")).toBeVisible();
    await expect(canvas.queryByRole("heading", { level: 2, name: "This device" })).toBeNull();
    await userEvent.clear(field);
    await userEvent.type(field, "zeppelin");
    await expect(canvas.getByText("No settings match “zeppelin”")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect(field).toHaveValue("");
    await userEvent.type(field, "time format{Enter}");
    await expect(args.onNavigate).toHaveBeenCalledWith("settings", "general");
  },
};
/** A link from elsewhere lands on a row (a project's sync card, from its Project settings): the section opens on it, lit for a moment. */
export const LandOnRow: Story = {
  args: { section: "storage", landOn: "install" },
  async play({ canvasElement }) {
    const row = canvasElement.querySelector<HTMLElement>('.td-settings-row[data-hit="true"]');
    await expect(row).toHaveTextContent(/^Install app/);
    // The light goes after a moment; the row stays where the scroll put it.
    await waitFor(() => expect(canvasElement.querySelector('.td-settings-row[data-hit="true"]')).toBeNull(), { timeout: 3000 });
  },
};
/** Folded rows (Account › Projects): one row per project, its label opens its details beneath it; the control stays beside it. Search shows every fold it matches open. */
export const Folds: Story = {
  args: { page: "account", section: "profile" },
  async play({ canvas, userEvent }) {
    const website = canvas.getByRole("button", { name: /^Website/ });
    await expect(website).toHaveAttribute("aria-expanded", "false");
    await expect(canvas.queryByText("Members and invites")).toBeNull();
    // The row's bin sits beside the fold, not in it: pressing it leaves the fold closed
    await userEvent.click(canvas.getByRole("button", { name: "Delete Website" }));
    await expect(website).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(website);
    await expect(website).toHaveAttribute("aria-expanded", "true");
    await expect(canvas.getByText("Members and invites")).toBeVisible();
    website.focus();
    await userEvent.keyboard("{Enter}");
    await expect(website).toHaveAttribute("aria-expanded", "false");
    // A detail row is searchable, and its Project shows open in the results
    await userEvent.type(canvas.getByRole("textbox", { name: "Search settings" }), "roles and invites");
    await expect(canvas.getByRole("button", { name: /^Website/ })).toHaveAttribute("aria-expanded", "true");
    await expect(canvas.getByText("Members and invites")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: /^Social Media/ })).toBeNull();
  },
};
/** A page without the nav (Import) uses the same canvas and cards. */
export const PageFrame: Story = {
  render: () => (
    <SettingsPageFrame title="Import" crumb="Bring in Markdown, Trello JSON or CSV">
      <SettingsCard group={{ id: "source", title: "Source", rows: [{ id: "file", label: "File", hint: "Markdown, JSON or CSV up to 5 MB", control: <Button icon="upload">Choose file…</Button> }] }} />
    </SettingsPageFrame>
  ),
};
