// JSON codec: the project file (./file.ts) as strict JSON, two-space indented with a final newline. Before the
// shape is checked, the text is: free of Git conflict markers, valid JSON, without a property name twice in one
// object (what a hand-resolved merge leaves) and nested no deeper than any project file needs (./strict.ts).
import { capProblems, docToFile, fileToDoc, newerFileVersion, placeText, ProjectFileError, type WriteFileOptions } from "./file";
import type { DocParse, ProjectDoc } from "./model";
import { checkedSource, scanJson, tooDeepProblem } from "./strict";

export function fromJson(text: string): DocParse {
  const source = checkedSource(text);
  let data: unknown;
  try {
    data = JSON.parse(source);
  } catch (e) {
    throw new ProjectFileError([`Not valid JSON: ${(e as Error).message}`]);
  }
  const scan = scanJson(source);
  if (scan.tooDeep) throw new ProjectFileError([tooDeepProblem(scan.tooDeep.line)], newerFileVersion(data));
  if (scan.repeated.length) throw new ProjectFileError(capProblems(scan.repeated.map((r) => `Line ${r.line}: “${r.name}” appears twice in ${placeText(data, r.path)}. Keep one`)), newerFileVersion(data));
  return fileToDoc(data);
}

export const toJson = (doc: ProjectDoc, opts?: WriteFileOptions): string => `${JSON.stringify(docToFile(doc, opts), null, 2)}\n`;
