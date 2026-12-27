// Who an Item is said to be created by (items.creator): a person, an AI agent, or a person with an agent. It is what
// people and files say, kept beside what todoi recorded (items.created_by and the "added …" Log entry), which it never
// changes. A file says it in an Item's `author` field, and in `author-agent` when a separate agent helped a person:
// `author: Robin with Claude Opus 5.6, author-agent: Scout for @martin`. This module reads and writes that text; how a
// project file adds the details (`creator`) is projectDoc/credit.ts.
// Spec: docs/adr/0013-an-items-creator-is-said-not-recorded.md
import { z } from "zod";

/** The longest name of an agent, or of a person who isn't in the Project. */
export const CREATOR_NAME = 80;
/** The Item field a project file names its creator in (one of its custom fields, so every format carries it). */
export const AUTHOR_FIELD = "author";
/** The Item field that names the agent who helped the person in `author`, and who answers for it. */
export const AGENT_FIELD = "author-agent";

/**
 * Who answers for an agent: another agent, which may name its own model, or the person at the end of the
 * chain, a member's account, else a name.
 */
export type Responsible = { agent: string; model?: string } | { userId: string } | { name: string };
/** The AI behind a credit in its parts, as someone gave them: todoi never takes a label apart to guess them. */
export interface AiParts {
  /** The name readers see: "Claude", "GPT" */
  provider?: string;
  /** "Opus", "Luna" */
  model?: string;
  /** Text, never a number: "5.10" isn't 5.1 */
  version?: string;
}
export const AI_PARTS = ["provider", "model", "version"] as const;
/** What a file says about an agent after its name: `using` its model, `for` whoever answers for it. */
interface AgentFacts {
  /** The model it ran on, as written: "Claude Opus 5.6". It belongs to this Item: the agent may run on another tomorrow */
  model?: string;
  /** Who answers for it, nearest first: agents, then at most one person, who ends the chain */
  for?: Responsible[];
  /** That model in its parts, when they are known */
  ai?: AiParts;
}
/** A person and/or an agent. The person is a member's account, else a name. */
export interface CreatorWho extends AgentFacts {
  userId?: string;
  name?: string;
  /**
   * "Claude", "Scout": without the word "Agent". "" is an agent nobody named. When a person used an AI and no agent is
   * named, it is the AI's label ("Claude Opus 5.6") and `model` is absent
   */
  agent?: string;
}
/** The longest chain of agents answering for agents that todoi follows. */
export const MAX_CHAIN = 5;
export interface ItemCreator extends CreatorWho {
  /** Someone corrected it in todoi: who, and when (ISO) */
  edit?: { by: string; at: string };
}

/** The word a file puts before an agent that worked without a person: `author: agent Hermes`. */
export const AGENT_WORD = "agent";

const oneName = (s: string) => s.trim().replace(/\s+/g, " ");
/** A longer name than todoi keeps, cut between two characters: half of an emoji can't be stored. */
const cutName = (s: string) => s.slice(0, CREATOR_NAME).replace(/[\uD800-\uDBFF]$/, "");
/** "Agent Claude" and "Claude" are the same agent: todoi adds the word itself. */
export const agentName = (s: string) => oneName(s).replace(/^agent(\s+|$)/i, "");
const nameSchema = z.string().max(CREATOR_NAME).transform(oneName).pipe(z.string().min(1));

/** The AI's parts in their one form: said ones only, in order; null when none is. */
export function tidyAi(ai: { [K in (typeof AI_PARTS)[number]]?: string | null } | null | undefined): AiParts | null {
  const out: AiParts = {};
  for (const k of AI_PARTS) if (ai?.[k]?.trim()) out[k] = oneName(ai[k]);
  return Object.keys(out).length ? out : null;
}
/** The label an AI's parts make: "Claude Opus 5.6". A label someone wrote stays as written ("GPT-6 Luna"); null without a name to give. */
export const aiLabel = (ai: AiParts | null | undefined): string | null => (ai?.provider || ai?.model ? AI_PARTS.map((k) => ai[k]).filter(Boolean).join(" ") : null);

/**
 * A label's words and versions: "claude-opus-5-6" and "Claude Opus 5.6" are the same three. A model id's release date is
 * one of its own, never part of the version before it: "claude-opus-4-20250514", "gpt-6-2026-08-07", "mistral-large-2411".
 * So is a size or a context window: "llama-3-70b", "gpt-4-32k".
 */
