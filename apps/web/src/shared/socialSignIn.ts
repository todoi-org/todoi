// Social sign-in: log in or create an account with GitHub or Google, through Better Auth's
// socialProviders (src/server/socialSignIn.ts registers them, the log-in and sign-up pages show the buttons).
//
// Both providers are switched off (`available: false`): the pages show no button for them and the server registers
// neither, even if credentials are set. Before turning one on: SIGN_UP=invite, SIGN_UP=closed and the disposable-address
// check guard only the email sign-up (server/auth.ts › hooks.before), so a new account made through a provider would get
// past them. Give them the same checks first. Then create its OAuth app at the provider (callback
// `${APP_URL}/api/auth/callback/<id>`), set its two env variables (config.ts), and flip `available` here.

export type SocialProviderId = "github" | "google";

export interface SocialProvider {
  id: SocialProviderId;
  /** As the provider writes its own name */
  name: string;
  /** Off until this server's owner has set up the provider's OAuth app (see above) */
  available: boolean;
}

export const SOCIAL_PROVIDERS: readonly SocialProvider[] = [
  { id: "github", name: "GitHub", available: false },
  { id: "google", name: "Google", available: false },
];

/** "GitHub login temporarily unavailable": the line under a provider's disabled button */
export const unavailableMessage = (p: SocialProvider) => `${p.name} login temporarily unavailable`;
