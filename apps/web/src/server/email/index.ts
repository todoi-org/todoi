// The app's one mailer, configured from the environment (RESEND_API_KEY, SMTP2GO_* or SMTP_*, EMAIL_SEND, EMAIL_FROM, EMAIL_REPLY_TO, EMAIL_DIR).
import { env } from "../env";
import { createMailer } from "./transport";

export { EmailNotSent, emailTransport, writtenEmails, type EmailAttachment, type WrittenEmail } from "./transport";
export * from "./templates";
export * from "./usageDigest";
export * from "./diskAlert";
export * from "./r2Alert";

export const sendEmail = createMailer(env);
