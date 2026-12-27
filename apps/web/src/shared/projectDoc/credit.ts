// An Item's credit in a project document (ADR 0013): who made it, as text in two Item fields every format
// carries (`author`, `author-agent`), and as details a JSON or YAML file adds in `creator`. A file may say it three
// ways, in one Project: the phrase alone (A), the phrase with `author-provider`, `author-model` and `author-version`
// beside it (B), or `creator` (C). This module reads all three as one credit (creditOf) and gives it the one form
// todoi writes (withCredit): the fields, and `creator` once more is known than the phrase says. Nothing is guessed from
// a label, and two statements that contradict each other are shown, never settled here.
import { agentName, aiFits, aiLabel, aiSays, AGENT_FIELD, AGENT_WORD, AI_PARTS, AUTHOR_FIELD, creditText, isKnownAgent, readCredit, readsAsAgent, tidyAi, writeCredit, type AiParts, type CreatorWho, type CreditText, type ItemCreator } from "../creator";
import { cut, docEntries, type DocCreator, type DocSubitem, type ProjectDoc } from "./model";

/** A credit whole: what a person chooses between when a file says two things. */
export interface DocCredit extends CreditText {
  ai: AiParts | null;
}
interface CreditReading {
  /** What the Item says. When its details contradict its text, what the text says */
  credit: DocCredit;
  /** The details' own version, when they contradict the text: only a person can tell which is right */
  clash: DocCredit | null;
  /** The Item's other custom fields */
  rest: Record<string, string>;
}
type Credited = Pick<DocSubitem, "fields" | "creator">;

/** Form B's fields, by the part of the AI each one gives. */
export const AI_FIELDS = { provider: "author-provider", model: "author-model", version: "author-version" } as const;
/** Every field a credit can be written in. */
const CREDIT_FIELDS: readonly string[] = [AUTHOR_FIELD, AGENT_FIELD, ...Object.values(AI_FIELDS)];

// A file is read the same whoever is in the Project: who is a member is found when the credit is stored.
const nobody = () => undefined;
const squeeze = (s: string | null | undefined) => (s ?? "").trim().replace(/\s+/g, " ");
const plain = (s: string | null | undefined) => squeeze(s).normalize("NFC").replace(/(^| )@(?=\S)/g, "$1").toLowerCase();
/** "Robin" and "Robin Ito", "@robin" and "Robin": one name, given in part or in full. */
const samePerson = (a: string, b: string) => {
  const [x, y] = [plain(a).split(" "), plain(b).split(" ")];
  return x.every((w) => y.includes(w)) || y.every((w) => x.includes(w));
};

/** A credit's text taken apart. */
interface Parts {
  person: string | null;
  agent: string | null;
  /** The AI's label, when it isn't the agent's name */
  label: string | null;
  /** " for @martin" */
  answers: string;
}
/** `named`: the agent's name, when the details give one; `ai` tells a label from an agent's name after "with". */
function partsOf(text: CreditText, ai: AiParts | null, named: string | null = null): Parts {
  const { who, answers, orphan } = readCredit(text, nobody);
  if (!who) return { person: null, agent: null, label: null, answers: "" };
  const person = who.name ?? null, model = who.model ?? null, agent = who.agent || null;
  // Only parts with a name in them can tell what a name is.
  const about = (name: string) => (ai && aiLabel(ai) ? aiSays(name, ai) : null);
  if (agent === null) {
    // An AI todoi doesn't know by name reads as a person ("DeepSeek V4"): its parts say what it is.
    return person && !text.author?.trim().startsWith("@") && about(person) === "same" ? { person: null, agent: null, label: person, answers } : { person, agent: null, label: null, answers };
  }
  if ((text.agent && !orphan) || model !== null || answers) return { person, agent, label: model, answers };
  // After "with" stands an AI, or an agent the details or its product's name say is one ("Cursor"). "Robin with Sonnet"
  // beside Opus isn't an agent called Sonnet: that is a contradiction, for a person to settle.
  const isName = named !== null ? plain(named) === plain(agent) : about(agent) === "other" && isKnownAgent(agent);
  // The explicit "agent Hermes" names an agent, unless its parts say that is the AI ("agent Claude Opus 5.6").
  const word = person === null && /^\s*agent /i.test(text.author ?? "") && (about(agent) ?? "other") === "other";
  return isName || word ? { person, agent, label: null, answers } : { person, agent: null, label: agent, answers };
}

