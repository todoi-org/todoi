// Attachment upload limits, shared so the client can refuse a file before sending it. They depend on whose upload
// it is: a guest workspace, or an account. The API enforces them (services/attachments.ts),
// and so does every other way a file becomes an attachment (restoring an export).
import type { AccountTier } from "./enums";

export const MB = 1024 * 1024;

export interface UploadLimits {
  /** Largest single file */
  maxFileBytes: number;
  /** Stored attachment bytes per uploader */
  quotaBytes: number;
}
export const UPLOAD_LIMITS: Readonly<Record<AccountTier, UploadLimits>> = {
  // Signing up never means getting less
  guest: { maxFileBytes: 2 * MB, quotaBytes: 4 * MB },
  account: { maxFileBytes: 10 * MB, quotaBytes: 200 * MB },
};

/** The largest file anyone may attach: what bounds a request before anyone's limits are known */
export const MAX_ATTACHMENT_BYTES = Math.max(...Object.values(UPLOAD_LIMITS).map((l) => l.maxFileBytes));
/** Files in one upload request (the app sends one file per request) */
export const MAX_FILES_PER_UPLOAD = 10;
/** Whole multipart request: one maximum-size file plus form overhead, so a request is bounded before parsing */
export const MAX_UPLOAD_REQUEST_BYTES = MAX_ATTACHMENT_BYTES + MB;

/** "5 MB", "500 MB", "1.5 GB" */
export const formatLimit = (bytes: number) => (bytes >= 1024 * MB ? `${+(bytes / 1024 / MB).toFixed(1)} GB` : `${+(bytes / MB).toFixed(1)} MB`);

export const tooLargeMessage = (name: string, tier: AccountTier) => `${name} is larger than ${formatLimit(UPLOAD_LIMITS[tier].maxFileBytes)}`;
/** Where a tier's file limit applies, as the end of a sentence */
const LIMIT_WHERE: Readonly<Record<AccountTier, string>> = { guest: " in a guest workspace", account: "" };
/**
 * Said under a file's own name (its row in Attachments), so it doesn't repeat it, and says whose limit it is: "Larger than 2 MB, the most a file can be in a guest workspace." Without a tier, the largest anyone may attach.
 */
export const fileLimitMessage = (tier?: AccountTier) =>
  `Larger than ${formatLimit(tier ? UPLOAD_LIMITS[tier].maxFileBytes : MAX_ATTACHMENT_BYTES)}, the most a file can be${tier ? LIMIT_WHERE[tier] : ""}.`;
/** Without a confirmed account: the part of the server's room they share is used up (shared/r2Budget.ts › GUEST_SHARE) */
export const GUESTS_FULL = {
  guest: "Uploads without an account are paused right now. Create an account to upload, or attach a link instead.",
  unconfirmed: "Uploads are paused for accounts without a confirmed email address. Confirm yours to upload, or attach a link instead.",
} as const;
export const quotaMessage = (tier: AccountTier) => `${tier === "guest" ? "Guest workspaces" : "Your account"} can store up to ${formatLimit(UPLOAD_LIMITS[tier].quotaBytes)} of attachments.`;

/**
 * The image type a file's first bytes say it is (16 suffice): PNG, JPEG, GIF or WebP, the raster formats todoi serves as
 * images (an attachment's preview, a cover, an avatar), or null for anything else. The bytes decide, never the name or the
 * type the uploader's browser gave, so the server serves bytes by it and the client knows a cover will show. An SVG
 * shows as an image too, but is never served as one (svgImage).
 */
