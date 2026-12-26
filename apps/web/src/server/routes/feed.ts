import { Hono } from "hono";
import { z } from "zod";

import { viewerOf } from "../auth";
import { fail, validate } from "../errors";
import { feedSince } from "../services/feed";

// GET /api/sync/changes?since= — what this account can see that changed after the cursor (services/feed.ts).
// Without `since` it answers only the current cursor, with `reset`, so a device knows where to start.
export const feedRoute = new Hono().get("/changes", validate("query", z.object({ since: z.coerce.number().int().min(0).optional() })), async (c) => {
  const viewer = viewerOf(c);
  if (viewer.grant) return fail(c, 403, "The change feed is for the Todoi app, not for API tokens");
  return c.json(await feedSince(viewer, c.req.valid("query").since));
});
