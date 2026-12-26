// How many invite emails todoi sends (table invite_emails): per inviter in any 24 hours, and per address in any
// 7 days whoever invites. Past either, the invite is still made and the inviter gets its link to send themselves.
export const INVITE_EMAILS_PER_DAY = 50;
/** Invite emails one address receives from todoi in any 7 days, from all inviters together */
export const INVITE_EMAILS_PER_ADDRESS = 3;
export const INVITE_ADDRESS_WINDOW_DAYS = 7;

/**
 * How many people may join a Project with one invite link (a reusable invite: Project settings › Members › Invite link),
 * so a link that got further than the admin meant adds a bounded number of people. Reset link starts a new count.
 */
export const INVITE_LINK_MAX_JOINS = 100;
/** The roles an invite link may give: never Admin or Owner, since nobody chose the people who use it */
export const INVITE_LINK_ROLES = ["editor", "viewer"] as const;
export type InviteLinkRole = (typeof INVITE_LINK_ROLES)[number];
/** An invite link that took all the people it may: closed like an expired one, until an admin resets it */
export const inviteLinkFull = (invite: { reusable: boolean; uses: number }) => invite.reusable && invite.uses >= INVITE_LINK_MAX_JOINS;

/** Why an invite that was to be emailed wasn't (services/inviteEmails.ts): the inviter's limit or the address's. */
export type InviteNotEmailed = "inviter-limit" | "address-limit";

/**
 * What the inviter is told when a limit kept the invite from being emailed; the app adds how the link reaches them. The
 * address limit doesn't say how many: the others who invited the address are none of the inviter's business.
 */
export const inviteNotEmailedMessage = (reason: InviteNotEmailed) =>
  reason === "inviter-limit"
    ? `Todoi has sent ${INVITE_EMAILS_PER_DAY} invite emails for you in the last 24 hours, the most per account.`
    : `This address got several invite emails from Todoi in the last ${INVITE_ADDRESS_WINDOW_DAYS} days.`;
