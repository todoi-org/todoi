// CreatorPicker — who an Item is said to be created by: a person, an AI agent, or a person with an agent. A quiet text
// action ("Change") on the Item's "added" Activity row opens MemberPicker's searchable check rows in two groups, one
// pick in each; a name nobody has yet becomes an agent. What is ticked when it closes is saved; with nobody left picked
// nothing is, since an Item always has a creator. Spec: DESIGN.md › Activity entries.
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { Avatar } from "../core/Avatar";
import { Icon } from "../core/Icon";
import type { PickableMember } from "../core/MemberPicker";
import { Popover, usePickerOpen, type PickerOpenProps } from "../core/Popover";
import "../core/ItemPicker.css";
import "../core/Menu.css";
import "../core/MemberPicker.css";
import "./CreatorPicker.css";

/** `person` is an id among `people`; an agent of "" is one nobody named */
export interface CreatorValue {
  person: string | null;
  agent: string | null;
}
export interface CreatorPickerProps extends Pick<PickerOpenProps, "open" | "onOpenChange" | "defaultOpen"> {
  value: CreatorValue;
  /** The Project's members, and whoever else the Item names now */
  people: ReadonlyArray<PickableMember>;
  /** Agent names to offer, without the word "Agent" */
  agents: ReadonlyArray<string>;
  /** Once, as the picker closes: always a person, an agent or both */
  onChange: (value: CreatorValue) => void;
}
const MAX_NAME = 80;
const nobody = (v: CreatorValue) => v.person === null && v.agent === null;

