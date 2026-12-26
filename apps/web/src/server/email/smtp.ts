// Ordinary email: any mail server that speaks SMTP, one connection per email.
import { createTransport } from "nodemailer";

import { EmailNotSent, sendTimeout, type EmailService } from "./service";

export interface SmtpConfig {
  SMTP_HOST?: string;
  SMTP_PORT?: number;
  SMTP_TLS?: "tls" | "starttls" | "none";
  SMTP_USER?: string;
  SMTP_PASSWORD?: string;
}

/** Longer than a web API gets: some servers hold back their greeting for seconds to put off spammers. */
const TIMEOUT_MS = 30_000;

/** The server as set up: port 587 with STARTTLS unless told otherwise, and TLS from the first byte on port 465. */
export function smtpServer({ SMTP_HOST, SMTP_PORT, SMTP_TLS }: SmtpConfig) {
  const port = SMTP_PORT ?? (SMTP_TLS === "tls" ? 465 : 587);
  return { host: SMTP_HOST!, port, tls: SMTP_TLS ?? (port === 465 ? "tls" : "starttls") };
}

export function smtp(config: SmtpConfig): EmailService {
  const { host, port, tls } = smtpServer(config);
  return async (email) => {
    const { from, to, subject, html, text, replyTo, attachments } = email;
    const timeout = Math.max(TIMEOUT_MS, sendTimeout(email));
    const server = createTransport({
      host,
      port,
      secure: tls === "tls",
      // Without STARTTLS the email isn't sent: a server (or someone in between) that leaves it out never gets the password in plain text.
      requireTLS: tls === "starttls",
      ignoreTLS: tls === "none",
      auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASSWORD } : undefined,
      connectionTimeout: 10_000,
      greetingTimeout: timeout,
      socketTimeout: timeout,
      // What we send is all in the message: nothing in it may make this server read a file or a URL.
      disableFileAccess: true,
      disableUrlAccess: true,
    });
    try {
      const sent = await server.sendMail({
        from,
        // As an address, not text to read addresses from: it goes to this one person, whatever it holds.
        to: { name: "", address: to },
        replyTo,
        subject,
        html,
        text,
        // The whole exchange, however slowly the server answers
        signal: AbortSignal.timeout(timeout),
        attachments: attachments?.map((a) => ({ filename: a.filename, content: Buffer.from(a.content), contentType: a.contentType })),
      });
      return sent.messageId;
    } catch (error) {
      const { code, responseCode, message } = error as Error & { code?: string; responseCode?: number };
      // The reason is logged for the operator; the person gets a short one.
      console.error(`The mail server ${host}:${port} didn't take an email (${[code, responseCode].filter(Boolean).join(" ") || "no code"}): ${message}`);
      if (responseCode && responseCode < 500) throw new EmailNotSent("the mail service is busy, try again in a minute");
      throw new EmailNotSent(responseCode ? "the mail service refused it" : "the mail service didn't answer");
    }
  };
}