const tokens = (s: string | undefined): string[] =>
  (s ?? "").normalize("NFC").toLowerCase()
    .replace(/\bchatgpt\b/g, "gpt")
    .replace(/(?<!\d)(20\d\d)[-_.](\d\d)[-_.](\d\d)(?!\d)/g, "$1$2$3")
    .replace(/(?<!\d)(\d{1,3})[-_](?=\d{1,3}(?![\d\p{L}]))/gu, "$1.")
    .match(/\p{L}+|(?:\d+x)?\d+(?:\.\d+)*[bkmt](?![\d\p{L}])|\d{4,}|\d+(?:\.\d+)*/gu) ?? [];
const isNumber = (t: string) => /^\d[\d.]*$/.test(t);
const isSize = (t: string) => /^\d.*[bkmt]$/.test(t);
const isDate = (t: string) => /^\d{4,}$/.test(t);
/** Names of AIs, not of products that run one: one of them in a label is never an agent's own name. */
const AI_FAMILY = new Set(["claude", "gemini", "gpt", "grok"]);
/** Words that make a product of an AI's name: "Claude Code", "Gemini CLI". */
const PRODUCT = new Set(["agent", "code", "cli", "build"]);
/**
 * What a label says beside an AI's parts: the `same` AI (in full, in part, or in the maker's own order), `other`, an
 * agent's own name ("Scout", "Cursor", "Claude Code"), or a `clash`, another version or model. todoi shows a clash
 * and never settles it by itself.
 */
export function aiSays(label: string, ai: AiParts): "same" | "other" | "clash" {
  // A date only the label has says nothing of the version the parts give.
  const dated = AI_PARTS.some((k) => tokens(ai[k]).some(isDate));
  const all = tokens(label).filter((t) => dated || !isDate(t)), left = [...all];
  const missing = (part: string | undefined) => tokens(part).filter((t) => {
    const at = left.indexOf(t);
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  });
  const provider = missing(ai.provider), maker = tokens(ai.provider);
  // The maker's name said again in the model, and a date the label doesn't have, are nothing the label contradicts.
  const rest = [...missing(ai.model), ...missing(ai.version)].filter((t) => !maker.includes(t) && !(isDate(t) && !all.some(isDate)));
  const words = left.filter((t) => !isNumber(t) && !isSize(t));
  // A version alone names no AI: only another version contradicts it.
  if (!aiLabel(ai)) return rest.length && left.some(isNumber) ? "clash" : "same";
  if (!left.some(isNumber) && words.length && (left.length === all.length ? !words.some((w) => AI_FAMILY.has(w)) : words.every((w) => PRODUCT.has(w)))) return "other";
  if ([isNumber, isSize].some((is) => rest.some(is) && left.some(is))) return "clash";
  if ([...provider, ...rest].some((t) => AI_FAMILY.has(t)) && words.some((w) => AI_FAMILY.has(w))) return "clash";
  // A family's name is no other model where the parts give none, or give the company's ("Anthropic" for "Claude").
  const others = ai.provider && !provider.length ? words : words.filter((w) => !AI_FAMILY.has(w));
  return rest.some((t) => !isNumber(t) && !isSize(t)) && others.length ? "clash" : "same";
}
/**
 * Whether a name is an AI's and nothing else ("Claude Opus 5.5"), so also another version of the one in the parts
 * ("DeepSeek V3.2" beside V3.1): not a product's ("Claude Code 2", "Cursor") or an agent's own ("Scout 2", "Claude for Chrome").
 */
function isAiName(name: string, ai: AiParts): boolean {
  const said = tokens(name), parts = tokens(aiLabel(ai) ?? undefined);
  if (said.some((t) => PRODUCT.has(t))) return false;
  return KNOWN_AGENT.test(name) ? said.some((t) => AI_FAMILY.has(t)) : said.some(isNumber) && said.some((t) => t.length > 1 && !isNumber(t) && !AI_FAMILY.has(t) && parts.includes(t));
}

/**
 * A credit whose AI is known by its parts, with the label they make where it has none: beside a named agent, or as the
 * AI a person used. An `agent` that is an AI's name is that label, so it gets no second one.
 */
