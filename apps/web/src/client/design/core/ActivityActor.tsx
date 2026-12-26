import type { activityCredit } from "../../../shared/activityCredit";
import { Icon } from "./Icon";

export type ActivitySource = Partial<Omit<ReturnType<typeof activityCredit>, "actor">> & {
  /** Nobody knows who acted: a glyph in place of initials */
  unknown?: boolean;
};

/** A Git co-author shares the sentence, named without the word "agent": the glyph says it, aloud too
 *  unless the agent has no name and is called "Agent". A connection identifies only how the person acted. */
export function ActivityActor({ name, source }: { name: string; source?: ActivitySource }) {
  const { agent, agentOnly, channel } = source ?? {};
  const bot = <Icon name="bot" size={15} style={{ display: "inline-block", verticalAlign: "text-bottom" }} />;
  return (
    <span style={{ overflowWrap: "anywhere" }}>
      {/* An agent on its own goes by its name, without the word; a screen reader still hears it. */}
      {agentOnly && agent !== "Agent" ? <span className="td-sr-only">agent </span> : null}
      <b>{name}</b>
      {agent && !agentOnly ? <> with {agent === "Agent" ? bot : <span role="img" aria-label="agent">{bot}</span>} <b>{agent}</b></> : null}
      {channel ? <> via <Icon name="plug" size={14} style={{ display: "inline-block", verticalAlign: "text-bottom" }} /> <b>{channel}</b></> : null}
    </span>
  );
}
