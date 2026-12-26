// The account caps (shared/accountLimits.ts) on the server. The database holds every write to them: deferred triggers
// refuse a commit that takes an account past a limit (the cap triggers in drizzle/), whichever way the write came in,
// and errors.ts turns that refusal into the API's. This reads an account's use of its limits with the triggers' own SQL
// functions, so Settings, the import review and the invite page count exactly as the refusal does.
import { sql } from "drizzle-orm";

import type { AccountTier } from "../../shared/enums";
import { ACCOUNT_LIMITS, type AccountUsage } from "../../shared/accountLimits";
import { db, type Tx } from "../db";
import { accountLimitFailure, accountLimitRefusal, type AccountLimitRefusal } from "../errors";

/** How many Projects the account is in and how many Items it holds, against its limits; null for no such account. */
export async function accountUsage(userId: string, tx: Tx | typeof db = db): Promise<AccountUsage | null> {
  const { rows } = await tx.execute<{ tier: AccountTier; projects: number; items: number; text: string }>(
    sql`select case when is_anonymous then 'guest' else 'account' end as tier, todoi_account_projects(id) as projects, todoi_account_items(id) as items, todoi_account_text(id) as text from users where id = ${userId}`,
  );
  const row = rows[0];
  if (!row) return null;
  const limits = ACCOUNT_LIMITS[row.tier];
  return { tier: row.tier, projects: { used: Number(row.projects), limit: limits.projects }, items: { used: Number(row.items), limit: limits.items }, text: { used: Number(row.text), limit: limits.text } };
}

/**
 * Text is counted by adding a line per write to text_usage (the text triggers in drizzle/), never by changing one, so saves don't wait
 * for each other. This folds each place's lines into one and drops those of places that are gone.
 */
export async function compactTextUsage(): Promise<void> {
  await db.transaction(async (tx) => {
    // The folded lines are nobody's new text.
    await tx.execute(sql`set local todoi.account_caps = 'off'`);
    await tx.execute(sql`delete from text_usage t where not exists (select 1 from projects p where p.id = t.place) and not exists (select 1 from lists l where l.id = t.place)`);
    await tx.execute(sql`
      with gone as (
        delete from text_usage t using (select place from text_usage group by place having count(*) > 1) many
        where t.place = many.place returning t.place, t.bytes
      )
      insert into text_usage (place, bytes) select place, sum(bytes) from gone group by place having sum(bytes) <> 0`);
  });
}

/**
 * Run a write and, when the caps refuse it, throw the API's refusal in words that fit what was being done (`say`;
 * undefined keeps the usual message). For writes whose default words would mislead, such as handing a Project over.
 */
export async function sayingAccountLimit<T>(viewerId: string, write: () => Promise<T>, say: (refusal: AccountLimitRefusal) => string | undefined | Promise<string | undefined>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    const refusal = accountLimitRefusal(error);
    if (refusal) throw accountLimitFailure(refusal, viewerId, await say(refusal));
    throw error;
  }
}
