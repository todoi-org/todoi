// The golden files (tests/fixtures/project-file/, see its README): project files as a released todoi wrote them, as
// other tools may write them, and as todoi must refuse them, each with what reading it gives. The files are never
// edited, so this is the test that says todoi still reads every file it ever wrote.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020";
import addFormats from "ajv-formats";
import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { readDoc } from "./codecs";
import { projectFileJsonSchema } from "./file";
import { toJson } from "./json";
import { decodeUtf8 } from "./strict";

const ROOT = join(import.meta.dirname, "../../../tests/fixtures/project-file");
const VERSIONS = readdirSync(ROOT).filter((v) => /^\d+\.\d+$/.test(v));
const ajv = addFormats(new Ajv2020({ strict: false }));
const validate = ajv.compile(projectFileJsonSchema());

interface Expected {
  schema: boolean | null;
  refused?: string[];
  newer?: boolean;
  warnings?: string[];
  read?: unknown;
}

/** The frozen results predate the product name's capital T (2026-12-21): messages may differ from them only there. */
const brandCase = (message: string) => message.replace(/\bTodoi\b/g, "todoi");

/** What the published schema says of the bytes: null when they aren't JSON. */
function schemaVerdict(bytes: Uint8Array): boolean | null {
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
  return validate(data) as boolean;
}

describe.each(VERSIONS)("project files of version %s", (version) => {
  const dir = join(ROOT, version);
  const pinned = JSON.parse(readFileSync(new URL(`../../../public/schema/project-v${version}.json`, import.meta.url), "utf8"));
  ajv.addSchema(pinned);
  const sums = readFileSync(join(dir, "SHA256SUMS"), "utf8")
    .trim()
    .split("\n")
    .map((line) => line.split(/\s+/) as [sum: string, file: string]);
  const files = sums.map(([, f]) => f);

  it("are every file of the folder, unedited", () => {
    const onDisk = ["valid", "invalid"].flatMap((d) => readdirSync(join(dir, d)).filter((n) => n.endsWith(".json") && !n.endsWith(".expect.json")).map((n) => `${d}/${n}`));
    expect([...files].sort()).toEqual(onDisk.sort());
    for (const [sum, f] of sums) expect([f, createHash("sha256").update(readFileSync(join(dir, f))).digest("hex")]).toEqual([f, sum]);
  });

  it.each(files)("%s reads as it always has", (f) => {
    const bytes = readFileSync(join(dir, f));
    const want = JSON.parse(readFileSync(join(dir, f.replace(/\.json$/, ".expect.json")), "utf8")) as Expected;
    expect(schemaVerdict(bytes)).toBe(want.schema);
    const read = () => readDoc("json", decodeUtf8(bytes));
    if (want.refused) {
      let problems: string[] = [];
      try {
        read();
      } catch (e) {
        problems = (e as { problems?: string[] }).problems ?? [(e as Error).message];
      }
      // "Not valid JSON: *": the parser's own words after todoi's differ between engines.
      const shown = problems.map(brandCase).map((p, i) => (want.refused![i]?.endsWith(" *") && p.startsWith(want.refused![i]!.slice(0, -1)) ? want.refused![i]! : p));
      expect(shown).toEqual(want.refused);
    } else {
      const parsed = read();
      expect({ newer: parsed.file?.newer ?? false, warnings: parsed.warnings.map(brandCase), read: parsed.doc }).toEqual({ newer: want.newer, warnings: want.warnings, read: want.read });
    }
  });

  // Every version's: a file says the lowest minor that holds it (docToFile), so an older one is still written as it was.
  // Keep old inputs byte-for-byte, even when correcting the pre-release writer's ordering.
  it.each(files.filter((f) => f.startsWith("valid/todoi-")))("%s is what todoi writes", (f) => {
    const text = readFileSync(join(dir, f), "utf8");
    const expected = f === "valid/todoi-project.json" && version === "1.0"
      ? text.replace('"sam",\n            "Robin Ito"', '"Robin Ito",\n            "sam"')
      : text;
    const written = toJson(readDoc("json", text).doc);
    expect(written).toBe(expected);
    expect(toJson(readDoc("json", expected).doc)).toBe(expected);
    expect(ajv.validate(pinned.$id, JSON.parse(written)), JSON.stringify(ajv.errors)).toBe(true);
  });
});

it.each(VERSIONS)("publishes the unmodified %s corpus and its expected results", (version) => {
  const archive = unzipSync(readFileSync(new URL(`../../../public/schema/project-v${version}-fixtures.zip`, import.meta.url)));
  const files = [`${version}/SHA256SUMS`, ...["valid", "invalid"].flatMap((dir) =>
    readdirSync(join(ROOT, version, dir)).map((file) => `${version}/${dir}/${file}`))];
  // The README describes every version, so it may have grown since this one was published; the version's own files never change.
  expect(Object.keys(archive).sort()).toEqual(["README.md", ...files].sort());
  for (const file of files) expect(Buffer.from(archive[file]!).equals(readFileSync(join(ROOT, file))), file).toBe(true);
});
