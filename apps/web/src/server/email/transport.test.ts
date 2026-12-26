import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createMailer, EmailNotSent, emailTransport } from "./transport";

const message = { to: "robin@todoi.org", subject: "Reset your todoi password", html: "<p>hi</p>", text: "hi\n" };
const FROM = "todoi <no-reply@todoi.org>";
/** A production server with a key: the configuration that sends (the key is fake and fetch is stubbed in every test) */
const LIVE = { DEV: false, RESEND_API_KEY: "re_test" } as const;
let dir: string | undefined;
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = undefined;
});

describe("the development transport", () => {
  it("writes the HTML, the text and the headers to the folder and logs one line", async () => {
    dir = await mkdtemp(join(tmpdir(), "todoi-emails-"));
    const log = vi.fn();
    await createMailer({ DEV: true, EMAIL_FROM: FROM, EMAIL_DIR: join(dir, "nested") }, { log, now: () => new Date("2026-11-25T10:00:00.000Z") })(message);
    const files = (await readdir(join(dir, "nested"))).sort();
    expect(files.map((f) => f.replace(/-[A-Za-z0-9_-]{6}\./, "."))).toEqual(["2026-11-25T10-00-00-000Z-reset-your-todoi-password.html", "2026-11-25T10-00-00-000Z-reset-your-todoi-password.json", "2026-11-25T10-00-00-000Z-reset-your-todoi-password.txt"]);
    const read = (ext: string) => readFile(join(dir!, "nested", files.find((f) => f.endsWith(ext))!), "utf8");
    expect(await read(".html")).toBe("<p>hi</p>");
    expect(await read(".txt")).toBe("hi\n");
    expect(JSON.parse(await read(".json"))).toEqual({ from: FROM, to: "robin@todoi.org", subject: "Reset your todoi password", date: "2026-11-25T10:00:00.000Z" });
    expect(log).toHaveBeenCalledOnce();
    expect(log.mock.calls[0]![0]).toMatch(/^Email to robin@todoi\.org · Reset your todoi password → .*\.html/);
  });
});

describe("attachments and a reply address of the email's own", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
  const withFile = { ...message, replyTo: "sam@todoi.org", attachments: [{ filename: "photo.png", content: png, contentType: "image/png" }] };

  it("are written beside the development copy", async () => {
    dir = await mkdtemp(join(tmpdir(), "todoi-emails-"));
    await createMailer({ DEV: true, EMAIL_FROM: FROM, EMAIL_REPLY_TO: "info@todoi.org", EMAIL_DIR: dir }, { log: () => undefined })(withFile);
    const files = await readdir(dir);
    const file = files.find((f) => f.endsWith(".photo.png"))!;
    expect(new Uint8Array(await readFile(join(dir, file)))).toEqual(png);
    expect(JSON.parse(await readFile(join(dir, files.find((f) => f.endsWith(".json"))!), "utf8"))).toMatchObject({ replyTo: "sam@todoi.org", attachments: ["photo.png"] });
  });

  it("go to Resend as base64", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ id: "re_1" }), { status: 200 }));
    await createMailer({ ...LIVE, EMAIL_FROM: FROM, EMAIL_REPLY_TO: "info@todoi.org", EMAIL_DIR: "unused" }, { fetch })(withFile);
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toMatchObject({ reply_to: "sam@todoi.org", attachments: [{ filename: "photo.png", content: "iVBORw==", content_type: "image/png" }] });
  });
});

describe("the Resend transport", () => {
  it("posts one multipart email with the key, the sender, the reply address and both parts", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ id: "re_1" }), { status: 200 }));
    const log = vi.fn();
    await createMailer({ ...LIVE, EMAIL_FROM: FROM, EMAIL_REPLY_TO: "info@todoi.org", EMAIL_DIR: "unused" }, { fetch, log })(message);
    // Resend's id is logged, so a missing email can be looked up in its delivery log
    expect(log).toHaveBeenCalledWith("Email to robin@todoi.org → Resend re_1");
    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({ Authorization: "Bearer re_test", "Content-Type": "application/json" });
    expect(JSON.parse(init.body as string)).toEqual({ from: FROM, reply_to: "info@todoi.org", to: ["robin@todoi.org"], subject: message.subject, html: message.html, text: message.text });
  });

  it("keeps an address nobody can own away from Resend and writes it to the folder instead", async () => {
    dir = await mkdtemp(join(tmpdir(), "todoi-emails-"));
    const fetch = vi.fn(async () => new Response(JSON.stringify({ id: "re_1" }), { status: 200 }));
    const log = vi.fn();
    const send = createMailer({ ...LIVE, EMAIL_FROM: FROM, EMAIL_DIR: dir }, { fetch, log });
    for (const to of ["email-x1@example.test", "sam@mail.example.com", "sam@EXAMPLE.org", "a@b.invalid", "a@b.localhost", "a@shop.example"]) await send({ ...message, to });
    expect(fetch).not.toHaveBeenCalled();
    expect((await readdir(dir)).filter((f) => f.endsWith(".json"))).toHaveLength(6);
    expect(log.mock.calls[0]![0]).toMatch(/^Email to email-x1@example\.test · .*the address can never receive mail, so it was not sent/);
    for (const to of ["robin@todoi.org", "sam@contest.com", "sam@myexample.com", "test@example.io"]) await send({ ...message, to });
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it("turns a refusal or no answer into a short reason", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const refused = createMailer({ ...LIVE, EMAIL_FROM: FROM, EMAIL_DIR: "unused" }, { fetch: async () => new Response(JSON.stringify({ message: "The domain is not verified" }), { status: 403 }) });
    await expect(refused(message)).rejects.toEqual(new EmailNotSent("the mail service refused it"));
    expect(error.mock.calls[0]![0]).toContain("The domain is not verified");
    const limited = createMailer({ ...LIVE, EMAIL_FROM: FROM, EMAIL_DIR: "unused" }, { fetch: async () => new Response("{}", { status: 429 }) });
    await expect(limited(message)).rejects.toThrow("too many emails at once");
    const down = createMailer({ ...LIVE, EMAIL_FROM: FROM, EMAIL_DIR: "unused" }, { fetch: async () => { throw new TypeError("fetch failed"); } });
    await expect(down(message)).rejects.toThrow("the mail service didn't answer");
    error.mockRestore();
  });
});