function withAiLabel<T extends CreatorWho>(who: T): T {
  const label = who.model ?? aiLabel(who.ai);
  if (!label) return who;
  if (!who.agent) {
    const { model: _model, ...rest } = who;
    return { ...rest, agent: label } as T;
  }
  return who.model !== undefined || !who.ai || aiSays(who.agent, who.ai) === "same" || isAiName(who.agent, who.ai) ? who : { ...who, model: label };
}

/** Whether an AI's parts make a label no longer than any other name: a longer one would be cut, and then say something else than its parts. */
export const aiFits = (ai: AiParts | null | undefined): boolean => (aiLabel(ai)?.length ?? 0) <= CREATOR_NAME;
const aiSchema = z
  .strictObject({ provider: nameSchema.optional(), model: nameSchema.optional(), version: nameSchema.optional() })
  .refine((ai) => !!aiLabel(ai), "Name the AI's provider or model")
  .refine(aiFits, `The AI's provider, model and version take at most ${CREATOR_NAME} characters together`);
/** What an edit sends: at least a person or an agent. The agent's AI may come as a label (`model`), in parts (`ai`) or both. */
export const creatorSchema = z
  .strictObject({ userId: z.string().min(1).max(64).optional(), name: nameSchema.optional(), agent: z.string().max(CREATOR_NAME).transform(agentName).optional(), model: nameSchema.optional(), ai: aiSchema.optional() })
  .transform((c): CreatorWho => withAiLabel(c))
  .refine((c) => namesSomeone(c), "Pick a person or an agent")
  .refine((c) => !(c.userId && c.name), "Send userId or name, not both")
  .refine((c) => !c.ai || !(c.model ?? c.agent) || aiSays(c.model ?? c.agent!, c.ai) === "same", "The AI's name and its details (ai) say different things");

/** Whether it names anyone. */
export const namesSomeone = (c: ItemCreator | null | undefined): c is ItemCreator => !!(c && (c.userId || c.name || c.agent !== undefined));

const sameName = (a: string | undefined, b: string | undefined) => (a?.toLowerCase() ?? null) === (b?.toLowerCase() ?? null);
/** The same person and agent (an agent's name without case), saying the same about the agent's AI and who answers for it. */
export const sameWho = (a: CreatorWho, b: CreatorWho) =>
  (a.userId ?? null) === (b.userId ?? null) && (a.name ?? null) === (b.name ?? null) && sameName(a.agent, b.agent) && (a.model ?? null) === (b.model ?? null) && JSON.stringify(a.for ?? []) === JSON.stringify(b.for ?? []) && JSON.stringify(tidyAi(a.ai)) === JSON.stringify(tidyAi(b.ai));
/**
 * `next` with what was said about the agent's AI and who answers for it, while it still names that agent: beside
 * another person too, so correcting the person keeps the rest. Another agent brings its own facts. What
 * `next` says itself wins, and takes what it contradicts with it.
 */
export function keepAgentFacts<T extends CreatorWho>(next: T, was: CreatorWho | null | undefined): T {
  if (next.agent === undefined || was?.agent === undefined || !sameName(next.agent, was.agent)) return next;
  const agrees = (label: string | undefined, ai: AiParts | undefined) => !label || !ai || aiSays(label, ai) === "same";
  const model = next.model ?? (agrees(was.model, next.ai) ? was.model : undefined);
  const ai = next.ai ?? (agrees(next.model, was.ai) ? was.ai : undefined);
  const chain = next.for ?? was.for;
  return withAiLabel({ ...next, ...(model !== undefined ? { model } : {}), ...(chain ? { for: chain } : {}), ...(ai ? { ai } : {}) });
}

/** An agent known by its name alone, with its product, model or version: "Claude", "Claude Code", "Claude Opus 5.5". */
const KNOWN_AGENT = /^(github )?(claude|codex|copilot|cursor|gemini|chatgpt|gpt|devin|jules|aider|windsurf|cline|grok|opencode|antigravity)([ -](agent|code|cli|build|opus|sonnet|haiku|fable|pro|flash|mini|max|v?\d[\w.]*))*$/i;

/** Whether a name on its own is read as an agent's: "Claude", "agent Smith". A person called that is written with the @. */
export const readsAsAgent = (name: string): boolean => saysAgent(oneName(name)) || KNOWN_AGENT.test(oneName(name));
/** A product known by its name to be an agent ("Cursor", "Claude Code"), whatever AI it runs on. */
export const isKnownAgent = (name: string): boolean => KNOWN_AGENT.test(oneName(name));

