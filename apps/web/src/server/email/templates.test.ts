import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { changeEmailEmail, escapeHtml, loginLinkEmail, notificationEmail, passwordResetEmail, projectInviteEmail, verifyEmailEmail, wrapText } from "./templates";

const sample = (name: string) => readFileSync(new URL(`./samples/${name}`, import.meta.url), "utf8");
const OLD = "robin@example.com";
const NEW = "robin@example.org";
const invite = (over: Partial<Parameters<typeof projectInviteEmail>[0]> = {}) =>
  projectInviteEmail({ email: OLD, inviterName: "Sam Vale", inviterEmail: "sam@example.com", projectName: "Website", role: "editor", message: "The shop and the public pages for both dealers. You take the pages.", url: "https://tasks.example.com/invite/2e6a94f0b1c7d538", expiresAt: new Date("2026-12-08T10:00:00Z"), ...over });

describe("account emails", () => {
  it("reproduce Design's four HTML files with their sample values", () => {
    expect(passwordResetEmail({ email: OLD, url: "https://tasks.example.com/reset/9f2c41e8b7d04a61" }).html).toBe(sample("password-reset.html"));
    expect(verifyEmailEmail({ email: OLD, url: "https://tasks.example.com/verify/4b81e0c35a9f27d6" }).html).toBe(sample("verify-email.html"));
    expect(changeEmailEmail({ oldEmail: OLD, newEmail: NEW, url: "https://tasks.example.com/confirm-email/c07d59a1e3b84f62" }).html).toBe(sample("change-email.html"));
    expect(invite().html).toBe(sample("project-invite.html"));
  });

  it("render the login link email in the same style, with its sample values", () => {
    const login = loginLinkEmail({ email: OLD, url: "https://tasks.example.com/login-link?token=Vq3kT8xLm2RbN7cYh4PwZs6EuA1dGf9J" });
    expect(login.html).toBe(sample("login-link.html"));
    expect(login.subject).toBe("Your Todoi login link");
    expect(login.html).toContain('href="https://tasks.example.com/login-link?token=Vq3kT8xLm2RbN7cYh4PwZs6EuA1dGf9J"');
    expect(login.text.split("\n\n").map((block) => block.split("\n")[0])).toEqual([
      "Log in to Todoi",
      `Use this link to log in as ${OLD}. No password needed.`,
      "Your login link:",
      "The link works once and expires in 15 minutes.",
      "Didn't ask for this? Ignore this email. Nobody can log in without the link,",
      "--",
    ]);
  });

  it("give the invite the plain-text part Design wrote, and its subject", () => {
    const [subjectLine, blank, ...body] = sample("project-invite.txt").split("\n");
    expect(blank).toBe("");
    expect(body.join("\n")).toBe(invite().text);
    expect(subjectLine).toBe('Subject: Sam Vale invited you to "Website" on Todoi');
    expect(invite().subject).toBe("Sam Vale invited you to “Website” on Todoi");
  });

  it("give the other three a plain-text part with the same copy in the same order", () => {
    const reset = passwordResetEmail({ email: OLD, url: "https://tasks.example.com/reset/abc" });
    expect(reset.subject).toBe("Reset your Todoi password");
    expect(reset.text).toBe(
      [
        "Reset your password",
        "",
        `We got a request to reset the password for ${OLD}.`,
        "",
        "Set a new password:",
        "https://tasks.example.com/reset/abc",
        "",
        "The link works once and expires in 1 hour.",
        "",
        "Didn't ask for this? Ignore this email. Your password stays the same.",
        "",
        "--",
        "You got this email because someone asked to reset the password for this",
        "address.",
        "Todoi - https://tasks.example.com",
        "",
      ].join("\n"),
    );
    const change = changeEmailEmail({ oldEmail: OLD, newEmail: NEW, url: "https://tasks.example.com/c" });
    expect(change.subject).toBe("Confirm your new email for Todoi");
    expect(change.text).toContain(`Confirm that you want to log in to Todoi with ${NEW} instead of\n${OLD}.`);
    expect(change.text).toContain(`Until you confirm, you log in with ${OLD}. The link expires in 24\nhours.`);
    const verify = verifyEmailEmail({ email: OLD, url: "https://tasks.example.com/v" });
    expect(verify.subject).toBe("Confirm your email for Todoi");
    expect(verify.text).toContain(`Confirm that ${OLD} is yours to finish setting up your Todoi\naccount.`);
    expect(verify.text.split("\n\n").map((block) => block.split("\n")[0])).toEqual(["Confirm your email", `Confirm that ${OLD} is yours to finish setting up your Todoi`, "Confirm your email:", "The link expires in 24 hours.", "Didn't create a Todoi account? Ignore this email and no account is set up.", "--"]);
  });

  it("escape every variable in the HTML and keep the text part literal", () => {
    const evil = invite({ inviterName: `Eve <script>alert("x")</script>`, projectName: "R&D <b>", message: "Click <a href='x'>here</a>", email: "a&b@example.com", url: 'https://tasks.example.com/i/x"onmouseover="y' });
    expect(evil.html).not.toContain("<script>");
    expect(evil.html).not.toContain("<b>R&D");
    expect(evil.html).toContain('Eve &lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; invited you to <span style="white-space:nowrap;">“R&amp;D &lt;b&gt;”</span>');
    expect(evil.html).toContain("&ldquo;Click &lt;a href=&#39;x&#39;&gt;here&lt;/a&gt;&rdquo;");
    expect(evil.html).toContain('href="https://tasks.example.com/i/x&quot;onmouseover=&quot;y"');
    expect(evil.html).toContain('The invitation is for <a class="dim" href="mailto:a&amp;b@example.com" style="color:#6b6b70;text-decoration:none;">a&amp;b@example.com</a>');
    expect(evil.subject).toBe(`Eve <script>alert("x")</script> invited you to “R&D <b>” on Todoi`);
    expect(evil.text).toContain(`    "Click <a href='x'>here</a>"`);
  });

  it("keep names on one line and drop the quote without a message", () => {
    const e = invite({ inviterName: "Sam\r\nBcc: someone@example.com", message: "  " });
    expect(e.subject).toBe("Sam Bcc: someone@example.com invited you to “Website” on Todoi");
    expect(e.html).not.toContain("&ldquo;");
    expect(e.text).not.toContain('    "');
  });

  it("name the role and what it allows, in a panel under the heading", () => {
    expect(invite({ role: "viewer" }).text).toContain("Your role in the Project: Viewer. You can open everything but change nothing.");
    const admin = invite({ role: "admin" }).html;
    expect(admin).toMatch(/>Your role in the Project<\/p><p class="ink"[^>]*>Admin<\/p><p class="dim"[^>]*>You can add and change Items, and manage members and settings\.<\/p>/);
    expect(admin.indexOf('class="panel"')).toBeLessThan(admin.indexOf('class="btn"'));
  });

  it("keep a short Project name and the date on one line, and let a long name wrap", () => {
    const short = invite();
    expect(short.html).toContain('invited you to <span style="white-space:nowrap;">“Website”</span></h1>');
    expect(short.html).toContain('expires on <span style="white-space:nowrap;">Dec 8, 2026</span>.');
    expect(short.text).toContain("Sam Vale invited you to “Website”\n");
    const name = "Quarterly planning for the dealers and the public pages";
    expect(invite({ projectName: name }).html).toContain(`invited you to “${name}”</h1>`);
  });

  it("make addresses links in their sentence's color, so Gmail doesn't paint them blue", () => {
    const mail = invite();
    expect(mail.html).toContain('(<a class="dim" href="mailto:sam@example.com" style="color:#6b6b70;text-decoration:none;">sam@example.com</a>)');
    expect(changeEmailEmail({ oldEmail: OLD, newEmail: NEW, url: "https://tasks.example.com/c" }).html).toContain(`with <a class="body" href="mailto:${NEW}" style="color:#3d3d42;text-decoration:none;font-weight:bold;">${NEW}</a> instead`);
    expect(mail.html).not.toMatch(/[^:]robin@helicopterseurope\.com(?!<\/a>|")/);
  });
});

describe("text helpers", () => {
  it("escape the five HTML specials", () => expect(escapeHtml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;"));
  it("wrap at 78 columns and keep long words whole", () => {
    expect(wrapText("a ".repeat(50).trim()).split("\n").map((l) => l.length)).toEqual([77, 21]);
    expect(wrapText(`see ${"x".repeat(90)} now`)).toBe(`see\n${"x".repeat(90)}\nnow`);
    expect(wrapText("one two", 78, "    ")).toBe("    one two");
  });
});

describe("notification emails", () => {
  const base = { actorName: "Sam Vale", itemKey: "WEB-7", itemTitle: "Order blades", projectName: "Website", url: "https://tasks.example.com/epd5vjxy38?item=WEB-7", settingsUrl: "https://tasks.example.com/settings?s=notifications" };

  it("use the Inbox item's title as the subject and link to the item", () => {
    const assigned = notificationEmail({ ...base, kind: "assignment" });
    expect(assigned.subject).toBe("Sam Vale assigned WEB-7 to you: Order blades");
    expect(assigned.text).toContain("Sam Vale assigned WEB-7: Order blades to you in Website.");
    expect(assigned.text).toContain("Open the Item:\nhttps://tasks.example.com/epd5vjxy38?item=WEB-7");
    expect(assigned.text.replace(/\s+/g, " ")).toContain("Turn off Assignments under Settings › Notifications › Email notifications (https://tasks.example.com/settings?s=notifications).");
    expect(assigned.html).toContain('<a class="link" href="https://tasks.example.com/settings?s=notifications" style="color:#3d3d42;text-decoration:underline;">Settings › Notifications › Email notifications</a>');
    expect(assigned.html).toContain('href="https://tasks.example.com/epd5vjxy38?item=WEB-7"');
    expect(notificationEmail({ ...base, itemKey: null, kind: "assignment" }).subject).toBe("Sam Vale assigned an Item to you: Order blades");
    expect(notificationEmail({ ...base, kind: "mention", excerpt: "x" }).subject).toBe("Sam Vale mentioned you on WEB-7: Order blades");
    expect(notificationEmail({ ...base, kind: "watch", excerpt: "x" }).subject).toBe("Sam Vale commented on WEB-7: Order blades");
  });

  it("shortens a long notification subject and keeps the full title in the message", () => {
    const itemTitle = "🚀".repeat(160);
    const mail = notificationEmail({ ...base, kind: "assignment", itemTitle });
    expect(Array.from(mail.subject)).toHaveLength(150);
    expect(mail.subject.endsWith("…")).toBe(true);
    expect(mail.text).toContain(itemTitle);
  });

  it("quote the comment on one line, shortened, escaped in HTML", () => {
    const long = `@robin <b>look</b>\n\n${"word ".repeat(200)}`;
    const mail = notificationEmail({ ...base, kind: "mention", excerpt: long });
    expect(mail.html).toContain("&lt;b&gt;look&lt;/b&gt;");
    expect(mail.html).not.toContain("<b>look</b>");
    expect(mail.text).toMatch(/"@robin <b>look<\/b> word[^"]*…"/);
    // The sentence above the quote names the author; no name under it, and only the item is bold.
    expect(mail.text).not.toContain("    Sam Vale");
    expect(mail.html).toContain("Sam Vale mentioned you in a Comment on <b>WEB-7: Order blades</b> in Website:</p>");
    // An assignment has no comment to quote.
    expect(notificationEmail({ ...base, kind: "assignment", excerpt: "ignored" }).text).not.toContain("ignored");
  });

  it("wrap a long link inside the card and end the inbox preview at the preheader", () => {
    const mail = notificationEmail({ ...base, kind: "assignment" });
    expect(mail.html).toContain('color:#6b6b70;text-decoration:underline;word-break:break-all;">https://tasks.example.com/epd5vjxy38?item=WEB-7</a>');
    expect(mail.html).toContain('padding:40px 40px 36px;word-break:break-word;"');
    expect(mail.html).toMatch(/class="pad band"[^>]*word-break:break-word;"/);
    expect(mail.html).toMatch(/Open WEB-7: Order blades in Website\.(&#847;&zwnj;&nbsp;){90}<\/span>/);
    expect(mail.html).toContain('<a class="link" href="https://tasks.example.com"');
  });

  it("put no expiry line in, unlike the account emails", () => {
    const mail = notificationEmail({ ...base, kind: "assignment" });
    expect(mail.text).not.toMatch(/expires/);
    // Without a caption the button ends the message; with one, the caption sits close under it.
    expect(mail.html).toContain('class="btnt" style="margin:0;"><tr><td class="btn"');
    expect(passwordResetEmail({ email: OLD, url: "https://tasks.example.com/reset/abc" }).html).toContain('class="btnt" style="margin:0 0 14px;"><tr><td class="btn"');
  });
});