function compose({ person, agent, label, answers }: Parts, ai: AiParts | null): CreditText {
  const model = label ?? aiLabel(ai) ?? undefined;
  const who = agent ? { agent, ...(model ? { model } : {}) } : model ? { agent: model } : {};
  return writeCredit(who, person, agent ? answers : "", !!agent);
}

/**
 * The AI's label for details that name no AI, only a version: the author line's, without the version they contradict.
 * "Claude Opus 5.6" beside 5.5 is Claude Opus.
 */
function labelBeside(label: string | null, ai: AiParts | null): string | null {
  if (!label || !ai || aiSays(label, ai) === "same") return label;
  const name = squeeze(label.replace(/(?<![\p{L}\d.])v?\d[\p{L}\d.]*/giu, "").replace(/([-_ ])[-_ ]+/g, "$1")).replace(/[-_]+$/, "");
  return name && aiSays(name, ai) === "same" ? name : null;
}

const answersFor = (whom: string | null | undefined): string => {
  const s = squeeze(whom);
  return s ? ` for ${/^(agent |@\S)/i.test(s) ? s : `@${s}`}` : "";
};

/**
 * An author line as the details beside it say to read it, where the words alone would be read as someone else: "Claude"
 * is a person when they say so, and so is the Agent Smith of "Agent Smith with Claude Opus 5.6"; "agent Claude for Chrome"
 * is one agent, not Claude who answers to Chrome.
 */
function readBy(text: CreditText, person: string | null, agent: string | null): CreditText {
  const author = squeeze(text.author);
  const theirs = !!person && !author.startsWith("@") && (plain(author) === plain(person) ? readsAsAgent(person) : /^agent( |$)/i.test(person) && plain(author).startsWith(`${plain(person)} with `));
  if (theirs) return { ...text, author: `@${author}` };
  const own = author.replace(/^agent /i, "");
  return agent && own !== author && / for /i.test(agent) && !text.agent && `${plain(own)} `.startsWith(`${plain(agent)} `) ? { author: AGENT_WORD, agent: own } : text;
}

/**
 * The end of a label the details say is whoever answers: read without the Project's members, "using Claude Opus 5.6 for
 * robin" is all label. Another name than theirs is split off too once the label before it says the whole AI, so the two
 * show as the contradiction they are.
 */
function untangle(t: Parts, answers: string, ai: AiParts | null): Parts {
  if (!answers || t.answers || !t.agent || !t.label) return t;
  const label = t.label, known = [ai?.model, ai?.version].filter((x) => x !== undefined);
  for (const { index } of label.matchAll(/ for /gi)) {
    const [head, tail] = [label.slice(0, index), label.slice(index)];
    const wholeAi = known.length > 0 && known.every((x) => plain(head).includes(plain(x))) && !known.some((x) => plain(x).includes(plain(tail)));
    if (plain(tail) === plain(answers) || wholeAi) return { ...t, label: head, answers: tail.replace(/^ for (?!agent |@)/i, " for @") };
  }
  return t;
}

/** Whether an Item has anything of a credit. */
const credited = (it: Credited): boolean => !!it.creator || CREDIT_FIELDS.some((f) => it.fields[f] !== undefined);

