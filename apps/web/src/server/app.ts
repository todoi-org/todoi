import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { requestId } from "hono/request-id";
import { secureHeaders } from "hono/secure-headers";

import { activityRoute, commentsRoute, inboxRoute, itemContentRoute, labelsRoute, savedViewsRoute } from "./routes/content";
import { diskGuard } from "./diskGuard";
import { attachmentsRoute, itemAttachmentsRoute } from "./routes/attachments";
import { avatarsRoute, calendarFeedRoute, exportRoute, feedsRoute, invitesRoute, meRoute, projectInvitesRoute, restoreRoute, tokensRoute } from "./routes/account";
import { deletionRoute, emailChangeRoute, sudoRoute } from "./routes/accountChanges";
import { adminRoute, clientErrorsRoute } from "./routes/admin";
import { passwordResetRoute } from "./routes/passwordReset";
import { cspReportsRoute } from "./routes/cspReports";
import { itemsRoute } from "./routes/items";
import { searchRoute } from "./routes/search";
import { auth, authMiddleware } from "./auth";
import { groupsRoute, listsRoute, projectsRoute, archiveRoute, membersRoute } from "./routes/projects";
import { workspaceMutations } from "./sync";
import { eventsRoute, nudgeAfterWrite, nudgeItemViewers } from "./events";
import { feedRoute } from "./routes/feed";
import { fail, notFound, onError } from "./errors";
import { invalidTokenLimit, LIMITS, rateLimit } from "./rateLimit";
import { routePath, V1_CONTRACT, v1Gate, viaV1 } from "./apiV1";
import { requestLog } from "./requestLog";
import { BUILD } from "../shared/build";
import { MAX_IMPORT_BYTES } from "../shared/import";
import { env } from "./env";
import { openApiDocument } from "./openapi";
import { onPreviewSaved } from "./services/thumbnails";
import { relayThrough, v1Decorate, v1Index, v1Keys } from "./v1Layer";

// An image's preview is made in the background (services/thumbnails.ts): the tabs showing its Item are nudged, or a
// cover already on screen would wait for the next minute's refresh to move over its subject (events.ts).
onPreviewSaved(nudgeItemViewers);

// Throttling (rateLimit.ts). One counter per rule, shared by the paths it covers.
const signInLimit = rateLimit(LIMITS.signIn);
const authEmailLimit = rateLimit(LIMITS.authEmail);

