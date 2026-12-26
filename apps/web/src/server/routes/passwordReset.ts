// The emailed reset link lands on /reset?token=… without the address in it (browser history and proxy logs
// would keep it). The "Set a new password" card asks here whose link it is, to name the account and to log
// in with the new password afterwards. Holding the token already lets someone set that account's password,
// so naming its address reveals nothing more.
import { and, eq, gt } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";

import { db } from "../db";
import { users, verifications } from "../db/schema";
import { fail, validate } from "../errors";

export const passwordResetRoute = new Hono().post("/email", validate("json", z.object({ token: z.string().min(1).max(200) })), async (c) => {
  const { token } = c.req.valid("json");
  const [row] = await db
    .select({ email: users.email })
    .from(verifications)
    .innerJoin(users, eq(users.id, verifications.value))
    .where(and(eq(verifications.identifier, `reset-password:${token}`), gt(verifications.expiresAt, new Date())));
  return row ? c.json({ email: row.email }) : fail(c, 404, "This reset link has expired");
});
