import { afterEach, describe, expect, it, vi } from "vitest";

import { createMailer, EmailNotSent, emailTransport } from "./transport";

const message = { to: "robin@todoi.org", subject: "Reset your todoi password", html: "<p>hi</p>", text: "hi\n" };
/** A production server with a key (it is fake, and fetch is stubbed in every test) */
const LIVE = { DEV: false, SMTP2GO_API_KEY: "api-test", EMAIL_FROM: "Todoi <no-reply@todoi.org>", EMAIL_REPLY_TO: "info@todoi.org", EMAIL_DIR: "unused" } as const;
const answers = (body: unknown, status = 200) => vi.fn(async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));
const taken = () => answers({ request_id: "r1", data: { succeeded: 1, failed: 0, failures: [], email_id: "1abc-2def" } });
const posted = (fetch: ReturnType<typeof answers>) => {
  const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
  return { url, headers: init.headers, body: JSON.parse(init.body as string) as unknown };
};
afterEach(() => vi.restoreAllMocks());

describe("the SMTP2GO service", () => {
  it("posts one email with the key, the sender, the reply address and both parts, and logs SMTP2GO's id", async () => {
    const fetch = taken();
    const log = vi.fn();
    await createMailer(LIVE, { fetch, log })(message);
    expect(fetch).toHaveBeenCalledOnce();
    expect(posted(fetch)).toEqual({
      url: "https://api.smtp2go.com/v3/email/send",
      headers: { "X-Smtp2go-Api-Key": "api-test", "Content-Type": "application/json" },
      body: { sender: "Todoi <no-reply@todoi.org>", to: ["robin@todoi.org"], subject: message.subject, html_body: message.html, text_body: message.text, custom_headers: [{ header: "Reply-To", value: "info@todoi.org" }] },
    });
    expect(log).toHaveBeenCalledWith("Email to robin@todoi.org → SMTP2GO 1abc-2def");
  });

  it("posts to the region set, files as base64, and to the email's own reply address", async () => {
    const fetch = taken();
    await createMailer({ ...LIVE, SMTP2GO_REGION: "eu2" }, { fetch, log: () => undefined })({ ...message, replyTo: "sam@todoi.org", attachments: [{ filename: "shot.png", content: new Uint8Array([0x89, 0x50, 0x4e, 0x47]), contentType: "image/png" }] });
    expect(posted(fetch)).toMatchObject({ url: "https://eu2-api.smtp2go.com/v3/email/send", body: { custom_headers: [{ header: "Reply-To", value: "sam@todoi.org" }], attachments: [{ filename: "shot.png", fileblob: "iVBORw==", mimetype: "image/png" }] } });
  });

  it("leaves the header out without a reply address", async () => {
    const fetch = taken();
    await createMailer({ ...LIVE, EMAIL_REPLY_TO: undefined }, { fetch, log: () => undefined })(message);
    expect(posted(fetch).body).not.toHaveProperty("custom_headers");
  });

  it("counts an email it answers 200 for but didn't take as not sent", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const log = vi.fn();
    await expect(createMailer(LIVE, { fetch: answers({ request_id: "r1", data: { succeeded: 0, failed: 1, failures: ["sender not verified"] } }), log })(message)).rejects.toEqual(new EmailNotSent("the mail service refused it"));
    expect(error).toHaveBeenCalledWith('SMTP2GO refused an email (200): ["sender not verified"]');
    expect(log).not.toHaveBeenCalled();
  });

  it("turns a refusal or no answer into a short reason, and logs SMTP2GO's own", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    // As the API answers a key it doesn't know
    await expect(createMailer(LIVE, { fetch: answers({ request_id: "r1", data: { error: "An API User matching the passed 'api_key' was not found", error_code: "E_ApiResponseCodes.API_EXCEPTION" } }, 400) })(message)).rejects.toThrow("the mail service refused it");
    expect(error.mock.calls[0]![0]).toBe("SMTP2GO refused an email (400): An API User matching the passed 'api_key' was not found");
    await expect(createMailer(LIVE, { fetch: answers("<html>", 502) })(message)).rejects.toThrow("the mail service refused it");
    await expect(createMailer(LIVE, { fetch: answers({}, 429) })(message)).rejects.toThrow("too many emails at once");
    await expect(createMailer(LIVE, { fetch: async () => { throw new TypeError("fetch failed"); } })(message)).rejects.toThrow("the mail service didn't answer");
  });
});

describe("switching between services", () => {
  const all = { RESEND_API_KEY: "re_test", SMTP2GO_API_KEY: "api-test", SMTP_HOST: "mail.example.com" };

  it("takes only EMAIL_SEND when several are set up, and Resend without it", () => {
    expect(emailTransport({ DEV: false, ...all })).toMatchObject({ service: "resend" });
    for (const service of ["resend", "smtp2go", "smtp"] as const) expect(emailTransport({ DEV: false, ...all, EMAIL_SEND: service })).toMatchObject({ sending: true, service });
  });

  it("sends through SMTP2GO in production when only its key is set, and in development only when EMAIL_SEND names it", () => {
    const key = { SMTP2GO_API_KEY: "api-test" };
    expect(emailTransport({ DEV: false, ...key })).toEqual({ sending: true, service: "smtp2go", label: "SMTP2GO" });
    expect(emailTransport({ DEV: true, ...key })).toEqual({ sending: false, reason: "development sends only with EMAIL_SEND=smtp2go" });
    // Naming a service that isn't set up never falls back to another one
    expect(emailTransport({ DEV: false, RESEND_API_KEY: "re_test", EMAIL_SEND: "smtp2go" })).toEqual({ sending: false, reason: "SMTP2GO_API_KEY is unset" });
  });
});