/** What the details beside a credit's text give: `creator`, and form B's fields. */
function detailsOf(it: Credited) {
  const said = creditText(it.fields), c = it.creator ?? null;
  const { [AUTHOR_FIELD]: _author, [AGENT_FIELD]: _agent, ...rest } = it.fields;
  const flat = flatParts(!!said.author || !!c?.person || !!c?.agent || !!c?.ai, rest);
  if (flat) for (const f of Object.values(AI_FIELDS)) delete rest[f];
  const own = tidyAi(c?.ai);
  // "agent Scout" and "Scout" are one agent in the details too.
  const named = squeeze(typeof c?.agent === "string" ? c.agent : c?.agent?.name);
  return {
    said, rest, flat, own,
    ai: tidyAi({ ...flat, ...own }),
    agent: agentName(named) || named || null,
    answers: answersFor(typeof c?.agent === "string" ? null : c?.agent?.for),
    person: squeeze(c?.person).replace(/^@(?=\S)/, "") || null,
  };
}

/** A credit's two halves, its text and its details, and whether they contradict each other; null without details. */
function halvesOf(it: Credited) {
  const d = detailsOf(it);
  const { said, flat, own, ai, agent, answers, person } = d;
  if (!ai && !agent && !person) return null;
  const text = readBy(said, person, agent);
  // `author-agent` with no author line beside it still says which agent the details mean.
  const read = text.author ? partsOf(text, ai, agent) : { ...partsOf({ author: "someone", agent: text.agent }, null), person: null, label: null };
  const t = text.author ? untangle(read, answers, ai) : read;
  const names = !!agent && !!t.agent;
  const agentClash = names && plain(agent) !== plain(t.agent) && plain(agent + answers) !== plain(t.agent + t.answers);
  const aiClash = (!!ai && !!t.label && aiSays(t.label, ai) !== "same") || (!!flat && !!own && AI_PARTS.some((k) => flat[k] && own[k] && plain(flat[k]) !== plain(own[k])));
  const clash =
    (!!person && !!text.author && !(t.person && samePerson(person, t.person))) ||
    agentClash ||
    (!!agent && !!answers && !!t.answers && plain(answers) !== plain(t.answers)) ||
    aiClash;
  return { ...d, text, t, split: t !== read, names, agentClash, aiClash, clash };
}
type Halves = NonNullable<ReturnType<typeof halvesOf>>;

/**
 * What the author line of a credit that contradicts itself says, as an Item can keep it. Where the two disagree about the
 * person or the agent alone, the AI's parts are as true of this version. Kept without the details that helped to read
 * it, the line may need who answers written so that every reader finds them, or say another AI than its parts.
 */
function lineVersion({ text, t, ai, aiClash, flat, person, agent, answers }: Halves): DocCredit {
  // Without an author line the other fields are the words, and what only the details say stands beside them.
  if (!text.author) {
    const parts = flat ?? ai;
    return { ...compose({ person, agent: t.agent ?? agent, label: null, answers: t.agent ? t.answers : answers }, parts), ai: parts };
  }
  const parts = !aiClash && t.label ? ai : null;
  const ways: DocCredit[] = [{ ...text, ai: parts }, { ...compose(t, null), ai: parts }];
  return ways.find((way) => !halvesOf(withCredit(way, {}))?.clash) ?? { ...text, ai: null };
}

/** An Item's credit, whichever way it is written. */
export function creditOf(it: Credited): CreditReading {
  if (!credited(it)) return { credit: { author: null, agent: null, ai: null }, clash: null, rest: it.fields };
  const halves = halvesOf(it);
  if (!halves) {
    const { said, rest } = detailsOf(it);
    return { credit: { ...said, ai: null }, clash: null, rest };
  }
  const { rest, ai, agent, answers, person, text, t, split, names, agentClash, clash } = halves;
  if (clash) {
    const details = compose({ person: person ?? t.person, agent: agent ?? t.agent, label: aiLabel(ai) ? null : labelBeside(t.label, ai), answers: answers || (agentClash ? "" : t.answers) }, ai);
    return { credit: lineVersion(halves), clash: { ...details, ai }, rest };
  }
  // The words stay as written while they say it all; what only the details say is added to them: also that the Scout of
  // "Robin with Scout" is an agent and no AI. The details split "Scout for martin" where the words alone can't.
  const theirs = names && plain(agent) !== plain(t.agent);
  const parts: Parts = { person: t.person ?? person, agent: theirs ? agent : (t.agent ?? agent), label: t.label, answers: theirs ? answers : t.answers || answers };
  // A label only the details could split is written so that the words alone do: "for robin" as "for @robin".
  const complete = !!text.author && !split && !(parts.person && agent && !text.agent) && parts.agent === t.agent && parts.answers === t.answers && (t.label !== null || aiLabel(ai) === null);
  return { credit: { ...(complete ? text : compose(parts, ai)), ai }, clash: null, rest };
}