export function previewType(bytes: Uint8Array): string | null {
  const startsWith = (signature: number[], offset = 0) => signature.every((byte, index) => bytes[offset + index] === byte);
  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith([0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith([0x47, 0x49, 0x46, 0x38]) && (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61) return "image/gif";
  if (startsWith([0x52, 0x49, 0x46, 0x46]) && startsWith([0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  return null;
}

/** The first bytes that tell what a file is: enough for previewType, and for the declaration, comments and doctype an SVG may start with. */
export const SNIFF_BYTES = 4096;

/**
 * Whether a file's first bytes (SNIFF_BYTES) are an SVG: after a byte order mark, an XML declaration, comments,
 * processing instructions and a doctype, its first element is `<svg>`. The bytes decide, as for previewType. An SVG can
 * run script when a browser opens it, so it is never served as itself: the server draws it as a WebP
 * (services/svgDrawing.ts) and shows that as its thumbnail, its cover and its full-size view; Download gives the file.
 */
export function svgImage(bytes: Uint8Array): boolean {
  // A cut-off character at the end decodes as U+FFFD, past anything read here; the byte order mark is dropped.
  return svgRootAt(new TextDecoder().decode(bytes.subarray(0, SNIFF_BYTES))) >= 0;
}

/**
 * Where an SVG's root `<svg` starts in its text (svgImage), or -1 when its first element is anything else. The text may
 * be its bytes read one character each (latin1), so that the index is a byte offset: what comes before the root is ASCII.
 */
export function svgRootAt(text: string): number {
  let at = text.startsWith("\uFEFF") ? 1 : text.startsWith("\u00EF\u00BB\u00BF") ? 3 : 0;
  const skipPast = (end: string) => {
    const found = text.indexOf(end, at);
    at = found < 0 ? text.length : found + end.length;
    return found >= 0;
  };
  for (;;) {
    while (at < text.length && " \t\r\n".includes(text[at]!)) at++;
    if (text.startsWith("<?", at)) {
      if (!skipPast("?>")) return -1;
    } else if (text.startsWith("<!--", at)) {
      if (!skipPast("-->")) return -1;
    } else if (text.slice(at, at + 9).toUpperCase() === "<!DOCTYPE") {
      // Up to its closing ">", past quoted ids and an internal subset ([…]) that may hold ">" of its own
      let quote = "", subset = false;
      for (at += 9; at < text.length; at++) {
        const c = text[at]!;
        if (quote) quote = c === quote ? "" : quote;
        else if (c === '"' || c === "'") quote = c;
        else if (c === "[" || c === "]") subset = c === "[";
        else if (c === ">" && !subset) break;
      }
      if (at++ >= text.length) return -1;
    } else return /^<svg[\s/>]/.test(text.slice(at, at + 5)) ? at : -1;
  }
}

/** Whether todoi shows a file as an image, by its first bytes (SNIFF_BYTES): a raster it serves (previewType) or an SVG it draws (svgImage). One a cover can be. */
export const showsAsImage = (bytes: Uint8Array) => previewType(bytes) !== null || svgImage(bytes);

/**
 * Extensions of files a computer runs when they are opened: programs, installers, disk images, shortcuts and scripts
 * for Windows, macOS, Linux and Android. Gmail's list of blocked attachments, plus Windows shortcuts,
 * registry and settings files Outlook also blocks, and the macOS and Linux installers and launchers. .js and .vbs are there because Windows runs them on a double click. Not shell, Python or other source
 * files: those open in an editor, and a Project's repository may hold them.
 */
const BLOCKED_EXTENSIONS: ReadonlySet<string> = new Set(
  (
    "ade adp apk appx appxbundle bat cab chm cmd com cpl diagcab diagcfg diagpack dll dmg ex ex_ exe hta img ins iso isp jar jnlp js jse lib lnk mde msc msi msix msixbundle msp mst nsh pif ps1 scr sct shb sys vb vbe vbs vhd vxd wsc wsf wsh xll" +
    " application appref-ms gadget inf library-ms msh ps1xml psm1 reg scf search-ms settingcontent-ms url vhdx wsb xbap" +
    " app appimage command deb desktop mpkg pkg rpm terminal workflow"
  ).split(" "),
);

/** The extension a name ends in, as Windows reads it: trailing dots and spaces dropped ("setup.EXE. " → "exe"). */
const extensionOf = (name: string) => /\.([^.\\/]+)$/.exec(name.toLowerCase().replace(/[.\s]+$/, ""))?.[1] ?? "";

/** Whether a name is one of an app, installer or script (BLOCKED_EXTENSIONS): its file can't be attached, or renamed to it. */
export const blockedName = (name: string) => BLOCKED_EXTENSIONS.has(extensionOf(name));

export const MAX_ATTACHMENT_NAME_LENGTH = 200;
export const safeAttachmentName = (name: string) => name.replace(/[\\/]/g, "_").slice(0, MAX_ATTACHMENT_NAME_LENGTH) || "file";
/** A name can end in a blocked extension after it is normalized or shortened for storage. */
export const blockedAttachmentName = (name: string) => blockedName(name) || blockedName(safeAttachmentName(name));
export const blockedRenameMessage = (name: string) => `A file can't be renamed to ${name}: apps, installers and scripts aren't accepted`;

/**
 * Whether bytes are a native program, whatever the file is called: a Windows program (MZ with a PE header), a Linux one
 * (ELF) or a macOS one (Mach-O, also universal). The server checks every stored file.
 */
export function executableBytes(bytes: Uint8Array): boolean {
  const at = (offset: number, signature: number[]) => signature.every((byte, index) => bytes[offset + index] === byte);
  if (at(0, [0x7f, 0x45, 0x4c, 0x46])) return true;
  if ([[0xfe, 0xed, 0xfa, 0xce], [0xfe, 0xed, 0xfa, 0xcf], [0xce, 0xfa, 0xed, 0xfe], [0xcf, 0xfa, 0xed, 0xfe]].some((s) => at(0, s))) return true;
  // A universal binary counts its architectures where a Java class (same signature) has its version, 45 or more: as `file` tells them.
  if (at(0, [0xca, 0xfe, 0xba, 0xbe]) && bytes.length >= 8) return ((bytes[4]! << 24) | (bytes[5]! << 16) | (bytes[6]! << 8) | bytes[7]!) >>> 0 < 20;
  if (!at(0, [0x4d, 0x5a]) || bytes.length < 0x40) return false;
  const pe = (bytes[0x3c]! | (bytes[0x3d]! << 8) | (bytes[0x3e]! << 16)) + bytes[0x3f]! * 0x1000000;
  return at(pe, [0x50, 0x45, 0x00, 0x00]);
}

/** Why a file can't be attached, after its name ("setup.exe can't be attached: …") */
export const blockedMessage = (name: string) => `${name} can't be attached: apps, installers and scripts aren't accepted`;
/** Said under a file's own name (its row in Attachments), as fileLimitMessage is */
export const BLOCKED_FILE_MESSAGE = "Apps, installers and scripts can't be attached.";

/**
 * What a cover or an attachment tile draws while its image loads (server: services/thumbnails.ts): the image's ThumbHash
 * (shared/thumbhash.ts, base64) and its size in pixels as it shows, for the space it takes before it arrives. With them,
 * where its subject is, for the places that show a crop of it.
 */
export interface ImagePreview {
  thumbhash: string;
  width: number;
  height: number;
  /** Where the image's subject is (shared/focus.ts, "x,y" in percentages), for a crop of it: a board card's cover. Missing until it is looked for; "" for none. */
  focus?: string | null;
}
