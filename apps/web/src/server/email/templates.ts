// The account emails (copies of the rendered HTML are in ./samples): one neutral style for every recipient, tables
// for layout, every style inline, a hidden preheader and a <style> block that only adds dark mode, phone sizes and
// Outlook's font. Each render fills the variables (escaped) and returns the subject, the HTML and a plain-text part
// with the same copy in the same order. The sample values in ./samples reproduce those files byte for byte
// (templates.test.ts). The "T" mark sits on a Powder tile, centered over a white, rounded card. The card's message
// is set apart from its fine print, which sits in a tinted band: the ignore line and the fallback link. An invite
// names the role in a panel. Addresses are links in the text's own color, so Gmail doesn't turn them blue. On phones
// the button is full width. The footer links the server that sent the email. Pure: no environment, no I/O.
import type { MemberRole } from "../../shared/enums";
import { EMAIL_LINK_HOURS, linkSpan, LOGIN_LINK_MINUTES, RESET_LINK_MINUTES } from "../../shared/accountLinks";

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

/** Literal hex values: an email can't read the app's tokens. The system face first; Outlook's Word engine gets Arial from the <style> block. */
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
/** Headings and names */
const INK = "#111111";
/** Running text: a step softer than the heading, still 10:1 on white */
const BODY = "#3d3d42";
/** Captions, fine print and the footer: 5:1 on the canvas */
const DIM = "#6b6b70";
const TEXT_WIDTH = 78;

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ESCAPES[c]!);
/** Names and addresses are one line: no breaks smuggled into a subject or a sentence. */
export const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * Copy is trusted text; `v` marks a variable (escaped in HTML), `b` a bold variable, `a` a link (its address
 * follows it in the text part), `m` / `mb` an email address (plain or bold), `k` a variable kept on one line.
 */
type Piece = string | { v: string; bold?: boolean; href?: string; mail?: boolean; keep?: boolean };
const v = (value: string): Piece => ({ v: oneLine(value) });
const b = (value: string): Piece => ({ v: oneLine(value), bold: true });
const a = (label: string, href: string): Piece => ({ v: label, href });
const m = (value: string): Piece => ({ v: oneLine(value), mail: true });
const mb = (value: string): Piece => ({ v: oneLine(value), mail: true, bold: true });
const k = (value: string): Piece => ({ v: oneLine(value), keep: true });
/** The text color a run of pieces sits in, and its class for dark mode */
type Tone = "ink" | "body" | "dim";
const TONE_COLOR: Record<Tone, string> = { ink: INK, body: BODY, dim: DIM };
const LINK_STYLE = `color:${BODY};text-decoration:underline;`;
/** An address is a mailto link in its sentence's color: left bare, Gmail links it in bright blue, louder than the button. */
const mailPiece = (p: Exclude<Piece, string>, tone: Tone) => `<a class="${tone}" href="mailto:${escapeHtml(p.v)}" style="color:${TONE_COLOR[tone]};text-decoration:none;${p.bold ? "font-weight:bold;" : ""}">${escapeHtml(p.v)}</a>`;
const htmlPiece = (p: Exclude<Piece, string>, tone: Tone) => (p.href ? `<a class="link" href="${escapeHtml(p.href)}" style="${LINK_STYLE}">${escapeHtml(p.v)}</a>` : p.mail ? mailPiece(p, tone) : p.keep ? `<span style="white-space:nowrap;">${escapeHtml(p.v)}</span>` : p.bold ? `<b>${escapeHtml(p.v)}</b>` : escapeHtml(p.v));
const html = (pieces: Piece[], tone: Tone = "body") => pieces.map((p) => (typeof p === "string" ? p : htmlPiece(p, tone))).join("");
const plain = (pieces: Piece[]) => pieces.map((p) => (typeof p === "string" ? p : p.href ? `${p.v} (${p.href})` : p.v)).join("");

