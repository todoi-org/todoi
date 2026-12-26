// Resend's REST API (POST https://api.resend.com/emails, no SDK).
import { base64, callApi, refusal, type EmailService } from "./service";

const RESEND_URL = "https://api.resend.com/emails";

export function resend(key: string, post?: typeof fetch): EmailService {
  return async (email) => {
    const { from, to, subject, html, text, replyTo, attachments } = email;
    const { res, body } = await callApi<{ id?: string; message?: string }>(
      RESEND_URL,
      { Authorization: `Bearer ${key}` },
      {
        from,
        reply_to: replyTo,
        to: [to],
        subject,
        html,
        text,
        ...(attachments?.length ? { attachments: attachments.map((a) => ({ filename: a.filename, content: base64(a), content_type: a.contentType })) } : {}),
      },
      email,
      post,
    );
    if (!res.ok) throw refusal("Resend", res, body?.message);
    return body?.id;
  };
}
