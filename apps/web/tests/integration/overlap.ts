// Two transactions made to overlap at a chosen point, for the tests that prove a delete takes its locks in an order
// that can't deadlock with a change being written: the writer takes its first lock and stops, the other side starts and
// runs until it waits for a lock, then the writer goes on. Postgres ends one of the two with "deadlock detected" when
// each then asks for what the other holds; both promises settle here, so that shows as the test's failure.
import { sql } from "drizzle-orm";
import { expect, vi } from "vitest";

import { db, type Tx } from "../../src/server/db";

/** Comes back once this many of the database's sessions wait for a lock. */
const waiting = (sessions: number) =>
  vi.waitFor(async () => {
    const { rows } = await db.execute<{ waiting: number }>(sql`select count(*)::int as waiting from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`);
    expect(rows[0]!.waiting).toBe(sessions);
  }, { timeout: 20_000, interval: 20 });

/**
 * Runs two changes that meet the same way each time: `gate` takes a lock both will ask for, `first` starts and waits
 * for a lock, then `second` does, then the gate lets go. For what no test can stop halfway: a commit, a route's own
 * transaction. Returns what the two returned.
 */
export async function queued<A, B>(gate: (tx: Tx) => Promise<unknown>, first: () => Promise<A>, second: () => Promise<B>): Promise<[A, B]> {
  let both: [Promise<A>, Promise<B>] | undefined;
  await db.transaction(async (tx) => {
    await gate(tx);
    const a = first();
    a.catch(() => undefined);
    await waiting(1);
    const b = second();
    b.catch(() => undefined);
    await waiting(2);
    both = [a, b];
  });
  return Promise.all(both!);
}

/**
 * Runs `writer` in a transaction and `other` beside it. `writer` calls `overlap()` once it holds its first lock: that
 * starts `other` and comes back when `other` waits for a lock. Returns what `other` returned.
 */
export async function overlapping<T>(writer: (tx: Tx, overlap: () => Promise<void>) => Promise<unknown>, other: () => Promise<T>): Promise<T> {
  let running: Promise<T> | undefined;
  const overlap = async () => {
    running = other();
    // Not left unhandled while the writer still runs
    running.catch(() => undefined);
    await waiting(1);
  };
  const written = await db.transaction((tx) => writer(tx, overlap)).then(() => null, (error: unknown) => ({ error }));
  if (!running) throw new Error("The writer never called overlap()");
  const result = await running;
  if (written) throw written.error;
  return result;
}
