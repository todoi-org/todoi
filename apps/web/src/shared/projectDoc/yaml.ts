// YAML codec: the project file (./file.ts) as a restricted YAML 1.2 subset. Written with every string
// double-quoted (multiline ones as literal blocks) so nothing changes type; read without anchors, aliases,
// tags or merge keys, and with plain scalars kept as strings except where the file expects a boolean or a
// whole number — so `no` stays "no" and `1.10` stays "1.10".
import { Document, isAlias, isMap, isScalar, isSeq, parseDocument, Scalar, visit, type Node, type YAMLError } from "yaml";

import { capProblems, docToFile, fileToDoc, newerFileVersion, ProjectFileError } from "./file";
import type { DocParse, ProjectDoc } from "./model";
import { checkedSource, MAX_DEPTH, tooDeepProblem } from "./strict";

const BOOLEAN_KEYS = new Set(["done", "image", "cover"]);
// The file's own version, not an AI's (creator.ai.version), which is text.
const INTEGER_PATH = /^(version|minor)$|(^|\.)depth$/;

const TOO_DEEP = tooDeepProblem();

function toData(node: Node | null | undefined, key: string | null, problems: string[], path: string, depth = 1): unknown {
  if (!node) return null;
  // Containers count, as in JSON: 32 nested maps are read, the 33rd isn't.
  if (depth > MAX_DEPTH && (isMap(node) || isSeq(node))) {
    if (!problems.includes(TOO_DEEP)) problems.push(TOO_DEEP);
    return null;
  }
  if (isAlias(node) || node.anchor) {
    problems.push(`${path || "The file"}: must not use anchors or aliases (& and *); write the value out`);
    return null;
  }
  if (node.tag && !/^tag:yaml\.org,2002:(str|map|seq)$/.test(node.tag)) {
    problems.push(`${path || "The file"}: must not use tags like ${node.tag.replace(/^tag:yaml\.org,2002:/, "!!")}`);
    return null;
  }
  if (isMap(node)) {
    const out: Record<string, unknown> = {};
    for (const pair of node.items) {
      const k = isScalar(pair.key) ? String(pair.key.value) : null;
      if (k === null || k === "<<") {
        problems.push(`${path || "The file"}: ${k === "<<" ? "must not use merge keys (<<)" : "keys must be plain text"}`);
        continue;
      }
      // Defined, not assigned: a "__proto__" key stays an ordinary (unknown) property instead of changing the object.
      Object.defineProperty(out, k, { value: toData(pair.value as Node | null, k, problems, path ? `${path}.${k}` : k, depth + 1), enumerable: true, writable: true, configurable: true });
    }
    return out;
  }
  if (isSeq(node)) return node.items.map((n, i) => toData(n as Node, key, problems, `${path}[${i}]`, depth + 1));
  if (isScalar(node)) {
    const source = String(node.source ?? node.value ?? "");
    if (node.type !== "PLAIN") return source;
    if (/^(~|null|Null|NULL)?$/.test(source)) return null;
    if (key && BOOLEAN_KEYS.has(key) && /^(true|True|TRUE|false|False|FALSE)$/.test(source)) return /^t/i.test(source);
    if (INTEGER_PATH.test(path) && /^\d+$/.test(source)) return Number(source);
    return source;
  }
  return null;
}

/** A parse error in words: a repeated property name says which (the key at the error's place), like the JSON reader's. */
function yamlProblem(e: YAMLError, source: string): string {
  const line = e.linePos?.[0].line;
  if (/Maximum call stack/i.test(e.message)) return TOO_DEEP;
  if (e.code === "DUPLICATE_KEY" && line) {
    const name = /^(?:"((?:[^"\\]|\\.)*)"|'((?:[^']|'')*)'|([^\s:#,{}[\]'"][^:#,{}[\]]*?))\s*:/.exec(source.slice(e.pos[0]));
    const unescape = (q: string) => {
      try {
        return JSON.parse(`"${q}"`) as string;
      } catch {
        return q;
      }
    };
    const shown = name ? (name[1] !== undefined ? unescape(name[1]) : (name[2]?.replace(/''/g, "'") ?? name[3])) : null;
    return `Line ${line}: ${shown ? `“${shown}”` : "a property name"} appears twice in one place. Keep one`;
  }
  return `Not valid YAML${line ? ` (line ${line})` : ""}: ${e.message.split("\n")[0]!.replace(/ at line \d+, column \d+:?$/, "")}`;
}

export function fromYaml(text: string): DocParse {
  const source = checkedSource(text);
  let doc: ReturnType<typeof parseDocument>;
  const problems: string[] = [];
  let data: unknown;
  try {
    doc = parseDocument(source, { version: "1.2", schema: "core", uniqueKeys: true, merge: false, keepSourceTokens: false });
    if (doc.errors.length) throw new ProjectFileError(capProblems([...new Set(doc.errors.map((e) => yamlProblem(e, source)))]));
    data = toData(doc.contents as Node | null, null, problems, "");
  } catch (e) {
    // The YAML parser recurses as deep as the file nests: a file deep enough to exhaust the stack is refused like any too deep.
    if (e instanceof RangeError) throw new ProjectFileError([TOO_DEEP]);
    throw e;
  }
  if (problems.length) throw new ProjectFileError(capProblems(problems), newerFileVersion(data));
  return fileToDoc(data);
}

export function toYaml(doc: ProjectDoc): string {
  const out = new Document(docToFile(doc), { version: "1.2" });
  visit(out, {
    Scalar(key, node: Scalar) {
      // Keys stay plain; every string value is quoted, so a reader never guesses its type.
      if (key === "key" || typeof node.value !== "string") return;
      node.type = node.value.includes("\n") ? Scalar.BLOCK_LITERAL : Scalar.QUOTE_DOUBLE;
    },
  });
  return out.toString({ lineWidth: 0, indentSeq: true });
}