interface EmailContent {
  /** <title> and the subject line */
  subject: Piece[];
  preheader: Piece[];
  heading: Piece[];
  intro?: Piece[];
  /** A tinted box under the heading: a quiet label, a bold title and one dim sentence (the invite's role) */
  panel?: { label: string; title: Piece[]; body: Piece[] };
  /** Someone's own words; `by` puts their name under them, for an intro that doesn't already say whose they are */
  quote?: { message: string; by?: string };
  button: string;
  /** The plain-text line above the link ("Open the invitation:") */
  linkLead: string;
  url: string;
  /** When the link stops working; notification emails link to the item and leave it out */
  expiry?: Piece[];
  ignore: Piece[];
  /** Why the email came, before the line that links the server */
  footer: Piece[];
}

/**
 * The T tile of the Rounded favicon on Powder (public/favicon/rounded-light.v2.png), built in HTML so blocked images
 * don't hide it. The T is the favicons' mark at 28/64: an 11px bar 2px tall over a 3px stem
 * 12px tall, drawn as filled table cells so every client, Outlook included, shows the same letter. Decorative: the
 * word beside it says the name.
 */
const MARK_BG = "#a9c9ea";
const MARK_INK = "#0b1233";
const markCell = (width: number, height: number, fill?: string, span = 1) =>
  `<td${span > 1 ? ` colspan="${span}"` : ""} width="${width}" height="${height}"${fill ? ` bgcolor="${fill}"` : ""} style="width:${width}px;height:${height}px;${fill ? `background:${fill};` : ""}font-size:0;line-height:0;mso-line-height-rule:exactly;"></td>`;
const MARK_T = `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto;"><tr>${markCell(11, 2, MARK_INK, 3)}</tr><tr>${markCell(4, 12)}${markCell(3, 12, MARK_INK)}${markCell(4, 12)}</tr></table>`;
const CANVAS = "#f4f4f2";
const BAND = "#f9f9f7";
const LINE = "#e6e6e2";

const TABLE = `role="presentation" cellpadding="0" cellspacing="0" border="0"`;
/** Invisible filler after the preheader, so the inbox preview stops there instead of running on into "Todoi" and the heading. */
const PREHEADER_PAD = "&#847;&zwnj;&nbsp;".repeat(90);
/** A paragraph in one tone: its size/line-height and bottom margin */
const gap = (bottom: number) => (bottom ? `0 0 ${bottom}px` : "0");
const para = (tone: Tone, font: string, bottom: number, inner: string) => `<p class="${tone}" style="margin:${gap(bottom)};font:${font} ${FONT};color:${TONE_COLOR[tone]};mso-line-height-rule:exactly;">${inner}</p>`;

let appHome: string | null = null;
/** The server's own address (APP_URL), for the footer. Unset, as in tests, it is the site the email's link is on. */
export const setEmailHome = (url: string) => { appHome = url; };
const home = (link: string) => appHome ?? new URL(link).origin;

