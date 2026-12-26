// How an email leaves: through the service this server is set up for (emailTransport: Resend, SMTP2GO or a mail server over
// SMTP, and in development only when EMAIL_SEND names it) if the address can exist; otherwise a development transport that
// writes the message to a folder (.html, .txt and a .json of its headers, attachments beside them) and logs one line, so
// links can be opened locally and by the e2e tests.
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { nanoid } from "nanoid";

import { resend } from "./resend";
import { SERVICE_NAMES, type EmailService, type OutgoingEmail, type ServiceName } from "./service";
import { smtp, smtpServer, type SmtpConfig } from "./smtp";
import { smtp2go, type Smtp2goConfig } from "./smtp2go";

export { EmailNotSent, type EmailAttachment, type OutgoingEmail } from "./service";

export interface MailerConfig extends SmtpConfig, Smtp2goConfig {
  /** NODE_ENV isn't production: nothing is sent unless EMAIL_SEND names the service */
  DEV: boolean;
  /** The service to send through (config.ts) */
  EMAIL_SEND?: ServiceName;
  RESEND_API_KEY?: string;
  EMAIL_FROM: string;
  /** Reply-To header, so replies to the no-reply sender reach a person */
  EMAIL_REPLY_TO?: string;
  EMAIL_DIR: string;
}
export type SendEmail = (email: OutgoingEmail) => Promise<void>;
type Settings = Omit<MailerConfig, "EMAIL_FROM" | "EMAIL_REPLY_TO" | "EMAIL_DIR">;

/** The services. `needs` is the setting that sets one up. */
const SERVICES = {
  resend: { needs: "RESEND_API_KEY", label: () => "Resend", create: (c: Settings, post?: typeof fetch): EmailService => resend(c.RESEND_API_KEY!, post) },
  smtp2go: { needs: "SMTP2GO_API_KEY", label: () => "SMTP2GO", create: (c: Settings, post?: typeof fetch): EmailService => smtp2go(c, post) },
  smtp: { needs: "SMTP_HOST", label: (c: Settings) => `SMTP (${smtpServer(c).host}:${smtpServer(c).port})`, create: (c: Settings): EmailService => smtp(c) },
} as const satisfies Record<ServiceName, unknown>;
const and = new Intl.ListFormat("en-GB");

/**
 * Addresses nobody can own (RFC 2606 and 6761: .test, .example, .invalid, .localhost, example.com/.net/.org), as the tests
 * sign up with. They are never handed to a mail service, whatever the settings: a test run against an API holding a live
 * key would otherwise use up the day's quota on mail nobody can receive.
 */
const RESERVED = /(\.(test|example|invalid|localhost)|[@.]example\.(com|net|org))$/i;

/**
 * Which service emails go through, and why none when they aren't sent (logged with each written email, at start and shown in
 * /admin's Outbox). Production sends whenever one is set up. Development also needs EMAIL_SEND to name it: a `.env` that holds
 * a live key would otherwise have every local API and browser-test run started from it send real mail.
 */
export function emailTransport(config: Settings): { sending: true; service: ServiceName; label: string } | { sending: false; reason: string } {
  const ready = SERVICE_NAMES.filter((name) => config[SERVICES[name].needs]);
  const service = config.EMAIL_SEND ?? ready[0];
  if (!service) return { sending: false, reason: `${and.format(SERVICE_NAMES.map((name) => SERVICES[name].needs))} are unset` };
  if (!ready.includes(service)) return { sending: false, reason: `${SERVICES[service].needs} is unset` };
  if (config.DEV && !config.EMAIL_SEND) return { sending: false, reason: `development sends only with EMAIL_SEND=${service}` };
  return { sending: true, service, label: SERVICES[service].label(config) };
}

/** "2026-11-25T10-12-03-120Z-reset-your-todoi-password-x1y2z3": sortable, readable, never clashing. */
const fileStem = (subject: string, at: Date) => `${at.toISOString().replace(/[:.]/g, "-")}-${subject.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48)}-${nanoid(6)}`;

export function createMailer(config: MailerConfig, deps: { fetch?: typeof fetch; log?: (line: string) => void; now?: () => Date } = {}): SendEmail {
  const log = deps.log ?? ((line: string) => console.info(line));
  const now = deps.now ?? (() => new Date());
  const write = async ({ to, subject, html, text, replyTo, attachments = [] }: OutgoingEmail, why: string) => {
    const at = now();
    const stem = join(config.EMAIL_DIR, fileStem(subject, at));
    await mkdir(config.EMAIL_DIR, { recursive: true });
    await Promise.all([
      writeFile(`${stem}.html`, html),
      writeFile(`${stem}.txt`, text),
      writeFile(`${stem}.json`, `${JSON.stringify({ from: config.EMAIL_FROM, replyTo: replyTo ?? config.EMAIL_REPLY_TO, to, subject, date: at.toISOString(), ...(attachments.length ? { attachments: attachments.map((a) => a.filename) } : {}) }, null, 2)}\n`),
      ...attachments.map((a) => writeFile(`${stem}.${a.filename}`, a.content)),
    ]);
    log(`Email to ${to} · ${subject} → ${stem}.html (${why}, so it was not sent)`);
  };
  const transport = emailTransport(config);
  if (!transport.sending) return (email) => write(email, transport.reason);
  const send = SERVICES[transport.service].create(config, deps.fetch);
  return async (email) => {
    if (RESERVED.test(email.to)) return write(email, "the address can never receive mail");
    const id = await send({ ...email, from: config.EMAIL_FROM, replyTo: email.replyTo ?? config.EMAIL_REPLY_TO });
    // The service's id for every send, so a "never arrived" is one grep away from its delivery log.
    // Without the subject: it can hold an Item's title, and the service's own log has it under this id.
    log(`Email to ${email.to} → ${transport.label} ${id ?? "(no id)"}`);
  };
}

export interface WrittenEmail {
  to: string;
  subject: string;
  date: string;
  /** The first link into the app in the text part (confirm, reset, invite, the item), if any */
  link: string | null;
}

/**
 * The newest emails the development transport wrote to `dir`, for the operator console's outbox: while
 * the server doesn't send (emailTransport) an operator hands a tester the confirmation, reset or invite link by hand.
 */
export async function writtenEmails(dir: string, appUrl: string, limit = 30): Promise<WrittenEmail[]> {
  const names = (await readdir(dir).catch(() => [] as string[])).filter((n) => n.endsWith(".json")).sort().reverse().slice(0, limit);
  const origin = appUrl.replace(/\/$/, "");
  return Promise.all(
    names.map(async (name) => {
      const stem = join(dir, name.slice(0, -".json".length));
      const head = JSON.parse(await readFile(`${stem}.json`, "utf8")) as { to: string; subject: string; date: string };
      const text = await readFile(`${stem}.txt`, "utf8").catch(() => "");
      const link = text.split(/\s+/).find((word) => word.startsWith(origin)) ?? null;
      return { to: head.to, subject: head.subject, date: head.date, link };
    }),
  );
}
