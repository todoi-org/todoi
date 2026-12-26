// SMTP2GO's REST API (POST /v3/email/send, no SDK): https://developers.smtp2go.com/reference/send-standard-email
import { base64, callApi, refusal, type EmailService } from "./service";

export const SMTP2GO_REGIONS = ["us", "eu", "eu2", "au"] as const;
export interface Smtp2goConfig {
  SMTP2GO_API_KEY?: string;
  SMTP2GO_REGION?: (typeof SMTP2GO_REGIONS)[number];
}
interface Answer {
  data?: { email_id?: string; failed?: number; failures?: unknown[]; error?: string };
}

export function smtp2go({ SMTP2GO_API_KEY, SMTP2GO_REGION }: Smtp2goConfig, post?: typeof fetch): EmailService {
  // Without a region, SMTP2GO picks the nearest one.
  const url = `https://${SMTP2GO_REGION ? `${SMTP2GO_REGION}-` : ""}api.smtp2go.com/v3/email/send`;
  return async (email) => {
    const { from, to, subject, html, text, replyTo, attachments } = email;
    const { res, body } = await callApi<Answer>(
      url,
      { "X-Smtp2go-Api-Key": SMTP2GO_API_KEY! },
      {
        sender: from,
        to: [to],
        subject,
        html_body: html,
        text_body: text,
        // It has no field for the reply address, only the header.
        ...(replyTo ? { custom_headers: [{ header: "Reply-To", value: replyTo }] } : {}),
        ...(attachments?.length ? { attachments: attachments.map((a) => ({ filename: a.filename, fileblob: base64(a), mimetype: a.contentType })) } : {}),
      },
      email,
      post,
    );
    const { data } = body ?? {};
    // It also answers 200 for an email it didn't take: `failed` counts those.
    if (!res.ok || data?.failed) throw refusal("SMTP2GO", res, data?.error ?? (data?.failures?.length ? JSON.stringify(data.failures) : undefined));
    return data?.email_id;
  };
}