describe("which transport a server uses", () => {
  const ok = () => vi.fn(async () => new Response(JSON.stringify({ id: "re_1" }), { status: 200 }));

  it("writes in development even with a key, until EMAIL_SEND=resend opts in, and says so in its log line", async () => {
    dir = await mkdtemp(join(tmpdir(), "todoi-emails-"));
    const fetch = ok();
    const log = vi.fn();
    await createMailer({ DEV: true, RESEND_API_KEY: "re_test", EMAIL_FROM: FROM, EMAIL_DIR: dir }, { fetch, log })(message);
    expect(fetch).not.toHaveBeenCalled();
    expect((await readdir(dir)).filter((f) => f.endsWith(".json"))).toHaveLength(1);
    expect(log.mock.calls[0]![0]).toMatch(/^Email to robin@todoi\.org · .*\.html \(development sends only with EMAIL_SEND=resend, so it was not sent\)$/);
  });

  it("posts in development with the key and EMAIL_SEND=resend", async () => {
    const fetch = ok();
    const log = vi.fn();
    await createMailer({ DEV: true, EMAIL_SEND: "resend", RESEND_API_KEY: "re_test", EMAIL_FROM: FROM, EMAIL_DIR: "unused" }, { fetch, log })(message);
    expect(fetch).toHaveBeenCalledOnce();
    expect((fetch.mock.calls[0] as unknown as [string])[0]).toBe("https://api.resend.com/emails");
    expect(log).toHaveBeenCalledWith("Email to robin@todoi.org → Resend re_1");
  });

  it("posts in production whenever the key is set, with no opt-in", async () => {
    const fetch = ok();
    await createMailer({ ...LIVE, EMAIL_FROM: FROM, EMAIL_DIR: "unused" }, { fetch, log: () => undefined })(message);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("still writes an address nobody can own after opting in", async () => {
    dir = await mkdtemp(join(tmpdir(), "todoi-emails-"));
    const fetch = ok();
    const send = createMailer({ DEV: true, EMAIL_SEND: "resend", RESEND_API_KEY: "re_test", EMAIL_FROM: FROM, EMAIL_DIR: dir }, { fetch, log: () => undefined });
    await send({ ...message, to: "email-x1@example.test" });
    expect(fetch).not.toHaveBeenCalled();
    expect((await readdir(dir)).filter((f) => f.endsWith(".json"))).toHaveLength(1);
  });

  it("names the reason it doesn't send", () => {
    // Without a key, the opt-in wouldn't help: the reason names the key
    expect(emailTransport({ DEV: true })).toEqual({ sending: false, reason: "RESEND_API_KEY, SMTP2GO_API_KEY and SMTP_HOST are unset" });
    expect(emailTransport({ DEV: true, RESEND_API_KEY: "re_test" })).toEqual({ sending: false, reason: "development sends only with EMAIL_SEND=resend" });
    expect(emailTransport({ DEV: true, EMAIL_SEND: "resend" })).toEqual({ sending: false, reason: "RESEND_API_KEY is unset" });
    expect(emailTransport({ DEV: true, EMAIL_SEND: "resend", RESEND_API_KEY: "re_test" })).toEqual({ sending: true, service: "resend", label: "Resend" });
    expect(emailTransport({ DEV: false })).toEqual({ sending: false, reason: "RESEND_API_KEY, SMTP2GO_API_KEY and SMTP_HOST are unset" });
    expect(emailTransport({ DEV: false, RESEND_API_KEY: "re_test" })).toEqual({ sending: true, service: "resend", label: "Resend" });
  });

  it("goes through a mail server when that is what is set up, and through Resend when both are, unless EMAIL_SEND says otherwise", () => {
    const smtp = { SMTP_HOST: "mail.example.com" };
    expect(emailTransport({ DEV: false, ...smtp })).toEqual({ sending: true, service: "smtp", label: "SMTP (mail.example.com:587)" });
    expect(emailTransport({ DEV: false, ...smtp, RESEND_API_KEY: "re_test" })).toMatchObject({ service: "resend" });
    expect(emailTransport({ DEV: false, ...smtp, RESEND_API_KEY: "re_test", EMAIL_SEND: "smtp" })).toMatchObject({ service: "smtp" });
    // Naming a service that isn't set up never falls back to the other one
    expect(emailTransport({ DEV: false, RESEND_API_KEY: "re_test", EMAIL_SEND: "smtp" })).toEqual({ sending: false, reason: "SMTP_HOST is unset" });
    expect(emailTransport({ DEV: true, ...smtp })).toEqual({ sending: false, reason: "development sends only with EMAIL_SEND=smtp" });
    expect(emailTransport({ DEV: true, ...smtp, EMAIL_SEND: "smtp" })).toMatchObject({ sending: true, service: "smtp" });
  });
});
