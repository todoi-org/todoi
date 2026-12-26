import { AsyncLocalStorage } from "node:async_hooks";
import { drizzle } from "drizzle-orm/node-postgres";

import { env } from "../env";
import * as schema from "./schema";

const connection = drizzle(env.DATABASE_URL, { schema });
/** A transaction handle, as `db.transaction` passes it to its callback */
export type Tx = Parameters<Parameters<typeof connection.transaction>[0]>[0];
type Effect = () => Promise<unknown>;
interface TransactionContext { transaction: Tx; afterCommit: Effect[]; afterRollback: Effect[] }
const context = new AsyncLocalStorage<TransactionContext>();

/** Existing services automatically use the request transaction; nested transactions remain savepoints. */
export const db: typeof connection = new Proxy(connection, {
  get(target, property) {
    const active = context.getStore();
    if (property === "transaction" && active) {
      return (run: (tx: Tx) => Promise<unknown>) => active.transaction.transaction((tx) =>
        context.run({ ...active, transaction: tx }, () => run(tx)));
    }
    const source = active && property !== "$client" ? active.transaction : target;
    const value = Reflect.get(source, property);
    return typeof value === "function" ? value.bind(source) : value;
  },
});

export const inRequestTransaction = () => context.getStore() !== undefined;

/** Keep external effects (attachment file cleanup) outside a transaction that may still roll back. */
export function afterCommit(run: () => Promise<unknown>) {
  const active = context.getStore();
  if (active) { active.afterCommit.push(run); return Promise.resolve(); }
  return run();
}

/** A durable lease or recovery effect must live outside the transaction it protects. */
export const outsideTransaction = <T>(run: () => T): T => context.exit(run);

export function afterRollback(run: Effect): void {
  context.getStore()?.afterRollback.push(run);
}

export async function requestTransaction<T>(run: () => Promise<T>): Promise<T> {
  const parent = context.getStore();
  const commits: Effect[] = [], rollbacks: Effect[] = [];
  const execute = (transaction: Tx) => context.run({ transaction, afterCommit: commits, afterRollback: rollbacks }, run);
  let result: T;
  try {
    result = await (parent ? parent.transaction.transaction(execute) : connection.transaction(execute));
  } catch (error) {
    for (const effect of rollbacks) await outsideTransaction(effect).catch((e: unknown) => console.error("Transaction rollback cleanup failed", e));
    throw error;
  }
  if (parent) {
    parent.afterCommit.push(...commits);
    parent.afterRollback.push(...rollbacks);
  } else {
    for (const effect of commits) await effect();
  }
  return result;
}
