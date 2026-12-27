import { isIP } from "node:net";
import { z } from "zod";

import { SERVICE_NAMES } from "./email/service";
import { SMTP2GO_REGIONS } from "./email/smtp2go";
import { storageDefault } from "./storageDefault";
import { DEV_USER } from "../shared/devUser";

// The API's configuration rules, pure so they can be tested (src/server/env.ts applies them to process.env).
// Development gets working defaults; production (NODE_ENV=production) must be configured explicitly and
// refuses to start otherwise, because a known signing secret lets anyone forge sessions and the seed
// creates accounts with a published password.

/** The development signing secret in `.env.example`; never accepted in production. */
export const DEV_AUTH_SECRET = "todoi-dev-secret-change-me-please";
const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\])$/;
/** An optional value where an empty string counts as unset (`KEY=` in a .env file) */
const optionalValue = z.string().trim().optional().transform((v) => v || undefined);

/** How emails are sent (email/transport.ts). Beside the rest of the settings, for `npm run email:test`, which needs only these. */
export const emailSettings = {
  /** Resend (resend.com) API key for account and invite emails */
  RESEND_API_KEY: optionalValue,
  /** SMTP2GO (smtp2go.com) API key, instead of Resend */
  SMTP2GO_API_KEY: optionalValue,
  /** Where SMTP2GO takes the emails in: us, eu, eu2 (servers in the EEA only) or au. Default: the nearest */
  SMTP2GO_REGION: optionalValue.pipe(z.enum(SMTP2GO_REGIONS, { error: `SMTP2GO_REGION takes ${SMTP2GO_REGIONS.join(", ")}, or nothing for the nearest` }).optional()),
  /** A mail server that speaks SMTP, instead of either: its name, without a port */
  SMTP_HOST: optionalValue.refine((v) => !v || isIP(v) !== 0 || /^[a-z0-9._-]+$/i.test(v), "Expected only the mail server's name, such as smtp.example.com (its port goes in SMTP_PORT)"),
  /** Default: 587, or 465 with SMTP_TLS=tls */
  SMTP_PORT: optionalValue.transform((v) => (v === undefined ? undefined : Number(v))).pipe(z.number({ error: "Expected a port number" }).int().min(1).max(65_535).optional()),
  /** `starttls` (the default: no STARTTLS, no email), `tls` (from the first byte; the default on port 465) or `none` (only for a server on this machine or network) */
  SMTP_TLS: optionalValue.pipe(z.enum(["tls", "starttls", "none"], { error: "SMTP_TLS takes tls, starttls or none" }).optional()),
  /** Both, or neither for a server that takes mail without logging in */
  SMTP_USER: optionalValue,
  SMTP_PASSWORD: z.string().optional().transform((v) => v || undefined),
  /**
   * The service to send through. Production sends through the one that is set up (the first in SERVICE_NAMES if several
   * are), so it needs this only to choose. In development it is the opt-in to real email: unset, a development API writes
   * every email to EMAIL_DIR, whatever else is set, so a live key in .env never sends the tests' mail (email/transport.ts › emailTransport).
   */
  EMAIL_SEND: optionalValue.pipe(z.enum(SERVICE_NAMES, { error: `EMAIL_SEND takes only ${SERVICE_NAMES.join(", ")}: the service to send through; in development, leave it unset to write emails to EMAIL_DIR` }).optional()),
};
const SMTP_KEYS = ["SMTP_PORT", "SMTP_TLS", "SMTP_USER", "SMTP_PASSWORD"] as const;

const r2Settings = z.object({
  R2_BUCKET: z.string().regex(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/, "Expected a private R2 bucket name"),
  R2_ENDPOINT: z.string().regex(/^https:\/\/[a-f0-9]{32}(?:\.(?:eu|fedramp))?\.r2\.cloudflarestorage\.com\/?$/, "Expected the HTTPS R2 account endpoint"),
  R2_REGION: z.literal("auto").default("auto"),
  R2_ACCESS_KEY_ID: z.string().trim().min(1),
  R2_SECRET_ACCESS_KEY: z.string().trim().min(1),
  /** This server's share of R2's free allowance (shared/r2Budget.ts): `staging` for a small one, for a second server on the same Cloudflare account */
  R2_SHARE: z.enum(["staging", "production"]).default("production"),
  /** The day of the month Cloudflare's billing period starts (Billing › Billable Usage). A server on R2 must say it: counts that reset mid-period would allow the share twice */
  R2_BILLING_DAY: z.coerce.number().int().min(1).max(28).default(1),
  /** A read-only token (Account Analytics: Read): what Cloudflare counted, held against our own count */
  CLOUDFLARE_ANALYTICS_TOKEN: optionalValue,
});
export type R2Settings = z.output<typeof r2Settings>;

