// The operator's command for where uploads are stored: `npm run storage -- <command>`, or in the container
// `node dist-server/storage.js <command>`. Nothing here changes a file without --apply, and the store in use is never
// written to. README › Moving uploads to R2 gives the order of a move.
import { parseArgs } from "node:util";
import { eq } from "drizzle-orm";

import { db } from "./db";
import { uploadMigrations, uploadStore } from "./db/schema";
import { env } from "./env";
import { meterLine, r2Status, watchR2 } from "./services/r2Watch";
import { checkBudget, copiedOf, copyUploads, cutover, MigrationStopped, planOf, report } from "./services/storageMigration";
import { withPurpose } from "./services/storagePurpose";
import { setFrozen, verifyStore } from "./services/storeIdentity";
import { storeOf } from "./services/uploads";

const HELP = `Commands
  status                                     The store on record, copies in progress and R2 usage
  check                                      Read Cloudflare's own R2 count now
  register --accept                          Put the configured store on record as it is, after checking it yourself
  migrate --from local --to r2 [--apply]     Report what a copy would do; with --apply, copy and verify
          [--limit 20]                       Stop after this many files
  freeze | unfreeze                          Refuse, or allow again, uploads and deletions of files
  cutover --from local --to r2 --apply --recovery-point <backup>
                                             Compare every file once more and put the copy on record`;

/** Longer than any write in flight: a request to disk, or three attempts at R2. */
const DRAIN_MS = { local: 15_000, r2: 120_000 };

async function main() {
  const { values: o, positionals: [command] } = parseArgs({ allowPositionals: true, options: { from: { type: "string" }, to: { type: "string" }, apply: { type: "boolean" }, accept: { type: "boolean" }, limit: { type: "string" }, "recovery-point": { type: "string" } } });
  const ends = async () => {
    const drivers = ["local", "r2"] as const;
    const [from, to] = [drivers.find((d) => d === o.from), drivers.find((d) => d === o.to)];
    if (!from || !to || from === to) throw new MigrationStopped("Say both ends: --from local --to r2, or --from r2 --to local");
    return [await storeOf(from), await storeOf(to)] as const;
  };
  switch (command) {
    case "status": {
      const [[row], copies] = await Promise.all([db.select().from(uploadStore), db.select().from(uploadMigrations)]);
      console.log(row ? `Store ${row.storeId}: ${row.driver} (${row.location})${row.frozen ? ", FROZEN" : ""}` : "No store on record yet");
      for (const c of copies) console.log(`Copy to ${c.driver} (${c.location}), store ${c.toStore}: ${c.cutoverAt ? `took over ${c.cutoverAt.toISOString()}` : "not in use"}`);
      if (!env.r2) return console.log("R2 isn't configured");
      const s = await r2Status(env.r2);
      for (const m of ["storage", "classA", "classB"] as const) console.log(`R2 ${m}: ${meterLine(m, s.meters[m])}`);
      return console.log(`Estimated bill: $${s.bill.now.toFixed(2)} now, $${s.bill.projected.toFixed(2)} by ${s.period.end}. Cloudflare's count: ${s.check.at ?? "never read"}${s.check.error ? ` (${s.check.error})` : ""}`);
    }
    case "check": {
      if (!env.r2) throw new MigrationStopped("R2 isn't configured");
      const s = await watchR2(env.r2);
      if (!s.check.token) throw new MigrationStopped("Set CLOUDFLARE_ANALYTICS_TOKEN first");
      return console.log(s.check.error ?? `Read. The account so far: ${s.account?.a} Class A, ${s.account?.b} Class B, ${((s.account?.bytes ?? 0) / 1e6).toFixed(1)} MB`);
    }
    case "register": {
      if (!o.accept) throw new MigrationStopped("This records the configured store without checking its files. Add --accept once you have.");
      const active = await storeOf(env.STORAGE_DRIVER);
      return console.log(`On record: ${active.driver} (${active.location}), store ${await withPurpose("probe", () => verifyStore(active, { dev: false, accept: true }))}`);
    }
    case "migrate": {
      const limit = o.limit === undefined ? undefined : Number(o.limit);
      if (limit !== undefined && !(Number.isSafeInteger(limit) && limit > 0)) throw new MigrationStopped("--limit takes a number of files, such as 20");
      const [from, to] = await ends();
      const plan = await withPurpose("copy", () => planOf(from.store));
      console.log(report(plan));
      if (env.r2) checkBudget(plan, await copiedOf(plan, to), from.driver, await r2Status(env.r2));
      if (!o.apply) return console.log("\nDry run: nothing was written. Add --apply to copy.");
      const done = await copyUploads(from, to, { limit, log: console.log });
      return console.log(`\nCopied and verified ${done.copied} files (${(done.bytes / 1e6).toFixed(1)} MB); ${done.kept} were already there; ${done.left} left.`);
    }
    case "freeze":
    case "unfreeze": {
      const [row] = await setFrozen(command === "freeze");
      if (!row) throw new MigrationStopped("No store on record yet");
      if (command === "unfreeze") return console.log("Files can change again.");
      const [store] = await db.select().from(uploadStore).where(eq(uploadStore.storeId, row.storeId));
      console.log(`Files are frozen. Waiting ${DRAIN_MS[store!.driver] / 1000} s for writes in flight…`);
      await new Promise((resolve) => setTimeout(resolve, DRAIN_MS[store!.driver]));
      return console.log("Ready for the cutover.");
    }
    case "cutover": {
      const [from, to] = await ends();
      if (!o.apply) throw new MigrationStopped("This puts the copy on record. Add --apply.");
      const done = await cutover(from, to, { recoveryPoint: o["recovery-point"] ?? "", log: console.log });
      return console.log(`${done.files} files compared, no differences. Now on record: ${to.driver} (${to.location}), store ${done.toStore}.\nNext: set STORAGE_DRIVER=${to.driver}, deploy, open an old file, then: storage unfreeze. Keep the old store read-only.`);
    }
    default:
      console.log(HELP);
      if (command) process.exitCode = 1;
  }
}

try {
  await main();
} catch (error) {
  // What the operator has to settle is a sentence; anything else is a fault, with its stack.
  console.error(error instanceof MigrationStopped || (error instanceof Error && error.message.startsWith("Todoi can't")) ? error.message : error);
  process.exitCode = 1;
} finally {
  await db.$client.end();
}