export function CreatorPicker({ value, people, agents, onChange, open, onOpenChange, defaultOpen }: CreatorPickerProps) {
  const pop = usePickerOpen({ open, onOpenChange, defaultOpen });
  const [q, setQ] = useState("");
  // Focus goes back in the closing commit, while the panel still fades: once it has gone, the Item's dialog takes focus
  // to itself, over the trigger (core/returnFocus.ts). A press elsewhere keeps the focus it took.
  const trigger = useRef<HTMLButtonElement>(null);
  const handBack = useRef(false);
  useLayoutEffect(() => {
    if (!pop.open && handBack.current) trigger.current?.focus();
    handBack.current = false;
  }, [pop.open]);
  // What is ticked while it's open: unticking the one person before picking an agent is a step, not an answer.
  // `from` is what the first tick changed.
  const [draft, setDraft] = useState<{ from: CreatorValue; to: CreatorValue } | null>(null);
  const picked = draft?.to ?? value;
  const known = !nobody(value);
  const query = q.trim().replace(/\s+/g, " ");
  const has = (s: string | null | undefined) => !!s?.toLowerCase().includes(query.toLowerCase());
  const same = (a: string | null, b: string | null) => a?.toLowerCase() === b?.toLowerCase();
  const personRows = people.filter((m) => !query || has(m.name) || has(m.nickname) || has(m.email));
  const allAgents = picked.agent !== null && !agents.some((a) => same(picked.agent, a)) ? [picked.agent, ...agents] : agents;
  const agentRows = allAgents.filter((a) => !query || has(a || "Unnamed agent"));
  const fresh = query && !allAgents.some((a) => same(query.replace(/^agent /i, ""), a)) && !people.some((m) => same(m.name, query) || same(m.nickname ?? null, query)) ? query.replace(/^agent /i, "") : null;
  // Saved once, as it closes: an agent unticked by mistake and ticked again is still the one whose AI and people are known.
  // Only what was changed here: a teammate may have changed the rest meanwhile.
  const save = () => {
    if (!draft || nobody(draft.to)) return;
    const next = { person: draft.to.person === draft.from.person ? value.person : draft.to.person, agent: same(draft.to.agent, draft.from.agent) ? value.agent : draft.to.agent };
    if (!nobody(next) && (next.person !== value.person || !same(next.agent, value.agent))) onChange(next);
  };
  const unsaved = useRef(save);
  useLayoutEffect(() => {
    unsaved.current = save;
  });
  // The Item's window may close with the picker still open.
  useEffect(() => () => unsaved.current(), []);
  const tick = (part: Partial<CreatorValue>) => setDraft({ from: draft?.from ?? value, to: { ...picked, ...part } });
  const togglePerson = (id: string) => tick({ person: picked.person === id ? null : id });
  const toggleAgent = (name: string) => tick({ agent: same(picked.agent, name) ? null : name });
  const add = (name: string) => {
    toggleAgent(name);
    setQ("");
  };
  const first = () => {
    if (!query) return;
    if (personRows[0]) togglePerson(personRows[0].id);
    else if (agentRows[0] !== undefined) toggleAgent(agentRows[0]);
    else if (fresh) add(fresh);
  };
  const row = (key: string, checked: boolean, label: string, onToggle: () => void, glyph: React.ReactNode, sub?: string | null) => (
    <div
      key={key}
      className="td-picker-row"
      role="checkbox"
      tabIndex={0}
      aria-checked={checked}
      aria-label={label}
      onClick={onToggle}
      onKeyDown={(e) => {
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          onToggle();
        }
      }}
    >
      {glyph}
      <span className="td-member-picker-name">{label}</span>
      {sub ? <span className="td-member-picker-sub">{sub}</span> : null}
      {checked ? <Icon name="check" size={14} className="td-member-picker-check" /> : null}
    </div>
  );
  const bot = <Icon name="bot" size={16} className="td-creator-picker-glyph" />;
  return (
    <Popover
      open={pop.open}
      onOpenChange={(o, reason) => {
        handBack.current = !o && reason !== "outside" && reason !== "focus-out";
        pop.setOpen(o, reason);
        setQ("");
        if (o) return;
        save();
        unsaved.current = () => {};
        setDraft(null);
      }}
      finalFocus={() => false}
      tier="detached"
      width={264}
      role="dialog"
      aria-label="Created by"
      trigger={
        <button ref={trigger} type="button" className="td-comment-action td-creator-picker-trigger" aria-label={known ? "Change who created this Item" : "Set who created this Item"}>
          {known ? "Change" : "Set creator"}
        </button>
      }
    >
      <div className="td-picker-search td-member-picker-search">
        <Icon name="search" size={14} />
        <input
          className="td-picker-input"
          autoFocus
          maxLength={MAX_NAME}
          placeholder="Search or name an agent…"
          aria-label="Search people and agents, or name an agent"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              first();
            } else if (e.key === "ArrowDown") {
              e.preventDefault();
              (e.currentTarget.closest(".td-popover")?.querySelector('[role="checkbox"]') as HTMLElement | null)?.focus();
            } else if (e.key.length === 1) e.stopPropagation();
          }}
        />
      </div>
      <div className="td-picker-list td-creator-picker-list">
        {personRows.length ? (
          <div className="td-menu-group" role="group" aria-label="Person">
            <div className="td-menu-heading" aria-hidden="true">Person</div>
            {personRows.map((m) => row(m.id, picked.person === m.id, m.name, () => togglePerson(m.id), <Avatar name={m.name} src={m.src} color={m.color} size={20} decorative />, m.nickname ? `@${m.nickname}` : m.email))}
          </div>
        ) : null}
        {agentRows.length || fresh ? (
          <div className="td-menu-group" role="group" aria-label="Agent">
            <div className="td-menu-heading" aria-hidden="true">Agent</div>
            {agentRows.map((a) => row(`agent:${a}`, same(picked.agent, a), a || "Unnamed agent", () => toggleAgent(a), bot))}
            {fresh ? (
              <button type="button" className="td-picker-row td-member-picker-action" onClick={() => add(fresh)}>
                <Icon name="plus" size={16} className="td-creator-picker-glyph" />
                <span className="td-member-picker-name">Use agent “{fresh}”</span>
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      {nobody(picked) ? <div className="td-menu-note" role="status">Pick a person or an agent.</div> : null}
    </Popover>
  );
}