// Chained so Hono can infer the full route type for the RPC client (`hc<AppType>`).
export const app = new Hono({ getPath: routePath })
  .use(requestId())
  // Each request's path, never its query string, with the keys in links masked (requestLog.ts).
  .use(requestLog())
  // Browser hardening on every response, the built client included (index.ts serves it behind these):
  // no MIME sniffing, no framing or embedding by other sites, no referrer, HTTPS only once seen over HTTPS.
  // HSTS covers this host alone, since other subdomains aren't this app's to decide for. The pages'
  // Content-Security-Policy is set where they are served (index.ts, csp.ts).
  .use(secureHeaders({ strictTransportSecurity: "max-age=15552000" }))
  .basePath("/api")
  .get("/health", (c) => c.json({ ok: true, build: BUILD }))
  // Every request from one address, then tighter limits where a request logs in, makes an account or sends email.
  .use("*", rateLimit(LIMITS.address))
  // A disk that is nearly full takes no new guests and nothing large (diskGuard.ts).
  .use("*", diskGuard())
  // /api/v1 is a listed subset of these routes (apiV1.ts); anything else under it is 404.
  .use("*", v1Gate)
  .use("/auth/sign-in/email", signInLimit)
  .use("/auth/passkey/verify-authentication", signInLimit)
  .use("/auth/sign-in/social", signInLimit)
  .use("/auth/magic-link/verify", signInLimit)
  .use("/auth/sign-up/email", rateLimit(LIMITS.signUp))
  .use("/auth/sign-in/anonymous", rateLimit(LIMITS.guest))
  .use("/auth/request-password-reset", authEmailLimit)
  .use("/auth/send-verification-email", authEmailLimit)
  .use("/auth/sign-in/magic-link", authEmailLimit)
  // Better Auth owns /api/auth/*; everything after resolves the session first.
  .on(["GET", "POST"], "/auth/*", (c) => auth.handler(c.req.raw))
  // Calendar apps poll the private feed without a session: the link is the secret (no cookie is read or set).
  .route("/feeds", feedsRoute)
  // Browsers report CSP violations without cookies (csp.ts), so before authentication.
  .use("/csp-reports", rateLimit(LIMITS.cspReports))
  .route("/csp-reports", cspReportsRoute)
  // The reset link's landing, signed out: whose link it is (the address stays out of the URL).
  .use("/password-reset/*", signInLimit)
  .route("/password-reset", passwordResetRoute)
  // API tokens: a budget per token, and tokens that don't work count against their address (before the lookup).
  .use("*", rateLimit(LIMITS.token))
  .use("*", invalidTokenLimit())
  .use("*", authMiddleware)
  // API v1's own layer (v1Layer.ts): Item keys in paths, and keys and links in Item replies.
  .use("*", v1Keys)
  .use("*", v1Decorate)
  .use("/me/export/*", rateLimit(LIMITS.export))
  .use("/me/restore", rateLimit(LIMITS.export))
  .use("/errors", rateLimit(LIMITS.clientErrors))
  // An import is one large JSON request; capped before workspace access reads it (access.ts).
  .use("/projects/import", bodyLimit({ maxSize: MAX_IMPORT_BYTES, onError: (c) => fail(c, 413, "The import is larger than 64 MB") }))
  // Outside workspaceMutations, so other devices are nudged only once a write has committed (events.ts).
  .use("*", nudgeAfterWrite)
  .use("*", workspaceMutations)
  .route("/events", eventsRoute)
  .route("/sync", feedRoute)
  .route("/me", meRoute)
  .route("/me/sudo", sudoRoute)
  .route("/me/email-change", emailChangeRoute)
  .route("/me/deletion", deletionRoute)
  .route("/avatars", avatarsRoute)
  .route("/me/tokens", tokensRoute)
  .route("/me/export", exportRoute)
  .route("/me/restore", restoreRoute)
  .route("/me/calendar-feed", calendarFeedRoute)
  .route("/invites", invitesRoute)
  .route("/projects", projectInvitesRoute)
  .route("/groups", groupsRoute)
  .route("/projects", projectsRoute)
  .route("/projects", membersRoute)
  .route("/admin", adminRoute)
  .route("/errors", clientErrorsRoute)
  .route("/archive", archiveRoute)
  .route("/lists", listsRoute)
  .route("/items", itemsRoute)
  .route("/items", itemContentRoute)
  .route("/items", itemAttachmentsRoute)
  .route("/attachments", attachmentsRoute)
  .route("/labels", labelsRoute)
  .route("/comments", commentsRoute)
  .route("/saved-views", savedViewsRoute)
  .route("/activity", activityRoute)
  .route("/inbox", inboxRoute)
  .route("/search", searchRoute);

// The v1 contract (openapi.ts), built once from the routes above; served under /api/v1 only. Outside the
// chain so the app's RPC type stays the app's own.
let contract: ReturnType<typeof openApiDocument> | undefined;
app.get("/", (c) => (viaV1(c) ? v1Index(c) : notFound(c)));
// A request whose Item key v1Keys resolved runs again through the whole app (v1Layer.ts).
relayThrough((request, c) => Promise.resolve(app.fetch(request, c.env)));
app.get(V1_CONTRACT, (c) => (viaV1(c) ? c.json((contract ??= openApiDocument(app.routes, env.APP_URL))) : notFound(c)));

// One error shape for every refusal and failure (src/shared/errors.ts), with the request id the log line carries.
app.onError(onError).notFound(notFound);

export type AppType = typeof app;