export function parseEnv(source: Record<string, string | undefined>) {
  const dev = source.NODE_ENV !== "production";
  const schema = z
    .object({
      DATABASE_URL: z.url(),
      PORT: z.coerce.number().int().positive().default(3000),
      /** Apply pending Drizzle migrations when the API boots (development default; production runs `npm run db:migrate` or sets this) */
      MIGRATE_ON_START: z.stringbool().default(dev),
      /** Seed the kit's sample workspace and development accounts (development only) */
      SEED_ON_START: z.stringbool().default(dev),
      STORAGE_DRIVER: z.enum(["local", "r2"]).default(dev ? "local" : storageDefault),
      UPLOAD_DIR: z.string().default(".data/uploads"),
      /** Where the app is served (cookies, trusted origins, links in invites). A path in it (https://example.com/todoi) is the path the app runs under; the client is built with the same one (vite.config.ts) */
      APP_URL: (dev ? z.url().default("http://localhost:5173") : z.url({ error: "Set APP_URL to the public URL the app is served from" }))
        .refine((v) => /^(\/[A-Za-z0-9._~-]+)*\/*$/.test(new URL(v).pathname) && !/[?#]/.test(v), "APP_URL takes an address with at most a plain path, such as https://example.com/todoi")
        .transform((v) => v.replace(/\/+$/, "")),
      /** Better Auth signing secret: 32+ random characters outside development (`openssl rand -base64 32`) */
      BETTER_AUTH_SECRET: dev ? z.string().min(16).default(DEV_AUTH_SECRET) : z.string({ error: "Set BETTER_AUTH_SECRET to 32+ random characters (openssl rand -base64 32)" }).min(32, "BETTER_AUTH_SECRET must be at least 32 characters"),
      /** The built client (`npm run build`) the API serves in production; empty to serve the API only */
      CLIENT_DIR: z.string().default(dev ? "" : "dist"),
      /** Request throttling (src/server/rateLimit.ts): on in production, off in development so local runs and e2e tests aren't throttled */
      RATE_LIMIT: z.stringbool().default(!dev),
      /** Refuse new guests and large writes when the disk is nearly full (src/server/diskGuard.ts): on in production */
      DISK_GUARD: z.stringbool().default(!dev),
      /** Reverse proxies in front of the API that append to X-Forwarded-For (1 behind one proxy); 0 = use the socket's address */
      TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(0),
      /** Behind Cloudflare: a request whose proxy-reported address is Cloudflare's counts as its CF-Connecting-IP (rateLimit.ts) */
      TRUST_CLOUDFLARE: z.stringbool().default(false),
      /** Resend, SMTP2GO or SMTP, for account and invite emails; without any, each email is written to EMAIL_DIR instead */
      ...emailSettings,
      /** The sender of every email: an address the mail service may send for (at Resend and SMTP2GO, on a verified domain). Production needs its own once a service is set up */
      EMAIL_FROM: z.string().trim().min(3).default("Todoi <no-reply@localhost>"),
      /** Where replies to emails go (the Reply-To header), when EMAIL_FROM is a no-reply address: a person's inbox */
      EMAIL_REPLY_TO: optionalValue,
      /** Where the development transport writes emails (.html, .txt and .json headers) that aren't sent: no mail service set up, development without EMAIL_SEND, or a reserved address */
      EMAIL_DIR: z.string().default(".data/emails"),
      /** Who may open the operator console (/admin): comma-separated sign-in addresses, confirmed ones only. They are also emailed about a short disk and heavily used accounts. Development defaults to the seeded account */
      ADMIN_EMAILS: z.string().default(dev ? DEV_USER.email : "").transform((v) => v.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean)),
      /** Who hears about R2 usage, comma-separated: the owner of the Cloudflare bill first, then backups. Default: ADMIN_EMAILS */
      R2_ALERT_EMAILS: z.string().default("").transform((v) => v.split(",").map((e) => e.trim()).filter(Boolean)),
      /** The pages' Content-Security-Policy (csp.ts): enforced, or `report-only` to only report what it would block */
      CSP: z.enum(["enforce", "report-only"]).default("enforce"),
      /** Who may create an account: `open` (anyone, and every visitor gets a guest workspace), `invite` (no guests; invited addresses only, services/signUpGate.ts) or `closed` (guests and existing accounts as with `open`, but no new accounts for now) */
      SIGN_UP: z.enum(["open", "invite", "closed"]).default("open"),
      /** With SIGN_UP=invite: comma-separated addresses that may sign up without a project invite (testers) */
      SIGN_UP_EMAILS: z.string().default("").transform((v) => v.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean)),
      /** Disposable (throwaway) email domains to refuse at sign-up and address changes, on top of the maintained blocklist (services/disposableEmail.ts): comma-separated domains */
      DISPOSABLE_EMAIL_DOMAINS: z.string().default("").transform((v) => v.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean)),
      /** Domains the blocklist names that todoi accepts anyway (a false positive): comma-separated */
      DISPOSABLE_EMAIL_ALLOW: z.string().default("").transform((v) => v.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean)),
      /** Keep search engines out (a test server, say): every response says `X-Robots-Tag: noindex, nofollow` and `/robots.txt` disallows everything. Default: on with SIGN_UP=invite, off otherwise */
      NOINDEX: z.stringbool().optional(),
      /** Social sign-in OAuth apps (shared/socialSignIn.ts). Unused while a provider is switched off there, which both are for now */
      GITHUB_CLIENT_ID: optionalValue,
      GITHUB_CLIENT_SECRET: optionalValue,
      GOOGLE_CLIENT_ID: optionalValue,
      GOOGLE_CLIENT_SECRET: optionalValue,
    })
    .superRefine((e, ctx) => {
      if (e.STORAGE_DRIVER === "local" && !e.UPLOAD_DIR.trim()) ctx.addIssue({ code: "custom", path: ["UPLOAD_DIR"], message: "Expected a directory" });
      if (!e.SMTP_HOST && SMTP_KEYS.some((k) => e[k])) ctx.addIssue({ code: "custom", path: ["SMTP_HOST"], message: "Set SMTP_HOST to the mail server's name, or remove the other SMTP settings" });
      if (!e.SMTP_USER !== !e.SMTP_PASSWORD) ctx.addIssue({ code: "custom", path: [e.SMTP_USER ? "SMTP_PASSWORD" : "SMTP_USER"], message: "SMTP_USER and SMTP_PASSWORD go together: set both, or neither for a mail server without a log-in" });
      if (dev) return;
      if (e.BETTER_AUTH_SECRET === DEV_AUTH_SECRET || /change-me|dev-secret|ci-only|example/i.test(e.BETTER_AUTH_SECRET)) ctx.addIssue({ code: "custom", path: ["BETTER_AUTH_SECRET"], message: "BETTER_AUTH_SECRET is a development or example value; generate a new one (openssl rand -base64 32)" });
      const url = new URL(e.APP_URL);
      if (url.protocol !== "https:" && !LOOPBACK.test(url.hostname)) ctx.addIssue({ code: "custom", path: ["APP_URL"], message: "APP_URL must use https outside localhost (session cookies are secure-only)" });
      if ((e.RESEND_API_KEY || e.SMTP2GO_API_KEY || e.SMTP_HOST) && !source.EMAIL_FROM?.trim()) ctx.addIssue({ code: "custom", path: ["EMAIL_FROM"], message: "Set EMAIL_FROM to the address your emails come from, one the mail service may send for (at Resend and SMTP2GO, on a domain you verified)" });
      if (e.SEED_ON_START) ctx.addIssue({ code: "custom", path: ["SEED_ON_START"], message: "SEED_ON_START creates demo accounts with a published password; it is development-only" });
    });
  const parsed = schema.transform((e, ctx) => {
    if (e.STORAGE_DRIVER === "local") return { ...e, STORAGE_DRIVER: "local" as const };
    const settings = r2Settings.safeParse(source);
    if (!settings.success) {
      for (const issue of settings.error.issues) ctx.addIssue({ code: "custom", path: issue.path, message: issue.message });
      return z.NEVER;
    }
    // Without Cloudflare's own count the guard refuses every upload, so a server on R2 must be able to read it.
    if (!settings.data.CLOUDFLARE_ANALYTICS_TOKEN) {
      ctx.addIssue({ code: "custom", path: ["CLOUDFLARE_ANALYTICS_TOKEN"], message: "Set a read-only token (Account Analytics: Read): the R2 spending guard compares its count with Cloudflare's" });
      return z.NEVER;
    }
    if (!source.R2_BILLING_DAY) {
      ctx.addIssue({ code: "custom", path: ["R2_BILLING_DAY"], message: "Set the day of the month Cloudflare's billing period starts (Billing › Billable Usage): the R2 spending guard's counts reset on it" });
      return z.NEVER;
    }
    return { ...e, STORAGE_DRIVER: "r2" as const, ...settings.data };
  }).safeParse(source);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join(".") || "env"}: ${i.message}`);
    throw new Error(`Todoi can't start: the ${dev ? "development" : "production"} configuration is invalid.\n${lines.join("\n")}`);
  }
  // R2 as configured, whichever driver is active: a server still on disk watches the bucket and can copy to it.
  const r2 = r2Settings.safeParse(source);
  return { ...parsed.data, r2: r2.success ? r2.data : null, R2_ALERT_EMAILS: parsed.data.R2_ALERT_EMAILS.length ? parsed.data.R2_ALERT_EMAILS : parsed.data.ADMIN_EMAILS, storageSource: source.STORAGE_DRIVER !== undefined ? "environment" : dev ? "development default" : "code", NOINDEX: parsed.data.NOINDEX ?? parsed.data.SIGN_UP === "invite", DEV: dev };
}
