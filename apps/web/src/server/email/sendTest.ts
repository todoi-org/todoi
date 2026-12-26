// Sends one test email through the app's own mailer (transport.ts), to check the mail service and the
// sender before anything depends on them:
//   npm run email:test -- you@example.com
//   npm run email:test -- you@example.com --from "onboarding@resend.dev"   (before your domain is verified at Resend)
//   EMAIL_SEND=smtp2go npm run email:test -- you@example.com   (through another service than the one in use)
// Reads RESEND_API_KEY, SMTP2GO_* or SMTP_*, EMAIL_FROM and EMAIL_REPLY_TO from the environment (.env); with no service set up it only writes the
// file. A real send is this command's whole point, so it goes by production's rule, where development needs EMAIL_SEND.
import { z } from "zod";

import { emailSettings } from "../config";
import { createMailer, EmailNotSent, emailTransport } from "./transport";

const args = process.argv.slice(2);
const flag = args.indexOf("--from");
const from = flag >= 0 ? args.splice(flag, 2)[1] : undefined;
const to = args[0];
if (!to?.includes("@")) {
  console.error('Usage: npm run email:test -- <to-address> [--from "name <address>"]');
  process.exit(1);
}

const settings = z.object(emailSettings).safeParse(process.env);
if (!settings.success) {
  console.error(z.prettifyError(settings.error));
  process.exit(1);
}
const config = { ...settings.data, DEV: false, EMAIL_FROM: from ?? (process.env.EMAIL_FROM || "Todoi <no-reply@localhost>"), EMAIL_REPLY_TO: process.env.EMAIL_REPLY_TO || undefined, EMAIL_DIR: process.env.EMAIL_DIR || ".data/emails" };
const transport = emailTransport(config);
const sent = new Date().toISOString();

try {
  await createMailer(config)({
    to,
    subject: "Todoi test email",
    html: "<p>Congrats on sending your <strong>first Todoi email</strong>!</p>",
    text: `Congrats on sending your first Todoi email!\n\nSent ${sent}.\n`,
  });
  console.info(transport.sending ? `Sent to ${to} from ${config.EMAIL_FROM} through ${transport.label}.` : `Nothing was sent: ${transport.reason}.`);
} catch (error) {
  console.error(error instanceof EmailNotSent ? `Not sent: ${error.message} (the reason is logged above)` : error);
  process.exit(1);
}
