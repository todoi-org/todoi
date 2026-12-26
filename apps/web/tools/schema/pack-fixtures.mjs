// Publish the same checked-in inputs and expected results that the golden tests use: one archive per released
// version (project-v1.0-fixtures.zip, then project-v1.1-fixtures.zip…), each with the README and that version's folder.
// A released version's archive never changes: `--check` verifies them all.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { unzipSync, zipSync } from "fflate";

const root = new URL("../../tests/fixtures/project-file/", import.meta.url);
const versions = readdirSync(root).filter((v) => /^\d+\.\d+$/.test(v));
for (const version of versions) {
  const paths = ["README.md", `${version}/SHA256SUMS`, ...["valid", "invalid"].flatMap((kind) =>
    readdirSync(new URL(`${version}/${kind}/`, root)).sort().map((name) => `${version}/${kind}/${name}`))];
  const entries = Object.fromEntries(paths.map((path) => [path, readFileSync(new URL(path, root))]));
  const zip = zipSync(entries, { mtime: new Date(2000, 0, 1) });
  const out = new URL(`../../public/schema/project-v${version}-fixtures.zip`, import.meta.url);
  if (process.argv.includes("--check")) {
    // The version's own files, byte for byte; the README may have grown since (it describes every version).
    const published = unzipSync(readFileSync(out));
    const own = paths.filter((p) => p !== "README.md");
    const same = Object.keys(published).sort().join() === paths.slice().sort().join() && own.every((p) => Buffer.from(published[p]).equals(entries[p]));
    if (!same) throw new Error(`Published project fixture archive ${version} differs from the golden corpus`);
  } else if (process.argv.includes("--all") || version === versions.at(-1)) {
    // The newest is written; an older one only when asked (it was published with the README of its day).
    writeFileSync(out, zip);
  }
}
