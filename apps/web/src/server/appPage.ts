// The app's page as this server offers it, and which paths only a build file answers.
import type { SignUpMode } from "../shared/accountLinks";

/**
 * The page marked `<html data-sign-up>` unless sign-up is open. Invite-only servers make no guest workspaces;
 * a server that takes no new accounts for now leaves the app's ways to create one out (client/auth.ts ›
 * signUpClosed).
 */
export const appDocument = (html: string, signUp: SignUpMode) => (signUp === "open" ? html : html.replace("<html", `<html data-sign-up="${signUp}"`));

/**
 * Whether the built page is for the path this server runs under (shared/basePath.ts): its scripts load from there. The
 * client gets the path from APP_URL when it is built, so a build for another path would show a blank page.
 */
export const builtFor = (html: string, basePath: string) => html.includes(`src="${basePath}/assets/`);

/**
 * A path only a build file answers: the hashed `/assets/`, or a script, stylesheet, image, font or manifest. One
 * the build doesn't have (a tab still on the build before a deploy asks for its old chunk) is a 404, not the app's
 * page: the browser then reports a failed import the client can recover from, instead of HTML parsed as a script,
 * and a missing image isn't kept as a page by a cache in front.
 */
export const isBuildFile = (path: string) => path.startsWith("/assets/") || /\.(m?js|css|map|png|jpe?g|gif|webp|avif|svg|ico|woff2?|webmanifest|md)$/i.test(path);
