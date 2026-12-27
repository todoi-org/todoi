import { describe, expect, it } from "vitest";

import { aiSays, creatorSchema, keepAgentFacts, MAX_CHAIN, readCredit, sameWho, writeCredit, type CreatorWho } from "./creator";

const members: Record<string, string> = { robin: "u1", "robin ito": "u1", martin: "u2", claude: "u3" };
const team = (name: string) => (name.toLowerCase() === "claude" ? undefined : members[name.replace(/^@/, "").toLowerCase()]);
const withClaude = (name: string) => members[name.replace(/^@/, "").toLowerCase()];
const readAuthor = (author: string, memberOf: (name: string) => string | undefined) => readCredit({ author, agent: null }, memberOf).who;
const writeAuthor = (who: CreatorWho, person: string | null) => writeCredit(who, person).author;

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
    ["agent Hermes", { agent: "Hermes" }],
    ["agent Claude", { agent: "Claude" }],
    ["Agent", { agent: "" }],
    ["agent", { agent: "" }],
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
        expect(readAuthor(writeAuthor(who, person)!, memberOf)).toEqual(who);
  });

  it("writes the word before an agent on its own, known by name or not", () => {
    expect(writeAuthor({ agent: "Claude" }, null)).toBe("agent Claude");
    expect(writeAuthor({ agent: "Hermes" }, null)).toBe("agent Hermes");
    expect(writeAuthor({ agent: "" }, null)).toBe("agent");
    expect(writeAuthor({ userId: "u1", agent: "Claude" }, "robin")).toBe("robin with Claude");
    expect(writeAuthor({ userId: "u1", agent: "" }, "robin")).toBe("robin with agent");
    expect(writeAuthor({ userId: "u1" }, "robin")).toBe("robin");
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

describe("an agent's model and who answers for it", () => {
  it.each([
    ["agent Hermes using Claude Opus 5.6 for robin", { agent: "Hermes", model: "Claude Opus 5.6", for: [{ userId: "u1" }] }],
    ["Agent Hermes FOR @robin", { agent: "Hermes", for: [{ userId: "u1" }] }],
    ["agent Hermes using GPT-5", { agent: "Hermes", model: "GPT-5" }],
    ["agent Scout for Zoe", { agent: "Scout", for: [{ name: "Zoe" }] }],
    // Only a value that starts with the word is read further. After "with" the person is already named, and a bare
    // name says nothing of who answers: the rest is the agent's name, as written.
    ["robin with Claude for Chrome", { userId: "u1", agent: "Claude for Chrome" }],
    ["robin with Hermes using Claude Opus 5.6", { userId: "u1", agent: "Hermes using Claude Opus 5.6" }],
    ["Sam with agent Hermes for martin", { name: "Sam", agent: "Hermes for martin" }],
    ["Claude for Chrome", { name: "Claude for Chrome" }],
    ["Copilot using GPT-5", { name: "Copilot using GPT-5" }],
    // A model's name may hold the word: after a model, "for" counts only before an agent, a member or an @name.
    ["agent Hermes using Claude for Chrome", { agent: "Hermes", model: "Claude for Chrome" }],
    ["agent Hermes using Claude for Chrome for robin", { agent: "Hermes", model: "Claude for Chrome", for: [{ userId: "u1" }] }],
    ["agent Hermes using Gemini for Workspace for agent Scout using Claude for Chrome for @Zoe", { agent: "Hermes", model: "Gemini for Workspace", for: [{ agent: "Scout", model: "Claude for Chrome" }, { name: "Zoe" }] }],
    ["agent Hermes using GPT-5 for Zoe", { agent: "Hermes", model: "GPT-5 for Zoe" }],
    ["agent Hermes using GPT-5 for @Zoe", { agent: "Hermes", model: "GPT-5", for: [{ name: "Zoe" }] }],
    // An agent answers for an agent; the person, when one is named, ends the chain.
    ["agent Scout for agent Hermes", { agent: "Scout", for: [{ agent: "Hermes" }] }],
    ["agent Scout using Claude Haiku 5.5 for agent Hermes using Claude Opus 5.6 for Martin", { agent: "Scout", model: "Claude Haiku 5.5", for: [{ agent: "Hermes", model: "Claude Opus 5.6" }, { userId: "u2" }] }],
    // Whatever follows a person is their name; an agent that comes round again ends the chain.
    ["agent Hermes for Robin for Life", { agent: "Hermes", for: [{ name: "Robin for Life" }] }],
    ["agent Scout for agent Hermes for agent scout for robin", { agent: "Scout", for: [{ agent: "Hermes" }] }],
    // A bare well-known name is read as before: the words aren't looked for in it.
    ["Claude Opus 5.6", { agent: "Claude Opus 5.6" }],
    ["agent for robin", { agent: "", for: [{ userId: "u1" }] }],
  ])("reads %j", (text, who) => expect(readAuthor(text, team)).toEqual(who));

  it("follows a chain of agents no further than its limit", () => {
    const long = `agent A0 ${Array.from({ length: 8 }, (_, i) => `for agent A${i + 1}`).join(" ")} for robin`;
    const who = readAuthor(long, team)!;
    expect(who.for).toHaveLength(MAX_CHAIN);
    expect(who.for!.at(-1)).toEqual({ agent: `A${MAX_CHAIN}` });
  });

  it("keeps who answers when the same agent is written again, each person with the @ that marks one", () => {
    const { who, answers } = readCredit({ author: "agent Hermes using  Claude Opus 5.6 for agent Scout for Robin", agent: null }, team);
    expect(answers).toBe(" for agent Scout for @Robin");
    expect(writeCredit(who!, null, answers)).toEqual({ author: "agent Hermes using Claude Opus 5.6 for agent Scout for @Robin", agent: null });
    // Beside a person only an @ or the word says who answers: "Hermes for robin" would be one agent's name there.
    for (const line of ["agent Hermes for robin", "agent Hermes using Claude Opus 5.6 for robin", "agent Hermes using Claude Opus 5.6 for agent Scout using GPT-6 for robin"]) {
      const solo = readCredit({ author: line, agent: null }, team);
      expect(readCredit(writeCredit(solo.who!, "Sam", solo.answers), team).who).toEqual({ ...solo.who, name: "Sam" });
    }
    for (const plain of ["robin", "agent Hermes", "robin with Claude", "robin with Claude for Chrome", "Claude for Chrome", "Claude Opus 5.6", "A report for the board"]) expect(readCredit({ author: plain, agent: null }, team).answers).toBe("");
    // A line that isn't in the explicit form comes back word for word.
    for (const [said, person] of [["robin with Claude for Chrome", "robin"], ["robin with Hermes using Claude Opus 5.6", "robin"]] as const) expect(writeAuthor(readAuthor(said, team)!, person)).toBe(said);
    const model = readCredit({ author: "agent Hermes using Claude for Chrome for robin", agent: null }, team);
    expect(writeCredit(model.who!, null, model.answers).author).toBe("agent Hermes using Claude for Chrome for @robin");
  });

  it("writes a name that would read as something else so that it can't", () => {
    // A person called Gemini, or Agent Smith, beside nobody or beside an agent that is known to be one.
    for (const name of ["Gemini", "Agent Smith", "Cursor"]) {
      expect(writeCredit({ name }, name)).toEqual({ author: `@${name}`, agent: null });
      expect(readCredit(writeCredit({ name }, name), team).who).toEqual({ name });
      expect(readCredit(writeCredit({ name, agent: "Scout" }, name, "", true), team).who).toEqual({ name, agent: "Scout" });
      expect(readCredit(writeCredit({ name, agent: "Scout", model: "GPT-6" }, name), team).who).toEqual({ name, agent: "Scout", model: "GPT-6" });
    }
    // One agent, not Claude who answers to Chrome: named beside the word alone.
    for (const who of [{ agent: "Claude for Chrome" }, { agent: "Claude for Chrome", model: "Claude Opus 5.6" }] as CreatorWho[]) {
      const text = writeCredit(who, null);
      expect(text.author).toBe("agent");
      expect(readCredit(text, team)).toEqual({ who, answers: "", orphan: false });
      expect(readCredit(writeCredit(who, null, " for @robin"), team).who).toEqual({ ...who, for: [{ userId: "u1" }] });
    }
  });

  it("stays with the agent through a correction, beside another person too, and goes when another agent is named", () => {
    const was = { agent: "Hermes", model: "Claude Opus 5.6", for: [{ userId: "u1" }], ai: { provider: "Claude", model: "Opus", version: "5.6" } };
    const { agent: _agent, ...facts } = was;
    expect(keepAgentFacts({ agent: "hermes" }, was)).toEqual({ agent: "hermes", ...facts });
    expect(keepAgentFacts({ userId: "u2", agent: "hermes" }, was)).toEqual({ userId: "u2", agent: "hermes", ...facts });
    expect(keepAgentFacts({ name: "Zoe", agent: "Hermes" }, was)).toEqual({ name: "Zoe", agent: "Hermes", ...facts });
    expect(keepAgentFacts({ agent: "Scout" }, was)).toEqual({ agent: "Scout" });
    expect(keepAgentFacts({ userId: "u2" }, was)).toEqual({ userId: "u2" });
    expect(keepAgentFacts({ agent: "Hermes" }, null)).toEqual({ agent: "Hermes" });
    expect(sameWho(was, { agent: "Hermes" })).toBe(false);
    expect(sameWho(was, { ...was, agent: "hermes" })).toBe(true);
    expect(sameWho(was, { ...was, ai: { ...was.ai, version: "5.5" } })).toBe(false);
  });

  it("gives way to a new AI said for the same agent, label and parts together", () => {
    const was = { userId: "u1", agent: "Scout", model: "Claude Opus 5.6", ai: { provider: "Claude", model: "Opus", version: "5.6" } };
    expect(keepAgentFacts({ userId: "u1", agent: "Scout", model: "GPT-6 Luna" }, was)).toEqual({ userId: "u1", agent: "Scout", model: "GPT-6 Luna" });
    expect(keepAgentFacts({ userId: "u1", agent: "Scout", ai: { provider: "GPT", model: "Luna", version: "6" } }, was)).toEqual({ userId: "u1", agent: "Scout", model: "GPT Luna 6", ai: { provider: "GPT", model: "Luna", version: "6" } });
  });
});

describe("a line with more than one \"with\"", () => {
  it.each([
    // The word says an agent worked alone, whatever its AI is called.
    ["agent Scout using Claude Opus with thinking 5.6", { agent: "Scout", model: "Claude Opus with thinking 5.6" }],
    ["agent Scout using Opus with thinking for @martin", { agent: "Scout", model: "Opus with thinking", for: [{ userId: "u2" }] }],
    ["robin with Claude Opus 5.6 with thinking", { userId: "u1", agent: "Claude Opus 5.6 with thinking" }],
    ["Sam with Claude Opus with thinking", { name: "Sam", agent: "Claude Opus with thinking" }],
    // A person called With, and a member whose name has the word, or starts with "agent".
    ["J. With with Claude", { name: "J. With", agent: "Claude" }],
    ["Work with Us with Claude", { userId: "u4", agent: "Claude" }],
    ["Agent Smith with Claude", { userId: "u5", agent: "Claude" }],
  ])("reads %j", (author, who) => expect(readCredit({ author, agent: null }, (name) => ({ "work with us": "u4", "agent smith": "u5" })[name.toLowerCase()] ?? team(name)).who).toEqual(who));

  it("is written so that it reads back the same", () => {
    const model = "Claude Opus with thinking 5.6";
    for (const [who, person] of [[{ agent: "Scout", model }, null], [{ name: "Sam", agent: model }, "Sam"], [{ name: "Sam", agent: "Scout", model }, "Sam"], [{ name: "Agent Smith", agent: "Claude" }, "Agent Smith"], [{ name: "Agent Smith", agent: "Scout", model }, "Agent Smith"], [{ name: "agent", agent: "" }, "agent"]] as const)
      expect(readCredit(writeCredit(who, person), () => undefined).who).toEqual(who);
  });
});

describe("a person with a separate agent (author-agent)", () => {
  const F = "robin with Claude Opus 5.6";
  it.each([
    [F, "Scout", { userId: "u1", agent: "Scout", model: "Claude Opus 5.6" }],
    [F, "Scout for @martin", { userId: "u1", agent: "Scout", model: "Claude Opus 5.6", for: [{ userId: "u2" }] }],
    [F, "Scout for agent Hermes for @martin", { userId: "u1", agent: "Scout", model: "Claude Opus 5.6", for: [{ agent: "Hermes" }, { userId: "u2" }] }],
    [F, "agent Scout for @Zoe Quill", { userId: "u1", agent: "Scout", model: "Claude Opus 5.6", for: [{ name: "Zoe Quill" }] }],
    ["Sam", "Scout", { name: "Sam", agent: "Scout" }],
    ["robin with Scout", "Scout", { userId: "u1", agent: "Scout" }],
    // Without an @ or the word, "for" is part of the agent's name, whoever is in the Project.
    [F, "Claude for Chrome", { userId: "u1", agent: "Claude for Chrome", model: "Claude Opus 5.6" }],
    [F, "Scout for martin", { userId: "u1", agent: "Scout for martin", model: "Claude Opus 5.6" }],
    ["robin", "Scout using Claude Opus 5.6 for @martin", { userId: "u1", agent: "Scout", model: "Claude Opus 5.6", for: [{ userId: "u2" }] }],
  ])("reads %j and %j", (author, agent, who) => expect(readCredit({ author, agent }, team)).toMatchObject({ who, orphan: false }));

  it("credits nobody for an agent no person stands beside", () => {
    expect(readCredit({ author: null, agent: "Scout" }, team)).toEqual({ who: null, answers: "", orphan: true });
    expect(readCredit({ author: "agent Hermes", agent: "Scout" }, team)).toMatchObject({ who: { agent: "Hermes" }, orphan: true });
  });

  it("writes the companion only when there is more to say than the agent's name", () => {
    expect(writeCredit({ userId: "u1", agent: "Scout", model: "Claude Opus 5.6" }, "robin", " for @martin")).toEqual({ author: F, agent: "Scout for @martin" });
    expect(writeCredit({ userId: "u1", agent: "Scout" }, "robin", " for @martin")).toEqual({ author: "robin", agent: "Scout for @martin" });
    expect(writeCredit({ userId: "u1", agent: "Scout" }, "robin")).toEqual({ author: "robin with Scout", agent: null });
  });
});

describe("an AI's details", () => {
  const opus = { provider: "Claude", model: "Opus", version: "5.6" };
  it.each([
    ["Claude Opus 5.6", opus, "same"],
    ["claude-opus-5-6", opus, "same"],
    ["Claude", opus, "same"],
    ["Opus 5.6", opus, "same"],
    ["GPT-6 Luna", { provider: "GPT", model: "Luna", version: "6" }, "same"],
    ["Claude Opus 5.6", { provider: "Claude" }, "same"],
    ["Claude Opus 5.6", { model: "Opus", version: "5.6" }, "same"],
    ["Claude Opus 5.6", { provider: "Anthropic", model: "Opus", version: "5.6" }, "same"],
    ["Claude Opus 5.6", { ...opus, version: "5.5" }, "clash"],
    ["Claude Opus 5.1", { ...opus, version: "5.10" }, "clash"],
    ["Claude Opus 5.10", { ...opus, version: "5.1" }, "clash"],
    ["Claude Sonnet 5.6", opus, "clash"],
    ["GPT-6 Luna", opus, "clash"],
    ["Gemini", opus, "clash"],
    ["Sonnet 5.6", opus, "clash"],
    // A model id's release date is no part of its version.
    ["claude-opus-4-20250514", { provider: "Claude", model: "Opus", version: "4" }, "same"],
    ["claude-opus-4-5-20251101", { provider: "Claude", model: "Opus", version: "4.5" }, "same"],
    ["claude-opus-4-1-20250805", { provider: "Claude", model: "Opus", version: "4" }, "clash"],
    ["claude-opus-20250514", { provider: "Claude", model: "Opus", version: "4" }, "same"],
    ["gpt-6-2026-08-07", { provider: "GPT", version: "6" }, "same"],
    ["mistral-large-2411", { provider: "Mistral", model: "Large", version: "2411" }, "same"],
    ["mistral-large-2411", { provider: "Mistral", model: "Large", version: "2407" }, "clash"],
    ["Claude Opus 4", { provider: "Claude", model: "Opus", version: "4-20250514" }, "same"],
    // One AI's family is no other's, wherever the parts name theirs.
    ["Claude", { provider: "OpenAI", model: "GPT-5" }, "clash"],
    ["Gemini", { provider: "Anthropic", model: "Claude Opus", version: "4.5" }, "clash"],
    ["ChatGPT", { provider: "Anthropic", model: "Claude Opus", version: "4.5" }, "clash"],
    ["ChatGPT", { provider: "OpenAI", model: "GPT-5" }, "same"],
    // The maker's own name again, or a date the label doesn't have, isn't another model.
    ["Mistral Medium 3.1", { provider: "Mistral", model: "mistral-medium-2508" }, "same"],
    ["DeepSeek V3.2 Exp", { provider: "DeepSeek", model: "DeepSeek V3.2" }, "same"],
    ["DeepSeek V3.2", { provider: "DeepSeek", model: "DeepSeek V3.1" }, "clash"],
    // Nor is a size or a context window: it's more about the model, unless the parts give another one.
    ["llama-3-70b", { provider: "Llama", version: "3" }, "same"],
    ["llama-3-70b", { provider: "Llama", version: "4" }, "clash"],
    ["llama-3.1-70b", { provider: "Llama", version: "3.1" }, "same"],
    ["Gemma-2-9b", { provider: "Gemma", version: "2" }, "same"],
    ["gpt-4-32k", { provider: "GPT", version: "4" }, "same"],
    ["claude-opus-5-6-1m", opus, "same"],
    ["Llama 70B", { provider: "Llama", version: "3" }, "same"],
    ["Llama 3", { provider: "Llama", model: "70B", version: "3" }, "same"],
    ["llama-3-70b", { provider: "Llama", model: "70B", version: "3" }, "same"],
    ["llama-3-8b", { provider: "Llama", model: "70B", version: "3" }, "clash"],
    ["Fable", { version: "5.6" }, "same"],
    ["Fable 5", { version: "5.6" }, "clash"],
    ["Sonnet 5.6", { model: "Opus", version: "5.6" }, "clash"],
    ["Claude 5.6", { provider: "Anthropic", model: "Opus", version: "5.6" }, "same"],
    ["Scout", opus, "other"],
    ["Cursor", opus, "other"],
    ["Claude Code", opus, "other"],
  ] as const)("says of %j beside %j: %s", (label, ai, says) => expect(aiSays(label, ai)).toBe(says));

  it("may come with an edit, as a label, in parts or both, and must agree", () => {
    expect(creatorSchema.parse({ userId: "u1", agent: "Scout", ai: opus })).toEqual({ userId: "u1", agent: "Scout", model: "Claude Opus 5.6", ai: opus });
    expect(creatorSchema.parse({ userId: "u1", ai: opus })).toEqual({ userId: "u1", agent: "Claude Opus 5.6", ai: opus });
    expect(creatorSchema.parse({ agent: "Hermes", model: "GPT-6 Luna" })).toEqual({ agent: "Hermes", model: "GPT-6 Luna" });
    // An agent's own name may hold a number, or the name of an AI.
    for (const agent of ["Scout 2", "Claude for Chrome", "Claude Code 2", "GPT Pilot"]) expect(creatorSchema.parse({ agent, ai: opus })).toEqual({ agent, model: "Claude Opus 5.6", ai: opus });
    // One that is the AI's name needs no label, and must be that AI.
    expect(creatorSchema.parse({ userId: "u1", agent: "Claude Opus 5.6", ai: opus })).toEqual({ userId: "u1", agent: "Claude Opus 5.6", ai: opus });
    expect(creatorSchema.safeParse({ userId: "u1", agent: "Claude Opus 5.5", ai: opus }).success).toBe(false);
    expect(creatorSchema.safeParse({ agent: "Scout 2", model: "Claude Opus 5.5", ai: opus }).success).toBe(false);
    // Another version of the same AI is no agent either, whichever maker's it is.
    expect(creatorSchema.safeParse({ name: "Robin", agent: "DeepSeek V3.2", ai: { provider: "DeepSeek", model: "V3.1" } }).success).toBe(false);
    expect(creatorSchema.safeParse({ name: "Robin", agent: "Llama 3.3", ai: { provider: "Llama", version: "3.1" } }).success).toBe(false);
    expect(creatorSchema.safeParse({ userId: "u1", agent: "Scout", model: "Claude Opus 5.6", ai: { ...opus, version: "5.5" } }).success).toBe(false);
    expect(creatorSchema.safeParse({ userId: "u1", ai: { version: "5.6" } }).success).toBe(false);
    expect(creatorSchema.safeParse({ userId: "u1", ai: { version: 5.6 } }).success).toBe(false);
    expect(creatorSchema.safeParse({ userId: "u1", ai: { ...opus, runId: "x" } }).success).toBe(false);
  });
});

it("never cuts a long name in the middle of a character", () => {
  const long = `${"a".repeat(79)}🚀 and more`;
  for (const author of [long, `agent ${long}`, `Sam with ${long}`, `agent Scout for @${long}`]) expect(JSON.stringify(readCredit({ author, agent: null }, () => undefined).who), author).not.toMatch(/\\ud[89a-f]/i);
});