function renderHtml(c: EmailContent): string {
  const url = escapeHtml(c.url);
  const site = home(c.url);
  const panel = c.panel
    ? `<table ${TABLE} width="100%" style="margin:0 0 28px;"><tr><td class="panel" bgcolor="${BAND}" style="padding:16px 20px;background:${BAND};border:1px solid ${LINE};border-radius:10px;">${para("dim", "13px/18px", 4, escapeHtml(c.panel.label))}${para("ink", "bold 16px/24px", 2, html(c.panel.title, "ink"))}${para("dim", "14px/21px", 0, html(c.panel.body, "dim"))}</td></tr></table>`
    : "";
  const quote = c.quote
    ? `<table ${TABLE} width="100%" style="margin:0 0 28px;"><tr><td class="quote body" style="padding:2px 0 2px 16px;border-left:3px solid #d9d9d4;font:16px/26px ${FONT};color:${BODY};mso-line-height-rule:exactly;">&ldquo;${escapeHtml(oneLine(c.quote.message))}&rdquo;${c.quote.by ? `<br><span class="dim" style="font:14px/22px ${FONT};color:${DIM};">${escapeHtml(oneLine(c.quote.by))}</span>` : ""}</td></tr></table>`
    : "";
  const message = [
    `<h1 class="ink h1" style="margin:0 0 ${c.intro ? 12 : 20}px;font:bold 24px/32px ${FONT};color:${INK};letter-spacing:-0.2px;mso-line-height-rule:exactly;">${html(c.heading, "ink")}</h1>`,
    c.intro ? para("body", "16px/26px", c.panel || c.quote ? 20 : 28, html(c.intro)) : "",
    panel,
    quote,
    // On a phone the button spans the card (.btnt), so the thumb finds it.
    `<table ${TABLE} class="btnt" style="margin:${gap(c.expiry ? 14 : 0)};"><tr><td class="btn" align="center" bgcolor="${INK}" style="background:${INK};border-radius:8px;"><a href="${url}" style="display:block;padding:13px 28px;font:bold 15px/22px ${FONT};color:#ffffff;text-decoration:none;text-align:center;mso-line-height-rule:exactly;">${c.button}</a></td></tr></table>`,
    // The button's caption: dim and close under it, so the card reads heading, message, action.
    c.expiry ? para("dim", "13px/20px", 0, html(c.expiry, "dim")) : "",
  ].join("");
  // The fine print, in the card's tinted foot: what to do if this isn't for you, then the link for a button that won't open.
  const fine = [
    para("dim", "13px/20px", 12, html(c.ignore, "dim")),
    para("dim", "13px/20px", 0, `If the button doesn't work, copy this link into your browser:<br><a class="dim" href="${url}" style="color:${DIM};text-decoration:underline;word-break:break-all;">${url}</a>`),
  ].join("");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<meta name="format-detection" content="telephone=no,date=no,address=no,email=no">
<title>${html(c.subject)}</title>
<!--[if mso]><style>table,td,p,a,h1,span{font-family:Arial,sans-serif!important}</style><![endif]-->
<style>
a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important}
@media (prefers-color-scheme:dark){.bg{background:#161617!important}.card{background:#1f1f20!important;border-color:#333336!important}.band,.panel{background:#19191a!important;border-color:#333336!important}.ink{color:#f2f2f3!important}.body{color:#d4d4d8!important}.dim{color:#a3a3a9!important}.btn{background:#f2f2f3!important}.btn a{color:#161617!important}.link{color:#e4e4e7!important}.quote{border-color:#444448!important}}
@media (max-width:620px){.wrap{width:100%!important}.outer{padding:24px 12px!important}.pad{padding-left:24px!important;padding-right:24px!important}.top{padding-top:32px!important}.h1{font-size:22px!important;line-height:30px!important}.btnt{width:100%!important}}
</style>
</head>
<body class="bg" style="margin:0;padding:0;background:${CANVAS};-webkit-text-size-adjust:100%;text-size-adjust:100%;">
<span style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all;">${html(c.preheader)}${PREHEADER_PAD}</span>
<table ${TABLE} width="100%" class="bg" bgcolor="${CANVAS}" style="background:${CANVAS};">
<tr><td class="outer" align="center" style="padding:40px 16px;">
<table ${TABLE} width="560" class="wrap" style="width:560px;max-width:560px;">
<tr><td align="center" style="padding:0 0 24px;">
<table ${TABLE}><tr><td width="28" height="28" align="center" valign="middle" bgcolor="${MARK_BG}" style="width:28px;height:28px;background:${MARK_BG};border-radius:8px;font-size:0;line-height:0;">${MARK_T}</td><td class="ink" style="padding:0 0 0 9px;font:bold 20px/28px ${FONT};color:${INK};letter-spacing:-0.4px;mso-line-height-rule:exactly;">Todoi</td></tr></table>
</td></tr>
<tr><td class="card" bgcolor="#ffffff" style="background:#ffffff;border:1px solid ${LINE};border-radius:12px;">
<table ${TABLE} width="100%">
<tr><td class="pad top" style="padding:40px 40px 36px;word-break:break-word;">
${message}
</td></tr>
<tr><td class="pad band" bgcolor="${BAND}" style="padding:20px 40px 24px;background:${BAND};border-top:1px solid ${LINE};border-radius:0 0 11px 11px;word-break:break-word;">
${fine}
</td></tr>
</table>
</td></tr>
<tr><td class="pad" align="center" style="padding:24px 40px 0;text-align:center;">
${para("dim", "12px/18px", 8, html(c.footer, "dim"))}${para("dim", "12px/18px", 0, `<a class="link" href="${escapeHtml(site)}" style="${LINK_STYLE}">${escapeHtml(site.replace(/^https?:\/\//, ""))}</a>`)}
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;
}

/** Word-wrap one paragraph for the plain-text part; a word longer than the line (a URL) keeps its own line. */
export function wrapText(text: string, width = TEXT_WIDTH, indent = ""): string {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ").filter(Boolean)) {
    if (line && indent.length + line.length + 1 + word.length > width) {
      lines.push(indent + line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(indent + line);
  return lines.join("\n");
}

function renderText(c: EmailContent): string {
  const blocks = [
    wrapText(plain(c.heading)),
    ...(c.intro ? [wrapText(plain(c.intro))] : []),
    ...(c.panel ? [wrapText(`${c.panel.label}: ${plain(c.panel.title)}. ${plain(c.panel.body)}`)] : []),
    ...(c.quote ? [[wrapText(`"${oneLine(c.quote.message)}"`, TEXT_WIDTH, "    "), ...(c.quote.by ? [wrapText(oneLine(c.quote.by), TEXT_WIDTH, "    ")] : [])].join("\n")] : []),
    `${c.linkLead}\n${c.url}`,
    ...(c.expiry ? [wrapText(plain(c.expiry))] : []),
    wrapText(plain(c.ignore)),
    `--\n${wrapText(plain(c.footer))}\nTodoi - ${home(c.url)}`,
  ];
  return `${blocks.join("\n\n")}\n`;
}

function render(c: EmailContent): RenderedEmail {
  return { subject: plain(c.subject), html: renderHtml(c), text: renderText(c) };
}

const RESET_SPAN = linkSpan(RESET_LINK_MINUTES);
const EMAIL_SPAN = linkSpan(EMAIL_LINK_HOURS * 60);
const LOGIN_SPAN = linkSpan(LOGIN_LINK_MINUTES);

/** To the account address: the link opens the reset page. */
export function passwordResetEmail({ email, url }: { email: string; url: string }): RenderedEmail {
  return render({
    subject: ["Reset your Todoi password"],
    preheader: [`Use this link to set a new password. It works once and expires in ${RESET_SPAN}.`],
    heading: ["Reset your password"],
    intro: ["We got a request to reset the password for ", mb(email), "."],
    button: "Set a new password",
    linkLead: "Set a new password:",
    url,
    expiry: [`The link works once and expires in ${RESET_SPAN}.`],
    ignore: ["Didn't ask for this? Ignore this email. Your password stays the same."],
    footer: ["You got this email because someone asked to reset the password for this address."],
  });
}

/** To an account's address, asked for on the log-in page ("Email me a link instead"): the link logs in on whichever device opens it. */
export function loginLinkEmail({ email, url }: { email: string; url: string }): RenderedEmail {
  return render({
    subject: ["Your Todoi login link"],
    preheader: [`Log in to Todoi with one click. The link works once and expires in ${LOGIN_SPAN}.`],
    heading: ["Log in to Todoi"],
    intro: ["Use this link to log in as ", mb(email), ". No password needed."],
    button: "Log in",
    linkLead: "Your login link:",
    url,
    expiry: [`The link works once and expires in ${LOGIN_SPAN}.`],
    ignore: ["Didn't ask for this? Ignore this email. Nobody can log in without the link, and your password stays the same."],
    footer: ["You got this email because someone asked for a login link for this address."],
  });
}

/** To the address that signed up. */
export function verifyEmailEmail({ email, url }: { email: string; url: string }): RenderedEmail {
  return render({
    subject: ["Confirm your email for Todoi"],
    preheader: ["Confirm your address to finish setting up your Todoi account."],
    heading: ["Confirm your email"],
    intro: ["Confirm that ", mb(email), " is yours to finish setting up your Todoi account."],
    button: "Confirm email",
    linkLead: "Confirm your email:",
    url,
    expiry: [`The link expires in ${EMAIL_SPAN}.`],
    ignore: ["Didn't create a Todoi account? Ignore this email and no account is set up."],
    footer: ["You got this email because this address was used to sign up for Todoi."],
  });
}

/** To the NEW address; the old one keeps logging in until the link is opened. */
export function changeEmailEmail({ oldEmail, newEmail, url }: { oldEmail: string; newEmail: string; url: string }): RenderedEmail {
  return render({
    subject: ["Confirm your new email for Todoi"],
    preheader: ["Confirm that you want to log in to Todoi with this address."],
    heading: ["Confirm your new email"],
    intro: ["Confirm that you want to log in to Todoi with ", mb(newEmail), " instead of ", mb(oldEmail), "."],
    button: "Confirm new email",
    linkLead: "Confirm your new email:",
    url,
    expiry: ["Until you confirm, you log in with ", m(oldEmail), `. The link expires in ${EMAIL_SPAN}.`],
    ignore: ["Didn't ask for this? Ignore this email and nothing changes."],
    footer: ["You got this email because someone asked to use this address for a Todoi account."],
  });
}

/** Role names and what each lets the invited person do (one line, after "as an Editor:"). */
export const ROLE_MEANINGS: Record<MemberRole, { name: string; article: "a" | "an"; meaning: string }> = {
  owner: { name: "Owner", article: "an", meaning: "you decide who works in it and what happens to it" },
  admin: { name: "Admin", article: "an", meaning: "you can add and change Items, and manage members and settings" },
  editor: { name: "Editor", article: "an", meaning: "you can add and change Items" },
  viewer: { name: "Viewer", article: "a", meaning: "you can open everything but change nothing" },
};

/** "Dec 8, 2026": the day the invite stops working (UTC: the recipient's zone is unknown). */
export const inviteDate = (at: Date) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(at);

export interface InviteEmailInput {
  /** The invited address */
  email: string;
  inviterName: string;
  inviterEmail: string;
  projectName: string;
  role: MemberRole;
  /** The inviter's note; the quote row is left out without one */
  message?: string | null;
  url: string;
  expiresAt: Date;
}

/** A Project name up to this long never breaks across the heading's lines; a longer one has to. */
const KEEP_NAME = 24;

export function projectInviteEmail({ email, inviterName, inviterEmail, projectName, role, message, url, expiresAt }: InviteEmailInput): RenderedEmail {
  const r = ROLE_MEANINGS[role];
  return render({
    subject: [v(inviterName), " invited you to “", v(projectName), "” on Todoi"],
    preheader: ["Join the Project ", v(projectName), ` as ${r.article} ${r.name}.`],
    // The name in quotes, as in the subject: "invited you to To do" read as a verb. A short name keeps to one line.
    heading: [v(inviterName), " invited you to ", oneLine(projectName).length <= KEEP_NAME ? k(`“${projectName}”`) : v(`“${projectName}”`)],
    panel: { label: "Your role in the Project", title: [r.name], body: [`${r.meaning[0]!.toUpperCase()}${r.meaning.slice(1)}.`] },
    quote: message?.trim() ? { message, by: inviterName } : undefined,
    button: "Open invitation",
    linkLead: "Open the invitation:",
    url,
    expiry: ["The invitation is for ", m(email), " and expires on ", k(inviteDate(expiresAt)), "."],
    ignore: ["Don't know ", v(inviterName), "? Ignore this email. You won't be added to anything."],
    footer: ["You got this email because ", v(inviterName), " (", m(inviterEmail), ") invited this address to a Todoi Project."],
  });
}

export type NotificationKind = "assignment" | "mention" | "watch";

/** Each kind's switch under Settings › Notifications › Email notifications, as the recipient sees it named. */
const SWITCHES: Record<NotificationKind, string> = { assignment: "Assignments", mention: "Mentions", watch: "Comments" };

export interface NotificationEmailInput {
  kind: NotificationKind;
  actorName: string;
  /** The item's key ("NT-7"), when its project group issues them */
  itemKey?: string | null;
  itemTitle: string;
  projectName: string;
  /** The comment, for a mention or a comment on a watched item */
  excerpt?: string | null;
  /** The item, opened over its project */
  url: string;
  /** Settings › Notifications in the app, where the kind's switch is */
  settingsUrl: string;
}

const EXCERPT_CHARS = 400;
const excerptOf = (text: string) => {
  const line = oneLine(text);
  return line.length > EXCERPT_CHARS ? `${line.slice(0, EXCERPT_CHARS - 1).trimEnd()}…` : line;
};

const shortSubject = (text: string) => {
  const chars = Array.from(text);
  return chars.length > 150 ? chars.slice(0, 149).join("").trimEnd() + "…" : text;
};

/** The email copy of an Inbox notification, with a bounded subject and the full title in the body. */
export function notificationEmail({ kind, actorName, itemKey, itemTitle, projectName, excerpt, url, settingsUrl }: NotificationEmailInput): RenderedEmail {
  const item = itemKey ? `${itemKey}: ${itemTitle}` : itemTitle;
  // No name under the quote: the sentence above it ("Sam commented on …:") already says whose words they are.
  const quote = kind !== "assignment" && excerpt?.trim() ? { message: excerptOf(excerpt) } : undefined;
  const what: Record<NotificationKind, { subject: Piece[]; heading: Piece[]; intro: Piece[]; reason: string }> = {
    assignment: { subject: [v(actorName), " assigned ", v(itemKey ?? "an Item"), " to you: ", v(itemTitle)], heading: [v(actorName), " assigned you an Item"], intro: [v(actorName), " assigned ", b(item), " to you in ", v(projectName), "."], reason: "an Item in a Todoi Project was assigned to you" },
    mention: { subject: [v(actorName), " mentioned you on ", v(item)], heading: [v(actorName), " mentioned you"], intro: [v(actorName), " mentioned you in a Comment on ", b(item), " in ", v(projectName), quote ? ":" : "."], reason: "you were @mentioned in a Todoi Project" },
    watch: { subject: [v(actorName), " commented on ", v(item)], heading: [v(actorName), " commented on an Item you watch"], intro: [v(actorName), " commented on ", b(item), " in ", v(projectName), quote ? ":" : "."], reason: "you watch an Item in a Todoi Project" },
  };
  const w = what[kind];
  return render({
    subject: [v(shortSubject(plain(w.subject)))],
    preheader: quote ? [v(quote.message)] : ["Open ", v(item), " in ", v(projectName), "."],
    heading: w.heading,
    intro: w.intro,
    quote,
    button: "Open Item",
    linkLead: "Open the Item:",
    url,
    ignore: [`Don't want these emails? Turn off ${SWITCHES[kind]} under `, a("Settings › Notifications › Email notifications", settingsUrl), ". The Item is in your Todoi Inbox too."],
    footer: [`You got this email because ${w.reason} and your ${SWITCHES[kind]} emails are on.`],
  });
}
