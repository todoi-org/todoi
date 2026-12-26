import { describe, expect, it } from "vitest";

import { disposableEmailMessage } from "../../shared/accountLinks";
import { domainOf, isDisposableAddress } from "./disposableEmail";

describe("disposable email addresses", () => {
  it("knows the classic throwaway providers, whatever the case or subdomain", () => {
    for (const address of ["someone@guerrillamail.com", "Someone@GuerrillaMail.com", "x@sharklasers.com", "x@mailinator.com", "x@yopmail.com", "x@10minutemail.com", "x@temp-mail.org", "x@mail.mailinator.com"]) {
      expect(isDisposableAddress(address), address).toBe(true);
    }
  });

  it("lets the big providers, company domains and unknown domains through", () => {
    for (const address of ["x@gmail.com", "x@outlook.com", "x@icloud.com", "x@proton.me", "x@gmx.de", "x@web.de", "x@posteo.de", "x@todoi.org", "x@some-small-company.example", "not-an-address", ""]) {
      expect(isDisposableAddress(address), address).toBe(false);
    }
  });

  it("takes the operator's additions and exceptions, subdomains included", () => {
    const lists = { block: ["spammy.example"], allow: ["mailinator.com"] };
    expect(isDisposableAddress("x@spammy.example", lists)).toBe(true);
    expect(isDisposableAddress("x@inbox.spammy.example", lists)).toBe(true);
    expect(isDisposableAddress("x@notspammy.example", lists)).toBe(false);
    expect(isDisposableAddress("x@mailinator.com", lists)).toBe(false);
    expect(isDisposableAddress("x@guerrillamail.com", lists)).toBe(true);
  });

  it("reads the domain after the last @, trimmed and lowercased", () => {
    expect(domainOf("a@b@Example.COM ")).toBe("example.com");
    expect(domainOf("x@example.com.")).toBe("example.com");
    expect(domainOf("x@")).toBeNull();
    expect(domainOf("x")).toBeNull();
  });

  it("points the refused person to another provider, and to the social log-ins that are on", () => {
    const off = [{ name: "GitHub", available: false }, { name: "Google", available: false }];
    expect(disposableEmailMessage(off)).toBe("Temporary email addresses can't be used for an account. Please use an address from another email provider that you'll keep, so your log-in links and invites reach you.");
    expect(disposableEmailMessage([{ name: "GitHub", available: true }, { name: "Google", available: true }])).toContain("that you'll keep, or continue with GitHub or Google, so");
    expect(disposableEmailMessage([{ name: "GitHub", available: false }, { name: "Google", available: true }])).toContain("or continue with Google,");
  });
});
