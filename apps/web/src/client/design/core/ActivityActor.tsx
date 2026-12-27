import type { activityCredit } from "../../../shared/activityCredit";
import { Icon } from "./Icon";

/** Who answers for an agent: another agent (with its AI, if said) or the person at the end of the chain */
export interface ActivityAnswer {
  name: string;
  agent?: boolean;
  model?: string;
}
export type ActivitySource = Partial<Omit<ReturnType<typeof activityCredit>, "actor">> & {
  /** Nobody knows who acted: a glyph in place of initials */
  unknown?: boolean;
  /** The AI the agent ran on, as written: "Claude Opus 5.6" */
  model?: string;
  /** Who answers for the agent, nearest first; the person, when one is named, comes last */
  answersTo?: ReadonlyArray<ActivityAnswer>;
};

/** A Git co-author shares the sentence, named without the word "agent": the glyph says it, aloud too
 *  unless the agent has no name and is called "Agent". A connection identifies only how the person acted.
 *  With an AI or someone answering for the agent, the name reads "Scout (Claude Opus 5.6), for Martin,": a chain of
 *  agents is followed to its person, and one that names no person says so. */
export function ActivityActor({ name, source }: { name: string; source?: ActivitySource }) {
  const { agent, agentOnly, channel, model, answersTo = [] } = source ?? {};
  const bot = <Icon name="bot" size={15} style={{ display: "inline-block", verticalAlign: "text-bottom" }} />;
  const glyph = <span role="img" aria-label="agent">{bot}</span>;
  const facts =
    agent && (model || answersTo.length) ? (
      <>
        {model ? <> ({model})</> : null}
        {answersTo.map((a, i) => (
          <span key={i}>
            , for {a.agent ? <>{glyph} </> : null}
            <b>{a.name}</b>
            {a.model ? <> ({a.model})</> : null}
          </span>
        ))}
        {answersTo.at(-1)?.agent ? " (no person named)" : null}
        {answersTo.length ? "," : null}
      </>
    ) : null;
  return (
    <span style={{ overflowWrap: "anywhere" }}>
      {/* An agent on its own goes by its name, without the word; a screen reader still hears it. */}
      {agentOnly && agent !== "Agent" ? <span className="td-sr-only">agent </span> : null}
      <b>{name}</b>
      {agentOnly ? facts : null}
      {agent && !agentOnly ? <> with {agent === "Agent" ? bot : glyph} <b>{agent}</b>{facts}</> : null}
      {channel ? <> via <Icon name="plug" size={14} style={{ display: "inline-block", verticalAlign: "text-bottom" }} /> <b>{channel}</b></> : null}
    </span>
  );
}
