import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor, within } from "storybook/test";

import { AttachmentList, DropOverlay, type AttachmentFile } from "./Attachments";

const svg = (fill: string) => "data:image/svg+xml;utf8," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="${fill}"/></svg>`);
const FILES: AttachmentFile[] = [
  { id: "f1", name: "hangar.png", mime: "image/png", src: svg("steelblue"), size: 482_000, meta: "Added Sep 12", isCover: true },
  { id: "f2", name: "quote-helicopters-europe.pdf", mime: "application/pdf", size: 248_000, meta: "Added Sep 14" },
  { id: "f3", name: "rotor-detail.png", mime: "image/png", src: svg("firebrick"), size: 1_310_000, meta: "Added Sep 15" },
  { id: "f4", name: "fleet-costs.xlsx", size: 32_400, meta: "Added Sep 20" },
];

const meta = {
  title: "Overlay/Attachments",
  component: AttachmentList,
  decorators: [(Story) => <div style={{ maxWidth: 520 }}><Story /></div>],
  args: {
    files: FILES,
    onAdd: fn(),
    onOpen: fn(),
    onDownload: fn(),
    onMakeCover: fn(),
    onRemoveCover: fn(),
    onRename: fn(),
    onDelete: fn(),
    onRetry: fn(),
    onDismiss: fn(),
    onLinkAction: fn(),
    onOfferLink: fn(),
  },
  parameters: { docs: { description: { component: "The item's files show a thumbnail, name, details and quick actions. Images offer Open and other files offer Download. The actions menu includes Download, cover controls, Rename and Delete. Uploads show progress with Cancel. Failed uploads show the reason with Retry and Remove. Images open the Lightbox. DropOverlay, useFileDrop and useFileDropTargets handle dropping files onto a panel or cards." } } },
} satisfies Meta<typeof AttachmentList>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Files: Story = {
  async play({ args, canvas, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: "Download quote-helicopters-europe.pdf" }));
    await expect(args.onDownload).toHaveBeenCalledWith("f2");
    await expect(canvas.queryByRole("button", { name: "Open quote-helicopters-europe.pdf" })).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "Open hangar.png" }));
    await expect(args.onOpen).toHaveBeenCalledWith("f1");
  },
};
export const RenameAndDelete: Story = {
  async play({ args, canvas, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("button", { name: "Actions for quote-helicopters-europe.pdf" }));
    await userEvent.click(await page.findByRole("menuitem", { name: "Rename" }));
    const field = await canvas.findByRole("textbox", { name: "File name" });
    await userEvent.clear(field);
    await userEvent.type(field, "signed-quote.exe{Enter}");
    await expect(await canvas.findByRole("alert")).toHaveTextContent("apps, installers and scripts aren't accepted");
    await expect(args.onRename).not.toHaveBeenCalled();
    await expect(canvas.getByText("quote-helicopters-europe.pdf")).toBeVisible();

    await userEvent.click(canvas.getByRole("button", { name: "Actions for quote-helicopters-europe.pdf" }));
    await userEvent.click(await page.findByRole("menuitem", { name: "Rename" }));
    const reopened = await canvas.findByRole("textbox", { name: "File name" });
    await userEvent.clear(reopened);
    await userEvent.type(reopened, "signed-quote.pdf{Enter}");
    await expect(args.onRename).toHaveBeenCalledWith("f2", "signed-quote.pdf");

    await userEvent.click(canvas.getByRole("button", { name: "Actions for fleet-costs.xlsx" }));
    await userEvent.click(await page.findByRole("menuitem", { name: "Delete" }));
    await expect(await canvas.findByText("Delete this file?")).toBeVisible();
    await expect(args.onDelete).not.toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Delete" }));
    await expect(args.onDelete).toHaveBeenCalledWith("f4");
  },
};
export const MakeCover: Story = {
  async play({ args, canvas, canvasElement, userEvent }) {
    await userEvent.click(canvas.getByRole("button", { name: "Actions for rotor-detail.png" }));
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByRole("menuitem", { name: "Make cover" }));
    await expect(args.onMakeCover).toHaveBeenCalledWith("f3");
    await waitFor(() => expect(page.queryByRole("menu")).not.toBeInTheDocument());
  },
};
/** Named like images, but todoi can't preview them: an AVIF (served as a download), a damaged PNG (the server found no
 * image in it) and an SVG the server couldn't draw. Each shows as a file with its extension and downloads. */
export const FilesThatAreNotPreviewed: Story = {
  args: {
    files: [
      { id: "s1", name: "photo.avif", mime: "image/avif", src: svg("seagreen"), url: svg("seagreen"), size: 2_100, meta: "Added Sep 21" },
      { id: "s2", name: "scan.png", mime: "image/png", src: svg("gray"), url: svg("gray"), noPreview: true, size: 9_000, meta: "Added Sep 22" },
      { id: "s3", name: "plan.svg", mime: "image/svg+xml", src: svg("gray"), url: svg("gray"), noPreview: true, size: 4_000, meta: "Added Sep 23" },
    ],
  },
  async play({ canvas, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    for (const name of ["photo.avif", "scan.png", "plan.svg"]) {
      await expect(canvas.queryByRole("button", { name: `Preview ${name}` })).not.toBeInTheDocument();
      await userEvent.click(canvas.getByRole("button", { name: `Actions for ${name}` }));
      const download = await page.findByRole("menuitem", { name: "Download" });
      await waitFor(() => expect(download).toBeVisible());
      await expect(page.queryByRole("menuitem", { name: "Make cover" })).not.toBeInTheDocument();
      await userEvent.keyboard("{Escape}");
      await waitFor(() => expect(page.queryByRole("menu")).not.toBeInTheDocument());
    }
    await expect(canvasElement.querySelector(".td-attachments-thumb.is-image")).toBeNull();
  },
};
/** An SVG shows as an image: the server draws it (its tile, the Lightbox and a cover show the drawing); Download gives the SVG. */
export const SvgImage: Story = {
  args: {
    files: [{ id: "v1", name: "logo.svg", mime: "image/svg+xml", src: svg("seagreen"), thumb: svg("seagreen"), url: svg("seagreen"), size: 2_100, meta: "Added Sep 21" }],
  },
  async play({ args, canvas, canvasElement, userEvent }) {
    await expect(canvas.getByRole("button", { name: "Preview logo.svg" })).toHaveClass("is-image");
    await userEvent.click(canvas.getByRole("button", { name: "Actions for logo.svg" }));
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(await page.findByRole("menuitem", { name: "Make cover" }));
    await expect(args.onMakeCover).toHaveBeenCalledWith("v1");
  },
};
export const Lightbox: Story = {
  async play({ canvas, canvasElement, userEvent }) {
    const thumb = canvas.getByRole("button", { name: "Preview hangar.png" });
    await userEvent.click(thumb);
    const page = within(canvasElement.ownerDocument.body);
    const dialog = await page.findByRole("dialog", { name: "hangar.png" });
    await expect(dialog).toBeVisible();
    await waitFor(() => expect(dialog).toContainElement(canvasElement.ownerDocument.activeElement as HTMLElement));
    await expect(page.getByText("1 / 2")).toBeVisible();
    await userEvent.keyboard("{ArrowRight}");
    await expect(await page.findByRole("dialog", { name: "rotor-detail.png" })).toBeVisible();
    // Focus stays inside while tabbing past the last control.
    for (let i = 0; i < 4; i++) await userEvent.tab();
    await expect(page.getByRole("dialog")).toContainElement(canvasElement.ownerDocument.activeElement as HTMLElement);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(page.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(thumb).toHaveFocus());
  },
};
export const Uploading: Story = {
  args: { files: [{ id: "u1", name: "delivery-checklist.pdf", mime: "application/pdf", size: 2_400_000, progress: 42 }, FILES[1]!] },
  async play({ args, canvas, userEvent }) {
    await expect(canvas.getByRole("progressbar", { name: "Uploading delivery-checklist.pdf" })).toHaveAttribute("aria-valuenow", "42");
    await userEvent.click(canvas.getByRole("button", { name: "Cancel uploading delivery-checklist.pdf" }));
    await expect(args.onDismiss).toHaveBeenCalledWith("u1");
  },
};
export const FailedUpload: Story = {
  args: { files: [{ id: "u2", name: "flight-manual.pdf", size: 64_000_000, error: "Larger than 2 MB, the most a file can be in a guest workspace.", retriable: false, offerLink: true }, { id: "u3", name: "rotor-video.mp4", size: 8_000_000, error: "The connection dropped", retriable: true }] },
  async play({ args, canvas, userEvent }) {
    await expect(canvas.getAllByRole("alert")).toHaveLength(2);
    await userEvent.click(canvas.getByRole("button", { name: "Retry" }));
    await expect(args.onRetry).toHaveBeenCalledWith("u3");
    const offer = canvas.getByRole("button", { name: "Attach a link to flight-manual.pdf" });
    await userEvent.click(offer);
    await expect(args.onOfferLink).toHaveBeenCalledWith(expect.objectContaining({ id: "u2" }), offer);
    await expect(canvas.queryByRole("button", { name: "Attach a link to rotor-video.mp4" })).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "Remove flight-manual.pdf" }));
    await expect(args.onDismiss).toHaveBeenCalledWith("u2");
  },
};
export const DropTarget: Story = {
  render: (args) => <div style={{ position: "relative", minHeight: 220 }}><AttachmentList {...args} /><DropOverlay active hint="Images can become the cover" /></div>,
};

/** Links to files kept elsewhere, in the same list as the files: the name opens the address in a new tab. A path into a
 * synced repository is only shown. */
export const Links: Story = {
  args: {
    files: FILES.slice(1, 2),
    links: [
      { label: "Rotor inspection video.mp4", url: "https://drive.google.com/file/d/1sampleA7/view" },
      { label: "Parts budget 2027.xlsx", url: "https://1drv.ms/x/s!sampleB2" },
      { label: "", url: "https://www.dropbox.com/scl/fi/sample/Cabin-drawings.pdf?rlkey=sample" },
      { label: "Flight test photos", url: "https://cloud.example.com/s/sampleC9" },
      { label: "Mood board", url: "todo/files/mood-board.jpg" },
    ],
  },
  async play({ args, canvas, canvasElement, userEvent }) {
    const page = within(canvasElement.ownerDocument.body);
    const video = canvas.getByRole("link", { name: "Rotor inspection video.mp4" });
    await expect(video).toHaveAttribute("target", "_blank");
    await expect(video).toHaveAttribute("rel", "noopener noreferrer");
    await expect(canvas.getByRole("link", { name: "Cabin-drawings.pdf" })).toBeVisible();
    await expect(canvas.queryByRole("link", { name: "Mood board" })).not.toBeInTheDocument();
    await expect(canvas.getByText("todo/files/mood-board.jpg")).toBeVisible();

    const actions = canvas.getByRole("button", { name: "Actions for Flight test photos" });
    await userEvent.click(actions);
    await userEvent.click(await page.findByRole("menuitem", { name: "Rename" }));
    await userEvent.type(await canvas.findByRole("textbox", { name: "Link name" }), "Photos{Escape}");
    await expect(args.onLinkAction).not.toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("button", { name: "Actions for Flight test photos" }));
    await userEvent.click(await page.findByRole("menuitem", { name: "Rename" }));
    const field = await canvas.findByRole("textbox", { name: "Link name" });
    await userEvent.clear(field);
    await userEvent.type(field, "Photos{Enter}");
    await expect(args.onLinkAction).toHaveBeenCalledOnce();
    await expect(args.onLinkAction).toHaveBeenCalledWith(3, "rename", "Photos");
    await userEvent.click(canvas.getByRole("button", { name: "Actions for Mood board" }));
    await expect(page.queryByRole("menuitem", { name: "Copy link" })).not.toBeInTheDocument();
    await userEvent.click(await page.findByRole("menuitem", { name: "Remove link" }));
    await expect(args.onLinkAction).toHaveBeenLastCalledWith(4, "remove", undefined);
  },
};
