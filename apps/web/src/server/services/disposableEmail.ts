// Disposable (throwaway) email addresses are refused at sign-up and at a change of address, so that spam
// accounts from Guerrilla Mail, Mailinator, YOPmail and the like don't get in once sign-up is public. Known
// providers come from the `disposable-email-domains-js` package, which packages the community blocklist at
// github.com/disposable-email-domains/disposable-email-domains (about 12,000 domains; `npm update` picks up
// new ones). DISPOSABLE_EMAIL_DOMAINS adds domains the list misses yet; DISPOSABLE_EMAIL_ALLOW excuses a
// domain the list names wrongly. Unknown domains (a company, a small provider) are let in: the list blocks,
// it doesn't vouch. Pure, so unit tests need no environment: auth.ts passes the two settings in.
import { isDisposableEmailDomain } from "disposable-email-domains-js";

import { DISPOSABLE_EMAIL, DISPOSABLE_EMAIL_MESSAGE } from "../../shared/accountLinks";

export { DISPOSABLE_EMAIL, DISPOSABLE_EMAIL_MESSAGE };

/** The operator's additions to the blocklist and exceptions from it (config.ts), lowercased domains */
export interface DisposableLists { block: readonly string[]; allow: readonly string[] }

const NONE: DisposableLists = { block: [], allow: [] };

/** The domain of an address, lowercased and without a trailing dot; null when the address has none */
export function domainOf(email: string): string | null {
  const at = email.lastIndexOf("@");
  if (at < 0) return null;
  const domain = email.slice(at + 1).trim().toLowerCase().replace(/\.$/, "");
  return domain || null;
}

/** Whether `domain` is `listed` or a subdomain of it (mail.example.com under example.com) */
function under(domain: string, listed: string): boolean {
  return domain === listed || domain.endsWith(`.${listed}`);
}

/** Whether the address's domain is a disposable provider: the blocklist or `lists.block`, unless `lists.allow` excuses it */
export function isDisposableAddress(email: string, lists: DisposableLists = NONE): boolean {
  const domain = domainOf(email);
  if (!domain) return false;
  if (lists.allow.some((allowed) => under(domain, allowed))) return false;
  if (lists.block.some((blocked) => under(domain, blocked))) return true;
  return isDisposableEmailDomain(domain);
}