/**
 * Form B's fields as the AI's parts, when they are about the credit: `someone` is credited beside them, in `author` or in
 * `creator` (which gets an `author` once it's written), and they name a provider or a model. A version alone is someone's own field, whatever the author line names: a correction of that line
 * would give the field another meaning.
 */
function flatParts(someone: boolean, fields: Readonly<Record<string, string>>): AiParts | null {
  const ai = tidyAi({ provider: fields[AI_FIELDS.provider], model: fields[AI_FIELDS.model], version: fields[AI_FIELDS.version] });
  return ai && aiLabel(ai) && someone && aiFits(ai) ? ai : null;
}

/** `creator` for a credit: once an AI's parts are known, or an agent is named beside a person. A phrase alone stays a phrase. */
function creatorFor(credit: DocCredit): DocCreator | undefined {
  if (!credit.author) return undefined;
  const t = partsOf(credit, credit.ai);
  if (!credit.ai && !(t.person && t.agent && credit.agent)) return undefined;
  const whom = t.answers.replace(/^ for /i, "");
  return { ...(t.person ? { person: t.person } : {}), ...(t.agent ? { agent: { name: t.agent, ...(whom ? { for: whom } : {}) } } : {}), ...(credit.ai ? { ai: credit.ai } : {}) };
}

const textFields = ({ author, agent }: CreditText): Record<string, string> => ({ ...(author ? { [AUTHOR_FIELD]: author } : {}), ...(agent ? { [AGENT_FIELD]: agent } : {}) });

/** An Item's `fields` and `creator` for a credit, beside its other fields: the one form todoi writes, whatever form it came in. */
export function withCredit(credit: DocCredit, rest: Readonly<Record<string, string>>): Credited {
  const creator = creatorFor(credit);
  const fields = { ...rest, ...textFields(credit) };
  return creator ? { fields, creator } : { fields };
}

/** An Item with its credit in the one form; one whose details contradict its text stays as written, for a person to settle. */
export function canonicalCredit<T extends DocSubitem>(it: T): T {
  if (!credited(it)) return it;
  const { credit, clash, rest } = creditOf(it);
  if (clash) return it;
  const { creator: _creator, ...item } = it;
  return { ...item, ...withCredit(credit, rest) } as T;
}

/**
 * What todoi keeps of a credit (items.sync_extra.fields, items.creator.ai) as a document says it. Fields that contradict
 * each other came from a file read before todoi knew them: they stay as they are, for a person to settle.
 */
export function storedCredit(fields: Readonly<Record<string, string>>, ai: AiParts | null | undefined): Credited {
  if (creditOf({ fields: { ...fields } }).clash) return { fields: { ...fields } };
  const { credit, clash, rest } = creditOf({ fields: { ...fields }, ...(ai ? { creator: { ai } } : {}) });
  return withCredit(clash ? { ...credit, ai: null } : credit, rest);
}

/**
 * An Item's fields where the creator typed in todoi would read back as someone else: 0.2 wrote "Agent Claude for Chrome",
 * now Claude who answers to Chrome, and "Agent Smith with Claude", now one agent. They get the line todoi writes today.
 * What a file said stays as the file wrote it. `person` is how a file names them, null when the creator has none.
 */
