// Attachment links: a file or folder kept somewhere else (Google Drive, OneDrive, Dropbox, someone's own storage) and
// attached to an Item by its address. They live with the links an imported file gives an Item
// (items.sync_extra.attachments), so an Item has one list and every export carries them.
// todoi never fetches an address: all it says about a link is read from the address itself.
import { z } from "zod";

import { LIMITS } from "./limits";
import { addressText, docAttachmentSchema, MAX_ADDRESS_LENGTH, type DocAttachment } from "./projectDoc/model";

/** Links on one Item. An Item a file gave more keeps them; only adding past this is refused. */
export const MAX_LINKS_PER_ITEM = 50;
export const TOO_MANY_LINKS = `An Item can hold up to ${MAX_LINKS_PER_ITEM} links.`;

const oneLine = (max: number) => z.string().trim().max(max).regex(/^[^\r\n]*$/, "Use one line");
/** An Item's links as an update sends them: the whole list, in order. What a file said about a link travels with it. */
export const itemLinksSchema = z.array(docAttachmentSchema.extend({ label: oneLine(LIMITS.caption), url: oneLine(MAX_ADDRESS_LENGTH).min(1), image: z.boolean().default(false) })).max(500);

export type LinkSource = "drive" | "onedrive" | "dropbox" | "web";
export interface LinkInfo {
  source: LinkSource;
  /** Where it is, for the row's second line: "Google Sheets", "Dropbox", "cloud.example.com" */
  place: string;
  /** What it is called when nobody names it: "Google Drive file", "cloud.example.com" */
  kind: string;
  /** The file's name when the address holds one, else "" */
  name: string;
  /** The address to open */
  url: string;
}

const isHost = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

/** The file name at the end of a path ("Cabin-drawings.pdf"), or "" when it ends in something else (an id, "view"). */
function fileNameIn(path: string): string {
  try {
    const last = decodeURIComponent(path.split("/").findLast(Boolean) ?? "").replace(/\s+/g, " ").trim();
    return /[^.]\.(?=[a-z0-9]*[a-z])[a-z0-9]{2,5}$/i.test(last) ? last.slice(0, LIMITS.caption) : "";
  } catch {
    return "";
  }
}

/** What an http(s) address says by itself, or null when it isn't one. */
export function linkInfo(address: string): LinkInfo | null {
  let u: URL;
  try {
    u = new URL(addressText(address));
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol) || !u.hostname) return null;
  const host = u.hostname.replace(/^www\./, "");
  const url = u.href;
  const path = u.pathname;
  if (host === "docs.google.com") {
    const place = /^\/spreadsheets\//.test(path) ? "Google Sheets" : /^\/presentation\//.test(path) ? "Google Slides" : /^\/forms\//.test(path) ? "Google Forms" : "Google Docs";
    return { source: "drive", place, kind: `${place} file`, name: "", url };
  }
  if (host === "drive.google.com") return { source: "drive", place: "Google Drive", kind: `Google Drive ${path.includes("/folders/") ? "folder" : "file"}`, name: "", url };
  if (host === "1drv.ms" || host === "onedrive.live.com") return { source: "onedrive", place: "OneDrive", kind: "OneDrive file", name: "", url };
  if (isHost(host, "sharepoint.com")) return { source: "onedrive", place: "SharePoint", kind: "SharePoint file", name: fileNameIn(path), url };
  if (isHost(host, "dropbox.com")) return { source: "dropbox", place: "Dropbox", kind: `Dropbox ${/^\/(scl\/fo|sh)\//.test(path) ? "folder" : "file"}`, name: fileNameIn(path), url };
  return { source: "web", place: u.host.replace(/^www\./, ""), kind: u.host.replace(/^www\./, ""), name: fileNameIn(path), url };
}

/** What someone typed or pasted as a link: "drive.google.com/…" is given its https://. Null for anything but a web address. */
export function readTypedLink(typed: string): LinkInfo | null {
  const text = typed.trim();
  if (!text || /\s/.test(text)) return null;
  // "nas.local:5001/x" is a host and its port, not a scheme
  const schemed = /^[a-z][a-z0-9+.-]*:(?!\d+(?:[/?#]|$))/i.test(text);
  const info = linkInfo(schemed ? text : `https://${text}`);
  if (!info || info.url.length > MAX_ADDRESS_LENGTH) return null;
  // info@example.com is an email address, not a login for example.com
  if (!schemed && new URL(info.url).username) return null;
  // A bare word ("budget") is no address; written out with its scheme it may be a machine on the network
  return schemed || new URL(info.url).hostname.includes(".") ? info : null;
}

/** A link's name as its row shows it: the one it was given, else what its address says, else the address. */
export function linkName(link: Pick<DocAttachment, "label" | "url">): string {
  const info = linkInfo(link.url);
  return link.label.trim() || info?.name || info?.kind || link.url;
}