/** The Item's `author` in a file's fields; null when it has none. */
export const authorIn = (fields: Readonly<Record<string, string>> | undefined): string | null => fields?.[AUTHOR_FIELD]?.trim() || null;

type MemberOf = (name: string) => string | undefined;
const personSaid = (s: string, memberOf: MemberOf): { userId: string } | { name: string } => {
  const userId = memberOf(s);
  return userId ? { userId } : { name: cutName(s.replace(/^@(?=\S)/, "")) };
};
/** Whether a line starts with the word, so an agent worked alone. A person whose name does ("Agent Smith") gets the @. */
const saysAgent = (line: string): boolean => /^agent( |$)/i.test(line);
/**
 * "robin with Claude Opus 5.6" as the person and what follows "with": the first one, since a model's name may hold the word
 * ("Opus with thinking"), unless a member's name does. In "J. With with Claude" the first belongs to the name.
 */
function splitWith(line: string, memberOf: MemberOf): { person: string; agent: string } | null {
  const splits = [...line.matchAll(/ with(?= \S)/gi)].map(({ index }) => ({ person: line.slice(0, index), agent: line.slice(index + " with ".length) }));
  const member = splits.find((s) => memberOf(s.person));
  return member ?? (saysAgent(line) ? null : (splits.find((s) => !/^with /i.test(s.agent)) ?? null));
}
/** Text after "for" that names someone wherever it stands: "agent Hermes", "@martin". */
const NAMES_ONE = /^(agent |@\S)/i;
/**
 * An agent as a file names it in the explicit form, where the value starts with the word: its name, then `using` its
 * model and `for` whoever answers for it, in that order: "agent Hermes using Claude Opus 5.6 for robin", "agent Scout for
 * agent Hermes for robin". After a model, a "for" counts only when an agent (`agent …`), a member or an `@name` follows:
 * anything else is the rest of the model's name ("Claude for Chrome"). A chain ends at the first person, at an agent
 * named before in it, or after MAX_CHAIN names. `answers` is the text from the "for" on, with the @ that marks a
 * person wherever it stands: a "for robin" read beside the word means nobody in `author-agent`.
 *
 * `beside` a person (`author-agent`), every "for" needs `agent …` or an `@name` after it, whoever is in the Project:
 * "Claude for Chrome" is an agent's name there, and every reader reads the field the same.
 */
function readAgent(text: string, memberOf: MemberOf, beside = false): { agent: string; answers: string } & AgentFacts {
  const one = (part: string): { agent: string; model: string; rest: string | null } => {
    const using = / using /i.exec(part);
    const fors = [...part.matchAll(/ for /gi)].map((m) => ({ index: m.index, rest: part.slice(m.index + m[0].length) }));
    const at = !beside && (!using || (fors[0] && fors[0].index < using.index)) ? fors[0] : fors.find((f) => NAMES_ONE.test(f.rest) || (!beside && !!memberOf(f.rest)));
    const head = at ? part.slice(0, at.index) : part;
    const model = / using /i.exec(head);
    return { agent: cutName(agentName(model ? head.slice(0, model.index) : head)), model: model ? cutName(oneName(head.slice(model.index + model[0].length))) : "", rest: at?.rest ?? null };
  };
  const first = one(text);
  const chain: Responsible[] = [];
  const seen = [first.agent.toLowerCase()];
  let left = first.rest, answers = "";
  while (left && chain.length < MAX_CHAIN) {
    if (!/^agent /i.test(left)) {
      chain.push(personSaid(left, memberOf));
      left = left.startsWith("@") ? left : `@${left}`;
      break;
    }
    const next = one(left);
    if (!next.agent || seen.includes(next.agent.toLowerCase())) break;
    seen.push(next.agent.toLowerCase());
    chain.push({ agent: next.agent, ...(next.model ? { model: next.model } : {}) });
    answers += ` for ${next.rest === null ? left : left.slice(0, left.length - next.rest.length - " for ".length)}`;
    left = next.rest;
  }
  if (left) answers += ` for ${left}`;
  return { agent: first.agent, ...(first.model ? { model: first.model } : {}), ...(chain.length ? { for: chain } : {}), answers };
}

/** A credit as text, in the two Item fields every format carries. */
export interface CreditText {
  /** `author` */
  author: string | null;
  /** `author-agent` */
  agent: string | null;
}
export const creditText = (fields: Readonly<Record<string, string>> | undefined): CreditText => ({ author: authorIn(fields), agent: fields?.[AGENT_FIELD]?.trim() || null });

