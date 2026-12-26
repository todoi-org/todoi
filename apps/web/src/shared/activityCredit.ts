/** How a change came in when that isn't the app, stored beside the activity's actor. Token names and credentials stay private. */
export interface ActivityVia {
  channel: "API";
}

/**
 * Who a line names: the person, an AI agent, or both. The person stays apart for initials and the Person filter. After a
 * person, "with" and the bot glyph already say "agent", and so does the bot glyph an agent on its own gets in place of
 * initials: the agent goes by its name alone ("Robin with Claude", "Claude"). One nobody named is "Agent".
 */
export function activityCredit(person: string | null | undefined, via?: Partial<ActivityVia> & { agent?: string } | null) {
  const agent = via?.agent === undefined ? undefined : via.agent || "Agent";
  return { actor: person || agent || "Todoi", agent, agentOnly: !!agent && !person, channel: via?.channel };
}
