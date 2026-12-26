// Who an Item is said to be created by (items.creator): a person, an AI agent, or a person with an agent. It is what
// people and files say, kept beside what todoi recorded (items.created_by and the "added …" Log entry), which it never
// changes. A project file says it in an Item's `author` field; this module reads and writes that text.
// Spec: docs/adr/0013-an-items-creator-is-said-not-recorded.md
import { z } from "zod";

/** The longest name of an agent, or of a person who isn't in the Project. */
export const CREATOR_NAME = 80;
/** The Item field a project file names its creator in (one of its custom fields, so every format carries it). */
export const AUTHOR_FIELD = "author";

/** A person and/or an agent. The person is a member's account, else a name. */
export interface CreatorWho {
  userId?: string;
  name?: string;
  /** "Claude", "Claude Opus 5.5": without the word "Agent". "" is an agent nobody named */
  agent?: string;
}
export interface ItemCreator extends CreatorWho {
  /** Someone corrected it in todoi: who, and when (ISO) */
  edit?: { by: string; at: string };
}

const oneName = (s: string) => s.trim().replace(/\s+/g, " ");
/** "Agent Claude" and "Claude" are the same agent: todoi adds the word itself. */
export const agentName = (s: string) => oneName(s).replace(/^agent(\s+|$)/i, "");
const nameSchema = z.string().max(CREATOR_NAME).transform(oneName).pipe(z.string().min(1));

/** What an edit sends: at least a person or an agent. */
export const creatorSchema = z
  .strictObject({ userId: z.string().min(1).max(64).optional(), name: nameSchema.optional(), agent: z.string().max(CREATOR_NAME).transform(agentName).optional() })
  .refine((c) => namesSomeone(c), "Pick a person or an agent")
  .refine((c) => !(c.userId && c.name), "Send userId or name, not both");

/** Whether it names anyone. */
export const namesSomeone = (c: ItemCreator | null | undefined): c is ItemCreator => !!(c && (c.userId || c.name || c.agent !== undefined));

/** The same person and agent (an agent's name without case). */
export const sameWho = (a: CreatorWho, b: CreatorWho) => (a.userId ?? null) === (b.userId ?? null) && (a.name ?? null) === (b.name ?? null) && (a.agent?.toLowerCase() ?? null) === (b.agent?.toLowerCase() ?? null);

/** An agent known by its name alone, with its product, model or version: "Claude", "Claude Code", "Claude Opus 5.5". */
const KNOWN_AGENT = /^(github )?(claude|codex|copilot|cursor|gemini|chatgpt|gpt|devin|jules|aider|windsurf|cline|grok|opencode|antigravity)([ -](agent|code|cli|build|opus|sonnet|haiku|fable|pro|flash|mini|max|v?\d[\w.]*))*$/i;

/** The Item's `author` in a file's fields; null when it has none. */
export const authorIn = (fields: Readonly<Record<string, string>> | undefined): string | null => fields?.[AUTHOR_FIELD]?.trim() || null;

/**
 * Who a file's `author` names: "robin" (a member, by the name or @handle `memberOf` knows), "Claude" or "Agent Hermes"
 * (an agent), "robin with Claude" (both), else a person by that name.
 */
export function readAuthor(text: string, memberOf: (name: string) => string | undefined): CreatorWho | null {
  const person = (s: string): CreatorWho => {
    const userId = memberOf(s);
    return userId ? { userId } : { name: s.replace(/^@(?=\S)/, "").slice(0, CREATOR_NAME) };
  };
  const all = oneName(text);
  if (!all) return null;
  if (memberOf(all)) return person(all);
  const both = /^(.+) with (.+)$/i.exec(all);
  if (both) return { ...person(both[1]!), agent: agentName(both[2]!).slice(0, CREATOR_NAME) };
  if (/^agent( |$)/i.test(all) || KNOWN_AGENT.test(all)) return { agent: agentName(all).slice(0, CREATOR_NAME) };
  return person(all);
}

/** The `author` a file gets for it, which `readAuthor` reads back as the same; `person` is how the file writes them. */
export function writeAuthor(who: CreatorWho, person: string | null, memberOf: (name: string) => string | undefined): string | null {
  if (who.agent === undefined) return person;
  if (person) return `${person} with ${who.agent || "Agent"}`;
  // An agent todoi doesn't know by name, or a member's namesake, says what it is.
  return sameWho(readAuthor(who.agent, memberOf) ?? {}, { agent: who.agent }) ? who.agent : `Agent ${who.agent}`.trim();
}
