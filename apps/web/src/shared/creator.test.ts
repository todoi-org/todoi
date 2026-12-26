import { describe, expect, it } from "vitest";

import { creatorSchema, readAuthor, sameWho, writeAuthor } from "./creator";

const members: Record<string, string> = { robin: "u1", "robin ito": "u1", martin: "u2", claude: "u3" };
const team = (name: string) => (name.toLowerCase() === "claude" ? undefined : members[name.replace(/^@/, "").toLowerCase()]);
const withClaude = (name: string) => members[name.replace(/^@/, "").toLowerCase()];

describe("a file's author", () => {
  it.each([
    ["robin", { userId: "u1" }],
    ["@robin", { userId: "u1" }],
    ["Robin  Ito", { userId: "u1" }],
    ["Claude", { agent: "Claude" }],
    ["claude opus 5.5", { agent: "claude opus 5.5" }],
    ["Claude Code", { agent: "Claude Code" }],
    ["GPT-5.2", { agent: "GPT-5.2" }],
    ["Agent Hermes", { agent: "Hermes" }],
    ["Agent", { agent: "" }],
    ["robin with Claude Opus 5.5", { userId: "u1", agent: "Claude Opus 5.5" }],
    ["Sam with Agent Hermes", { name: "Sam", agent: "Hermes" }],
    // A person's name that starts like an agent's
    ["Claude Monet", { name: "Claude Monet" }],
    ["Sam", { name: "Sam" }],
    ["  ", null],
  ])("reads %j", (text, who) => expect(readAuthor(text, team)).toEqual(who));

  it("takes a member's name before an agent's", () => expect(readAuthor("Claude", withClaude)).toEqual({ userId: "u3" }));

  it("writes what it reads back, whoever is in the Project", () => {
    for (const memberOf of [team, withClaude])
      for (const [who, person] of [[{ userId: "u1" }, "robin"], [{ agent: "Claude" }, null], [{ agent: "Hermes" }, null], [{ agent: "" }, null], [{ userId: "u2", agent: "Hermes" }, "Martin"], [{ userId: "u2", agent: "" }, "Martin"], [{ name: "Sam", agent: "Claude" }, "Sam"]] as const)
        expect(readAuthor(writeAuthor(who, person, memberOf)!, memberOf)).toEqual(who);
    expect(writeAuthor({ agent: "Claude" }, null, team)).toBe("Claude");
    expect(writeAuthor({ agent: "Claude" }, null, withClaude)).toBe("Agent Claude");
  });
});

describe("an edit's creator", () => {
  it("needs a person or an agent, and one kind of person", () => {
    expect(creatorSchema.safeParse({}).success).toBe(false);
    expect(creatorSchema.safeParse({ name: "  " }).success).toBe(false);
    expect(creatorSchema.safeParse({ userId: "u1", name: "Robin" }).success).toBe(false);
    expect(creatorSchema.safeParse({ agent: "x".repeat(81) }).success).toBe(false);
    expect(creatorSchema.parse({ agent: " Agent  Claude " })).toEqual({ agent: "Claude" });
  });
  it("tells an unnamed agent from none", () => {
    expect(sameWho({ userId: "u1", agent: "" }, { userId: "u1" })).toBe(false);
    expect(sameWho({ agent: "claude" }, { agent: "Claude" })).toBe(true);
  });
});
