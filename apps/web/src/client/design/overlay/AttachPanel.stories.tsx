import type { Meta, StoryObj } from "@storybook/react-vite";
import { useRef } from "react";
import { expect, fn, waitFor, within } from "storybook/test";

import { Button } from "../core/Button";
import { usePopover } from "../core/Popover";
import { AttachPanel, LINK_REFUSED, type AttachPanelProps } from "./AttachPanel";

function Demo(args: Partial<AttachPanelProps>) {
  const pop = usePopover();
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <div style={{ display: "flex", justifyContent: "flex-end", maxWidth: 520, minHeight: 320 }}>
      <Button ref={anchor} aria-haspopup="dialog" onClick={pop.toggle}>
        Add
      </Button>
      <AttachPanel onAttach={() => undefined} {...args} anchorRef={anchor} open={pop.open} onOpenChange={pop.setOpen} finalFocus={() => anchor.current} />
    </div>
  );
}

const meta = {
  title: "Overlay/AttachPanel",
  component: AttachPanel,
  args: { onAttach: fn(), onUpload: fn(), uploadHint: "Up to 2 MB each" } as unknown as AttachPanelProps,
  render: (args) => <Demo {...args} />,
  parameters: { docs: { description: { component: "What Add opens in an Item's Attachments. The link field has focus, so pasting and Enter attaches a file kept in Google Drive, OneDrive, Dropbox or anywhere else on the web; the panel says which service it recognised and takes a name. Upload files opens the file picker. After a file that was too large it starts with that file's name and has no upload." } } },
} satisfies Meta<typeof AttachPanel>;
export default meta;
type Story = StoryObj<typeof meta>;

export const PasteAndEnter: Story = {
  async play({ args, canvas, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    const add = canvas.getByRole("button", { name: "Add" });
    await userEvent.click(add);
    const link = await page.findByRole("textbox", { name: "Link" });
    await waitFor(() => expect(link).toHaveFocus());
    await expect(page.getByRole("button", { name: "Attach link" })).toBeDisabled();
    await userEvent.type(link, "javascript:alert(1){Enter}");
    await expect(await page.findByRole("alert")).toHaveTextContent(LINK_REFUSED);
    await expect(link).toHaveAttribute("aria-invalid", "true");
    await expect(args.onAttach).not.toHaveBeenCalled();
    await userEvent.clear(link);
    await userEvent.type(link, "https://drive.google.com/file/d/1sampleA7/view");
    await expect(page.getByText("Google Drive file")).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Name" })).toHaveAttribute("placeholder", "Google Drive file");
    // Tab goes round inside: past Upload files it is back in the link
    for (let i = 0; i < 4; i++) await userEvent.tab();
    await expect(link).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect(args.onAttach).toHaveBeenCalledWith({ label: "Google Drive file", url: "https://drive.google.com/file/d/1sampleA7/view" });
    await waitFor(() => expect(page.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(add).toHaveFocus());
  },
};
export const NamedAndRefused: Story = {
  args: { onAttach: fn(() => "This link is already on the Item.") },
  async play({ args, canvas, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: "Add" }));
    await userEvent.type(await page.findByRole("textbox", { name: "Link" }), "1drv.ms/x/s!sampleB2");
    await userEvent.type(page.getByRole("textbox", { name: "Name" }), "Parts budget 2027.xlsx");
    await userEvent.click(page.getByRole("button", { name: "Attach link" }));
    await expect(args.onAttach).toHaveBeenCalledWith({ label: "Parts budget 2027.xlsx", url: "https://1drv.ms/x/s!sampleB2" });
    await expect(await page.findByRole("alert")).toHaveTextContent("This link is already on the Item.");
    await expect(page.getByRole("dialog")).toBeVisible();
  },
};
export const Upload: Story = {
  async play({ args, canvas, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: "Add" }));
    await userEvent.click(await page.findByRole("button", { name: "Upload files" }));
    await expect(args.onUpload).toHaveBeenCalledOnce();
    await waitFor(() => expect(page.queryByRole("dialog")).not.toBeInTheDocument());
  },
};
export const InsteadOfALargeFile: Story = {
  args: { name: "Rotor inspection video.mp4", onUpload: undefined },
  async play({ canvas, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: "Add" }));
    await expect(await page.findByRole("textbox", { name: "Name" })).toHaveValue("Rotor inspection video.mp4");
    await expect(page.queryByRole("button", { name: "Upload files" })).not.toBeInTheDocument();
  },
};