/**
 * Who a file's credit names. `author`: "robin" (a member, by the name or @handle `memberOf` knows), "agent Hermes" (an
 * agent: the word, in any case, says so), "robin with Claude" (both), else a person by that name. In a value that starts
 * with the word, "using" names the agent's model and "for" whoever answers for it: "agent Hermes using Claude Opus 5.6
 * for robin". A well-known agent's name alone ("Claude") is still read as an agent, for lines written before the word was
 * the rule. After "with" the person is already named, and a bare name says nothing of who answers: there the rest is
 * the agent's name as written ("robin with Claude for Chrome"). A line that starts with the word names no person, whatever
 * its model is called ("agent Scout using Opus with thinking").
 *
 * `author-agent` names the agent who helped the person in `author`, so what follows "with" there is the AI's label:
 * "Robin with Claude Opus 5.6" and "Scout for @martin" is Robin with Scout, which ran on Claude Opus 5.6 and answers to
 * Martin. Beside the word alone (`author: agent`) it names the agent who worked without a person, for a name the word
 * can't hold: "agent Claude for Chrome" is Claude, who answers to Chrome. Without either nobody is credited for it:
 * `orphan` says so.
 */
export function readCredit(text: CreditText, memberOf: MemberOf): { who: CreatorWho | null; /** " for agent Hermes for @martin" */ answers: string; orphan: boolean } {
  const all = oneName(text.author ?? ""), companion = oneName(text.agent ?? "");
  if (!all) return { who: null, answers: "", orphan: !!companion };
  const both = splitWith(all, memberOf);
  const line = (): { who: CreatorWho; answers: string } => {
    if (memberOf(all)) return { who: personSaid(all, memberOf), answers: "" };
    if (both) return { who: { ...personSaid(both.person, memberOf), agent: cutName(agentName(both.agent)) }, answers: "" };
    if (saysAgent(all)) {
      const { answers, ...agent } = readAgent(all, memberOf);
      return { who: agent, answers };
    }
    return { who: KNOWN_AGENT.test(all) ? { agent: cutName(all) } : personSaid(all, memberOf), answers: "" };
  };
  const { who, answers } = line();
  if (!companion) return { who, answers, orphan: false };
  const { agent: label, ...person } = who;
  const named = person.userId !== undefined || person.name !== undefined;
  if (!named && all.toLowerCase() !== AGENT_WORD) return { who, answers, orphan: true };
  const { answers: theirs, ...helper } = readAgent(companion, memberOf, true);
  if (!helper.agent) return { who, answers, orphan: false };
  if (!named) return { who: helper, answers: theirs, orphan: false };
  // "Robin with Scout" beside `author-agent: Scout` names the agent twice, and no AI.
  const model = label && !sameName(label, helper.agent) ? label : helper.model;
  return { who: { ...person, ...helper, ...(model ? { model } : {}) }, answers: theirs, orphan: false };
}

/**
 * The text a file gets for it, which `readCredit` reads back as the same; `person` is how the file writes them and
 * `answers` who answers for the agent. An agent on its own always has the word before its name (`agent Claude`, `agent
 * Hermes`), so no reader has to know the name to tell what it is; after a person, "with" says it. An agent
 * beside a person goes in `author-agent` when there is more to say than its name (its AI, or who answers for it), or when
 * it is known to be an agent and no AI (`apart`): "Robin with Scout" alone could mean either. So does one on its own whose
 * name has a "for" in it, beside the word alone. A person whose name reads as an agent's ("Claude") gets the @.
 */
export function writeCredit(who: CreatorWho, person: string | null, answers = "", apart = false): CreditText {
  const alone = person && readsAsAgent(person) ? `@${person}` : person;
  if (who.agent === undefined) return { author: alone, agent: null };
  if (!person) {
    const facts = (who.model ? ` using ${who.model}` : "") + answers;
    return / for /i.test(who.agent) ? { author: AGENT_WORD, agent: who.agent + facts } : { author: `${AGENT_WORD} ${who.agent}`.trim() + facts, agent: null };
  }
  const named = saysAgent(person) ? `@${person}` : person;
  if (who.agent && (who.model || answers || apart)) return { author: who.model ? `${named} with ${who.model}` : alone, agent: who.agent + answers };
  return { author: `${named} with ${who.agent || AGENT_WORD}`, agent: null };
}
