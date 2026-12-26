// What an email service is to the app (transport.ts picks one): Resend (resend.ts), SMTP2GO (smtp2go.ts) or a mail server of
// your own (smtp.ts). Another one is a file like those, its name below, its settings in config.ts, and a line in
// transport.ts › SERVICES.
import type { RenderedEmail } from "./templates";

/** What EMAIL_SEND takes. With several set up and no EMAIL_SEND, production sends through the first in this order. */
export const SERVICE_NAMES = ["resend", "smtp2go", "smtp"] as const;
export type ServiceName = (typeof SERVICE_NAMES)[number];

export interface EmailAttachment {
  /** As the recipient sees it; letters, digits, dots and dashes */
  filename: string;
  content: Uint8Array;
  contentType?: string;
}
export interface OutgoingEmail extends RenderedEmail {
  to: string;
  /** Replies go here instead of EMAIL_REPLY_TO */
  replyTo?: string;
  attachments?: EmailAttachment[];
}
/** Sends one email and gives the service's id for it, if it has one. Fails with EmailNotSent, once it has logged the reason. */
export type EmailService = (email: OutgoingEmail & { from: string }) => Promise<string | undefined>;

/** A refusal or an unreachable service, worded for the person ("Couldn't send the link: …"). */
export class EmailNotSent extends Error {}

/** How long a service has to take an email. One carrying files uploads megabytes first. */
export const sendTimeout = (email: Pick<OutgoingEmail, "attachments">) => (email.attachments?.length ? 60_000 : 10_000);

/** A file's bytes, as the web APIs take them */
export const base64 = (file: EmailAttachment) => Buffer.from(file.content).toString("base64");

/** Posts an email to a service's web API, and gives its answer with the JSON in it, if there is any. */
export async function callApi<Body>(url: string, headers: Record<string, string>, payload: unknown, email: Pick<OutgoingEmail, "attachments">, post: typeof fetch = fetch): Promise<{ res: Response; body: Body | null }> {
  let res: Response;
  try {
    res = await post(url, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(sendTimeout(email)) });
  } catch {
    throw new EmailNotSent("the mail service didn't answer");
  }
  return { res, body: (await res.json().catch(() => null)) as Body | null };
}

/** A web API's refusal: the reason is logged for the operator; the person gets a short one. */
export function refusal(service: string, res: Response, reason?: string): EmailNotSent {
  console.error(`${service} refused an email (${res.status}): ${reason ?? res.statusText}`);
  return new EmailNotSent(res.status === 429 ? "too many emails at once, try again in a minute" : "the mail service refused it");
}
