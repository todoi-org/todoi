import { describe, expect, it } from "vitest";

import { storageDefault } from "./storageDefault";
import { DEV_AUTH_SECRET, parseEnv } from "./config";

const DATABASE_URL = "postgres://localhost:5432/todoi";
const prod = (extra: Record<string, string>) => parseEnv({ NODE_ENV: "production", DATABASE_URL, STORAGE_DRIVER: "local", ...extra });
const SECRET = "q8Vb3J0r6m1Zy4Kd9Xs2Lw7Tn5Pc0Hf8";

describe("server configuration", () => {
  it("runs locally with nothing but a database", () => {
    const env = parseEnv({ DATABASE_URL });
    expect(env).toMatchObject({ DEV: true, APP_URL: "http://localhost:5173", BETTER_AUTH_SECRET: DEV_AUTH_SECRET, MIGRATE_ON_START: true, SEED_ON_START: true, CLIENT_DIR: "" });
  });

  it("refuses production without an explicit URL and secret, naming both", () => {
    expect(() => parseEnv({ NODE_ENV: "production", DATABASE_URL })).toThrow(/production configuration is invalid[\s\S]*APP_URL[\s\S]*BETTER_AUTH_SECRET/);
  });

  it("refuses production with the development, example or a short secret", () => {
    expect(() => prod({ APP_URL: "https://example.com", BETTER_AUTH_SECRET: DEV_AUTH_SECRET })).toThrow(/development or example value/);
    // An address may have a path; the slash at its end goes, and a query has no place in it.
    expect(parseEnv({ DATABASE_URL, APP_URL: "https://example.com/todoi/" }).APP_URL).toBe("https://example.com/todoi");
    expect(() => parseEnv({ DATABASE_URL, APP_URL: "https://example.com/?a=1" })).toThrow(/at most a plain path/);
    expect(() => prod({ APP_URL: "https://example.com", BETTER_AUTH_SECRET: "ci-only-secret-not-for-production-use" })).toThrow(/development or example value/);
    expect(() => prod({ APP_URL: "https://example.com", BETTER_AUTH_SECRET: "short-but-random-1234" })).toThrow(/at least 32/);
  });

  it("refuses plain http outside localhost and the demo seed in production", () => {
    expect(() => prod({ APP_URL: "http://example.com", BETTER_AUTH_SECRET: SECRET })).toThrow(/https/);
    expect(() => prod({ APP_URL: "https://example.com", BETTER_AUTH_SECRET: SECRET, SEED_ON_START: "true" })).toThrow(/SEED_ON_START/);
  });

  it("accepts a configured production, including a local smoke test over http://localhost", () => {
    expect(prod({ APP_URL: "https://example.com", BETTER_AUTH_SECRET: SECRET })).toMatchObject({ DEV: false, MIGRATE_ON_START: false, SEED_ON_START: false, CLIENT_DIR: "dist" });
    expect(prod({ APP_URL: "http://localhost:3000", BETTER_AUTH_SECRET: SECRET }).APP_URL).toBe("http://localhost:3000");
  });

  it("keeps search engines out on request, and by default only on an invite-only server", () => {
    expect(parseEnv({ DATABASE_URL }).NOINDEX).toBe(false);
    expect(parseEnv({ DATABASE_URL, SIGN_UP: "invite" }).NOINDEX).toBe(true);
    expect(parseEnv({ DATABASE_URL, SIGN_UP: "closed" }).NOINDEX).toBe(false);
    expect(parseEnv({ DATABASE_URL, SIGN_UP: "open", NOINDEX: "true" }).NOINDEX).toBe(true);
    expect(parseEnv({ DATABASE_URL, SIGN_UP: "invite", NOINDEX: "false" }).NOINDEX).toBe(false);
  });

  it("sends email through Resend only with a key, and needs a sender of your own with it", () => {
    expect(parseEnv({ DATABASE_URL, RESEND_API_KEY: " " })).toMatchObject({ RESEND_API_KEY: undefined, EMAIL_FROM: "Todoi <no-reply@localhost>", EMAIL_DIR: ".data/emails" });
    expect(parseEnv({ DATABASE_URL }).EMAIL_REPLY_TO).toBeUndefined();
    expect(() => parseEnv({ DATABASE_URL, NODE_ENV: "production", APP_URL: "https://tasks.example.com", BETTER_AUTH_SECRET: SECRET, RESEND_API_KEY: "re_123" })).toThrow(/EMAIL_FROM: Set EMAIL_FROM/);
    expect(() => parseEnv({ DATABASE_URL, NODE_ENV: "production", APP_URL: "https://tasks.example.com", BETTER_AUTH_SECRET: SECRET, SMTP2GO_API_KEY: "api-123" })).toThrow(/EMAIL_FROM: Set EMAIL_FROM/);
    expect(parseEnv({ DATABASE_URL, RESEND_API_KEY: "re_123", EMAIL_FROM: "Todoi <hello@example.com>" })).toMatchObject({ RESEND_API_KEY: "re_123", EMAIL_FROM: "Todoi <hello@example.com>" });
  });

  it("takes a mail server instead of Resend, and says what is missing or mistyped", () => {
    const smtp = (settings: Record<string, string>) => parseEnv({ DATABASE_URL, SMTP_HOST: "smtp.example.com", ...settings });
    expect(smtp({ SMTP_PORT: "", SMTP_TLS: "", SMTP_USER: "", SMTP_PASSWORD: "" })).toMatchObject({ SMTP_HOST: "smtp.example.com", SMTP_PORT: undefined, SMTP_TLS: undefined, SMTP_USER: undefined, SMTP_PASSWORD: undefined });
    // A password is taken as it is, spaces included
    expect(smtp({ SMTP_PORT: "2525", SMTP_TLS: "none", SMTP_USER: "me", SMTP_PASSWORD: " p#ss " })).toMatchObject({ SMTP_PORT: 2525, SMTP_TLS: "none", SMTP_USER: "me", SMTP_PASSWORD: " p#ss " });
    for (const SMTP_HOST of ["10.0.0.5", "::1", "mail_server"]) expect(smtp({ SMTP_HOST }).SMTP_HOST).toBe(SMTP_HOST);
    for (const SMTP_HOST of ["smtp.example.com:587", "smtps://smtp.example.com", "me@example.com"]) expect(() => smtp({ SMTP_HOST })).toThrow(/SMTP_HOST: Expected only the mail server's name/);
    for (const SMTP_PORT of ["0", "70000", "25.5", "smtp"]) expect(() => smtp({ SMTP_PORT })).toThrow(/SMTP_PORT: /);
    expect(() => smtp({ SMTP_TLS: "ssl" })).toThrow(/SMTP_TLS: SMTP_TLS takes tls, starttls or none/);
    expect(() => smtp({ SMTP_USER: "me" })).toThrow(/SMTP_PASSWORD: SMTP_USER and SMTP_PASSWORD go together/);
    expect(() => smtp({ SMTP_PASSWORD: "secret" })).toThrow(/SMTP_USER: SMTP_USER and SMTP_PASSWORD go together/);
    expect(() => parseEnv({ DATABASE_URL, SMTP_PORT: "587" })).toThrow(/SMTP_HOST: Set SMTP_HOST/);
  });

  it("takes an SMTP2GO key, and only the regions it has", () => {
    expect(parseEnv({ DATABASE_URL, SMTP2GO_API_KEY: "", SMTP2GO_REGION: "" })).toMatchObject({ SMTP2GO_API_KEY: undefined, SMTP2GO_REGION: undefined });
    expect(parseEnv({ DATABASE_URL, SMTP2GO_API_KEY: "api-123", SMTP2GO_REGION: "eu2" })).toMatchObject({ SMTP2GO_API_KEY: "api-123", SMTP2GO_REGION: "eu2" });
    expect(() => parseEnv({ DATABASE_URL, SMTP2GO_API_KEY: "api-123", SMTP2GO_REGION: "europe" })).toThrow(/SMTP2GO_REGION: SMTP2GO_REGION takes us, eu, eu2, au/);
  });

  it("takes the service to send through as EMAIL_SEND=resend, smtp2go or smtp only", () => {
    expect(parseEnv({ DATABASE_URL }).EMAIL_SEND).toBeUndefined();
    expect(parseEnv({ DATABASE_URL, EMAIL_SEND: "" }).EMAIL_SEND).toBeUndefined();
    for (const EMAIL_SEND of ["resend", "smtp2go", "smtp"]) expect(parseEnv({ DATABASE_URL, EMAIL_SEND }).EMAIL_SEND).toBe(EMAIL_SEND);
    // A guess such as true or 1 refuses to start rather than quietly sending or not.
    expect(() => parseEnv({ DATABASE_URL, EMAIL_SEND: "true" })).toThrow(/EMAIL_SEND: EMAIL_SEND takes only resend, smtp2go, smtp/);
  });
});

describe("upload storage selection", () => {
  const settings = {
    R2_BUCKET: "private-uploads",
    R2_ENDPOINT: "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
    R2_ACCESS_KEY_ID: "id",
    R2_SECRET_ACCESS_KEY: "secret",
    CLOUDFLARE_ANALYTICS_TOKEN: "analytics",
    R2_BILLING_DAY: "22",
  };

  it("uses the edition default in production and ignores inactive credentials", () => {
    expect(parseEnv({ NODE_ENV: "production", DATABASE_URL, ...settings, APP_URL: "https://example.com", BETTER_AUTH_SECRET: SECRET })).toMatchObject({ STORAGE_DRIVER: storageDefault, storageSource: "code" });
    expect(parseEnv({ DATABASE_URL, ...settings })).toMatchObject({ STORAGE_DRIVER: "local", UPLOAD_DIR: ".data/uploads" });
    expect(parseEnv({ DATABASE_URL, STORAGE_DRIVER: "local", R2_ENDPOINT: "invalid" })).not.toHaveProperty("R2_ENDPOINT");
  });

  it("requires a valid explicit driver and complete R2 configuration", () => {
    for (const STORAGE_DRIVER of ["", "s3"]) expect(() => parseEnv({ DATABASE_URL, STORAGE_DRIVER })).toThrow("STORAGE_DRIVER");
    const config = { DATABASE_URL, STORAGE_DRIVER: "r2", ...settings };
    expect(parseEnv(config)).toMatchObject({ ...settings, R2_BILLING_DAY: 22, R2_REGION: "auto", R2_SHARE: "production", storageSource: "environment" });
    for (const missing of ["CLOUDFLARE_ANALYTICS_TOKEN", "R2_BILLING_DAY"]) expect(() => parseEnv({ ...config, [missing]: "" })).toThrow(missing);
    // Still on disk: R2 is known for the usage watch and a copy, and incomplete settings don't stop anything
    expect(parseEnv({ ...config, STORAGE_DRIVER: "local", CLOUDFLARE_ANALYTICS_TOKEN: "" }).r2?.R2_BUCKET).toBe("private-uploads");
    expect(parseEnv({ DATABASE_URL, R2_BUCKET: "private-uploads" }).r2).toBeNull();
    for (const key of Object.keys(settings)) expect(() => parseEnv({ ...config, [key]: "" })).toThrow(key);
    expect(() => parseEnv({ ...config, R2_ENDPOINT: "https://example.com" })).toThrow("R2_ENDPOINT");
    expect(() => parseEnv({ ...config, R2_REGION: "east" })).toThrow("R2_REGION");
  });
});
