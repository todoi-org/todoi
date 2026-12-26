import { createServer, type AddressInfo, type Server } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EmailNotSent } from "./service";
import { smtpServer } from "./smtp";
import { createMailer } from "./transport";

const message = { to: "robin@todoi.org", subject: "Prénom moved “Pricing page”", html: "<p>hi</p>", text: "hi\n" };

let server: Server | undefined;
afterEach(async () => {
  vi.restoreAllMocks();
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  server = undefined;
});

/** A mail server on this machine that writes down what it is told. `answers` replaces its reply to a command. */
async function mailServer(answers: Record<string, string> = {}, greeting = "220 mail.test ESMTP") {
  const said: string[] = [];
  let mail = "";
  server = createServer((socket) => {
    let buffer = "", data = false;
    const say = (line: string) => socket.write(`${line}\r\n`);
    socket.on("error", () => undefined);
    if (greeting) say(greeting);
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      for (let end = buffer.indexOf("\r\n"); end >= 0; end = buffer.indexOf("\r\n")) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (data) {
          if (line === ".") {
            data = false;
            say(answers.END ?? "250 2.0.0 Queued");
          } else mail += `${line}\n`;
          continue;
        }
        said.push(line);
        const command = line.split(" ")[0]!.toUpperCase();
        if (answers[command]) say(answers[command]);
        else if (command === "EHLO") say("250-mail.test\r\n250-8BITMIME\r\n250 AUTH PLAIN LOGIN");
        else if (command === "AUTH") say("235 2.7.0 Welcome");
        else if (command === "DATA") {
          data = true;
          say("354 Go on");
        } else if (command === "QUIT") socket.end("221 Bye\r\n");
        else say("250 OK");
      }
    });
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { said, mail: () => mail, config: { DEV: false, SMTP_HOST: "127.0.0.1", SMTP_PORT: port, SMTP_TLS: "none" as const, EMAIL_FROM: "Todoi <no-reply@todoi.org>", EMAIL_REPLY_TO: "info@todoi.org", EMAIL_DIR: "unused" } };
}

describe("a mail server over SMTP", () => {
  it("gets one email with the sender, the reply address, both parts and the files, after the log-in", async () => {
    const { said, mail, config } = await mailServer();
    const log = vi.fn();
    await createMailer({ ...config, SMTP_USER: "me", SMTP_PASSWORD: "sécret" }, { log })({ ...message, replyTo: "sam@todoi.org", attachments: [{ filename: "shot.png", content: new Uint8Array([0x89, 0x50, 0x4e, 0x47]), contentType: "image/png" }] });
    expect(said).toContain(`AUTH PLAIN ${Buffer.from("\0me\0sécret").toString("base64")}`);
    expect(said.filter((l) => /^(MAIL|RCPT)/.test(l)).map((l) => l.replace(/>.*/, ">"))).toEqual(["MAIL FROM:<no-reply@todoi.org>", "RCPT TO:<robin@todoi.org>"]);
    expect(mail()).toMatch(/^From: Todoi <no-reply@todoi\.org>$/m);
    expect(mail()).toMatch(/^To: robin@todoi\.org$/m);
    expect(mail()).toMatch(/^Reply-To: sam@todoi\.org$/m);
    expect(mail()).toMatch(/^Subject: =\?UTF-8\?/m);
    expect(mail()).toContain("<p>hi</p>");
    expect(mail()).toMatch(/^Content-Type: text\/plain/m);
    expect(mail()).toMatch(/filename=shot\.png/);
    expect(mail()).toContain("iVBORw==");
    // The Message-ID is logged, which mail servers log too; the subject isn't
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/^Email to robin@todoi\.org → SMTP \(127\.0\.0\.1:\d+\) <.+@todoi\.org>$/));
  });

  it("needs no log-in, and answers go to EMAIL_REPLY_TO", async () => {
    const { said, mail, config } = await mailServer();
    await createMailer(config, { log: () => undefined })(message);
    expect(said.some((l) => l.startsWith("AUTH"))).toBe(false);
    expect(mail()).toMatch(/^Reply-To: info@todoi\.org$/m);
  });

  it("never sends the password or the email in plain text unless told to: without STARTTLS it stops", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { said, config } = await mailServer({ STARTTLS: "502 Not here" });
    await expect(createMailer({ ...config, SMTP_TLS: "starttls", SMTP_USER: "me", SMTP_PASSWORD: "secret" })(message)).rejects.toThrow(EmailNotSent);
    expect(said.some((l) => /^(AUTH|MAIL|DATA)/.test(l))).toBe(false);
    expect(error).toHaveBeenCalledOnce();
  });

  it("turns a refusal, a busy server and no answer into a short reason, with the server's own in the log", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const attempt = async (answers: Record<string, string>) => {
      const { config } = await mailServer(answers);
      const failed = await createMailer({ ...config, SMTP_USER: "me", SMTP_PASSWORD: "topsecret" })(message).then(() => null, (e: Error) => e);
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      return failed;
    };
    expect(await attempt({ AUTH: "535 5.7.8 Wrong password" })).toEqual(new EmailNotSent("the mail service refused it"));
    expect(await attempt({ RCPT: "550 5.1.1 No such person" })).toEqual(new EmailNotSent("the mail service refused it"));
    expect(await attempt({ RCPT: "451 4.7.1 Greylisted" })).toEqual(new EmailNotSent("the mail service is busy, try again in a minute"));
    const { config } = await mailServer();
    await new Promise<void>((resolve) => server!.close(() => resolve()));
    await expect(createMailer(config)(message)).rejects.toEqual(new EmailNotSent("the mail service didn't answer"));
    const logged = error.mock.calls.map(([line]) => String(line));
    expect(logged[0]).toMatch(/^The mail server 127\.0\.0\.1:\d+ didn't take an email \(EAUTH 535\): .*Wrong password/);
    expect(logged[1]).toContain("No such person");
    expect(logged.join()).not.toContain("topsecret");
  });
});

describe("the server's port and encryption", () => {
  it("defaults to STARTTLS on 587, and to TLS on 465", () => {
    const at = (c: Parameters<typeof smtpServer>[0]) => smtpServer({ SMTP_HOST: "smtp.example.com", ...c });
    expect(at({})).toEqual({ host: "smtp.example.com", port: 587, tls: "starttls" });
    expect(at({ SMTP_PORT: 465 })).toMatchObject({ port: 465, tls: "tls" });
    expect(at({ SMTP_TLS: "tls" })).toMatchObject({ port: 465, tls: "tls" });
    expect(at({ SMTP_PORT: 25 })).toMatchObject({ port: 25, tls: "starttls" });
    expect(at({ SMTP_PORT: 1025, SMTP_TLS: "none" })).toMatchObject({ port: 1025, tls: "none" });
  });
});