export function respelled(fields: Readonly<Record<string, string>>, creator: ItemCreator | null, person: string | null): Record<string, string> {
  const says = (text: CreditText) => {
    const { who } = readCredit(text, nobody);
    return !!who && !!who.name === !!person && plain(who.agent) === plain(creator?.agent) && (who.agent === undefined) === (creator?.agent === undefined);
  };
  if (!creator?.edit || (creator.userId && !person) || fields[AGENT_FIELD] || says(creditText(fields))) return { ...fields };
  const text = writeCredit(creator, person);
  return says(text) ? { ...fields, ...textFields(text) } : { ...fields };
}

/** Who a credit names, for items.creator: the people the Project knows by id (`memberOf`), the AI in its parts. */
export function whoOf(credit: DocCredit, memberOf: (name: string) => string | undefined): CreatorWho | null {
  const { who } = readCredit(credit, memberOf);
  if (!who || !credit.ai) return who;
  // The AI's parts tell that a name todoi doesn't know ("DeepSeek V4") is an AI's.
  const isAi = who.agent === undefined && !!who.name && !credit.author?.startsWith("@") && !!aiLabel(credit.ai) && aiSays(who.name, credit.ai) === "same";
  return { ...(isAi ? { agent: who.name } : who), ai: credit.ai };
}

/**
 * `creator` as a JSON or YAML file has it, or undefined when the file's fields say it better: an agent who answers to
 * another agent. Until the format has a place for a chain, `author-agent` carries it whole and in order.
 */
export function fileCreator(creator: DocCreator | undefined): DocCreator | undefined {
  if (!creator) return undefined;
  const whom = typeof creator.agent === "string" ? null : creator.agent?.for;
  return /^agent /i.test(squeeze(whom)) ? undefined : creator;
}

/** A credit in a few words: "Robin with Claude Opus 5.6, agent Scout for @martin". */
export const creditWords = ({ author, agent }: CreditText): string => [author === AGENT_WORD && agent ? null : author, agent && `agent ${agent.replace(/^agent /i, "")}`].filter(Boolean).join(", ");
/** Its AI in the parts that are known: "Claude, Opus, 5.6". */
export const aiWords = (ai: AiParts | null | undefined): string => AI_PARTS.map((k) => ai?.[k]).filter(Boolean).join(", ");

/** What an Item that contradicts itself says, both ways, for a warning or a refusal; null for one that doesn't. */
export function clashText(it: DocSubitem): string | null {
  const { credit, clash } = creditOf(it);
  if (!clash) return null;
  const [text, details] = [creditWords(credit), creditWords(clash)];
  return `“${cut(it.title, 40)}”: the author line says “${text}”, but the creator details say “${text === details ? aiWords(clash.ai) : details}”`;
}
/** What every reader says of an Item's credit: that it contradicts itself, or names an agent beside nobody. The Item stays as it is. */
export function checkCredit<T extends DocSubitem>(it: T, warn: (w: string) => void): T {
  const text = creditText(it.fields), clash = clashText(it);
  if (clash) warn(clash);
  else if (!it.creator && readCredit(text, nobody).orphan) warn(`“${cut(it.title, 40)}”: ${AGENT_FIELD} names “${cut(text.agent!, 40)}”, but no author line names a person beside it, so it's kept as text`);
  return it;
}
/**
 * The Items whose credit says two things, in words: what a reader that can't ask which is right (an import over the
 * API) refuses the file for.
 */
export const creditClashes = (doc: ProjectDoc): string[] => docEntries(doc).flatMap((it) => clashText(it) ?? []);

/** `doc` with the credit a person picked for each Item whose author line and details disagree, by its place among all Items. */
export function settleCredits(doc: ProjectDoc, picks: Readonly<Record<number, "line" | "details">>): ProjectDoc {
  let at = -1;
  const one = <T extends DocSubitem>(it: T): T => {
    const pick = picks[++at];
    const { credit, clash, rest } = creditOf(it);
    if (!pick || !clash) return it;
    const { creator: _creator, ...item } = it;
    return { ...item, ...withCredit(pick === "line" ? credit : clash, rest) } as T;
  };
  return { ...doc, lists: doc.lists.map((l) => ({ ...l, items: l.items.map((it) => ({ ...one(it), subitems: it.subitems.map(one) })) })) };
}
