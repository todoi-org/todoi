import { describe, expect, it } from "vitest";

import { linkInfo, linkName, readTypedLink } from "./attachmentLinks";

const read = (address: string) => {
  const info = readTypedLink(address);
  return info && [info.source, info.place, info.kind, info.name];
};

describe("what a link's address says", () => {
  it.each([
    ["https://drive.google.com/file/d/1a/view", ["drive", "Google Drive", "Google Drive file", ""]],
    ["https://drive.google.com/drive/u/0/folders/1a", ["drive", "Google Drive", "Google Drive folder", ""]],
    ["https://docs.google.com/spreadsheets/d/1a/edit#gid=0", ["drive", "Google Sheets", "Google Sheets file", ""]],
    ["https://docs.google.com/document/d/1a/edit", ["drive", "Google Docs", "Google Docs file", ""]],
    ["https://1drv.ms/x/s!Ab", ["onedrive", "OneDrive", "OneDrive file", ""]],
    ["https://acme.sharepoint.com/sites/team/Plan%20B.docx?web=1", ["onedrive", "SharePoint", "SharePoint file", "Plan B.docx"]],
    ["https://www.dropbox.com/scl/fi/x/Cabin-drawings.pdf?rlkey=1", ["dropbox", "Dropbox", "Dropbox file", "Cabin-drawings.pdf"]],
    ["https://www.dropbox.com/scl/fo/x/h?rlkey=1", ["dropbox", "Dropbox", "Dropbox folder", ""]],
    ["https://cloud.example.com/s/abc", ["web", "cloud.example.com", "cloud.example.com", ""]],
    ["http://nas.local:5001/share/v1.2", ["web", "nas.local:5001", "nas.local:5001", ""]],
    ["https://example.com/files/100%.pdf", ["web", "example.com", "example.com", ""]],
  ])("%s", (address, says) => expect(read(address)).toEqual(says));

  it("isn't fooled by a look-alike host", () => {
    expect(read("https://drive.google.com.example.com/file/d/1")![0]).toBe("web");
    expect(read("https://notdropbox.com/a.pdf")![0]).toBe("web");
  });
});

describe("a typed link", () => {
  it("gets its https:// when that is left out", () => {
    expect(readTypedLink("  dropbox.com/s/1/a.pdf ")?.url).toBe("https://dropbox.com/s/1/a.pdf");
    expect(readTypedLink("nas.local:5001/x")?.url).toBe("https://nas.local:5001/x");
    expect(readTypedLink("http://nas/x")?.url).toBe("http://nas/x");
  });
  it.each(["", "budget", "two words.com", "javascript:alert(1)", "data:text/html,x", "file:///etc/hosts", "mailto:info@todoi.org", "info@todoi.org", "https://", `https://example.com/${"a".repeat(2000)}`])("refuses %s", (typed) => expect(readTypedLink(typed)).toBeNull());
});

describe("a link's name", () => {
  it("is its own, else what the address says, else the address", () => {
    expect(linkName({ label: " Budget ", url: "https://1drv.ms/x" })).toBe("Budget");
    expect(linkName({ label: "", url: "https://dropbox.com/s/1/a.pdf" })).toBe("a.pdf");
    expect(linkName({ label: "", url: "https://1drv.ms/x" })).toBe("OneDrive file");
    expect(linkName({ label: "", url: "todo/files/a.png" })).toBe("todo/files/a.png");
    expect(linkInfo("todo/files/a.png")).toBeNull();
  });
});
