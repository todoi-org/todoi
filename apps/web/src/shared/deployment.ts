/** Which deployment an operator's email speaks of, by the app's address. */
export type Deployment = "local" | "staging" | "live";
export function deploymentOf(appUrl: string): Deployment {
  let host = "";
  try {
    host = new URL(appUrl).hostname;
  } catch {
    /* not a URL: treated as live */
  }
  if (host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.endsWith(".local")) return "local";
  return host.startsWith("staging.") ? "staging" : "live";
}
