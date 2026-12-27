// Import — Markdown (the Embridge format Export writes), the todoi file, a Trello board's JSON, or a CSV: pick or
// paste, review what will be created (counts, lists, field mapping, warnings), then create a new
// project in a group. Nothing is written before Create; the server lands the whole plan, or a file's whole
// document, in one transaction. Spec: DESIGN.md › Storage & sync › Import.
import { useEffect, useRef, useState } from "react";

import { wouldExceedMessage } from "../../shared/accountLimits";
import { othersAssigned, othersAssignedInDoc } from "../../shared/import";
import { CODECS } from "../../shared/projectDoc/codecs";
import { orList, TODOI_FILE_FORMATS } from "../../shared/projectDoc/comingSoon";
import { aiWords, creditWords, settleCredits } from "../../shared/projectDoc/credit";
import { decodeUtf8, NotUtf8Error, projectFileSizeProblem } from "../../shared/projectDoc/strict";
import { STATUS_NAMES } from "../../shared/item-status";
import { useMe } from "../data/account";
import { newId } from "../data/mutations";
import { useProjectMutations } from "../data/projects";
import { Button } from "../design/core/Button";
import { Choice } from "../design/core/Choice";
import { Icon, type IconName } from "../design/core/Icon";
import { Segmented } from "../design/core/Segmented";
import { Select } from "../design/core/Select";
import { count, sentence } from "../design/core/text";
import { TextField } from "../design/core/TextField";
import { SettingsCard, SettingsPageFrame } from "../design/settings/SettingsShell";
import { quote, useFeedback } from "./feedback";
import { parseCsv, parseMarkdown, parseProjectFile, parseTrello, planCounts, type ReviewPlan } from "./importData";
import "./import.css";
import { rememberSlug, useOpenProject } from "./projectNav";
import { useGroupChoices } from "./groupChoices";
import { useCurrentUser } from "./session";

type Source = "md" | "trello" | "csv" | "file";
interface SourceSpec {
  label: string;
  icon: IconName;
  accept: string;
  hint: string;
  placeholder: string;
  parse: (text: string, fileName: string | null, opts?: { bullets?: boolean }) => ReviewPlan;
  /** Source field → todoi field → note, for the Review table */
  mapping: Array<[string, string, string]>;
}
const SOURCES: Record<Source, SourceSpec> = {
  md: {
    label: "Markdown",
    icon: "file-text",
    accept: ".md,.markdown,.txt",
    hint: "Embridge, the Markdown task-list format that Export writes",
    placeholder: "# To-do\n- [ ] First item\nprio: high, due: 2026-10-12, tags: design\n  - [ ] A subitem",
    parse: parseMarkdown,
    mapping: [
      ["# Heading", "List", "Kept in order. Lists named like a status (Backlog, To-do, Doing, Review, Done) link to it"],
      ["- [ ] or 1. [ ] line", "Item", "Title and done state"],
      ["Indented item", "Subitem", "Deeper levels become Subitems of the top Item"],
      ["\"…\" or description:", "Description", "Can span several lines"],
      ["status · prio · tags · on · due", "Properties", "Dates: on is the start, due the due date. Tags become labels"],
      ["> comment", "Comment", "Posted by you, headed with the original author and date"],
      ["- [name](path)", "Attachment link", "Shown on the Item as a link; files aren't copied"],
      ["author · author-agent", "Creator", "Who made the Item, as written: a person, an AI, an agent. Members of the new Project are linked"],
      ["Other fields", "—", "Kept for export, not shown yet"],
      ["id · key", "—", "Ids are kept. Keys are Todoi's own, so each Item gets a new one"],
      ["title: in the <!-- --> block", "Project name", "Else the file's name"],
    ],
  },
  trello: {
    label: "Trello",
    icon: "kanban",
    accept: ".json",
    hint: "A board's JSON export: lists, cards, checklists, labels and members",
    placeholder: '{ "name": "Board", "lists": [...], "cards": [...] }',
    parse: parseTrello,
    mapping: [["Board", "Project", "Name and description"], ["List", "List", "Order kept; archived lists left out"], ["Card", "Item", "Title, description, due, labels"], ["Checklist item", "Subitem", "Checked state kept"], ["Member", "Assignee", "Kept when it's you; others arrive unassigned"], ["Attachment", "—", "Files stay in Trello"]],
  },
  csv: {
    label: "CSV",
    icon: "table",
    accept: ".csv,.txt",
    hint: "One row per Item; the first row names the columns (Title, List, Due, Labels, Assignee, Priority, Done)",
    placeholder: "Title,List,Due,Labels\nFirst item,To-do,2026-10-12,design",
    parse: (text, fileName) => parseCsv(text, fileName?.replace(/\.[^.]+$/, "") ?? "CSV import"),
    mapping: [["Title", "Item title", "Required"], ["List", "List", "Created when missing"], ["Status", "Status", "Beside a List column, as Todoi's CSV export has; Done marks the Item done"], ["Start · Due", "Dates", "ISO or Sep 12, 2026"], ["Labels", "Labels", "Comma- or semicolon-separated; created when missing"], ["Assignee", "Assignee", "Kept when it's you; others arrive unassigned"], ["Priority · Done · Description", "Properties", "Optional"], ["Id · Parent", "Subitem", "A row whose Parent is another row's Id, as Todoi 0.1.0 exports them"], ["Other columns", "—", "Ignored; listed under warnings"]],
  },
  file: {
    label: "Todoi file",
    icon: "file-code",
    // The formats switched on (comingSoon.ts): their extensions, their names, a sample in one of them, and the reader for them.
    accept: TODOI_FILE_FORMATS.flatMap((f) => CODECS[f].extensions).join(","),
    hint: `Todoi's ${orList(TODOI_FILE_FORMATS.map((f) => CODECS[f].label))} Project format, as Export writes it`,
    placeholder: TODOI_FILE_FORMATS.includes("yaml")
      ? 'format: todoi.project\nversion: 1\ntitle: "Website"\nlists:\n  - name: "To-do"\n    items:\n      - title: "First item"\n        due: "2026-10-12"'
      : '{\n  "format": "todoi.project",\n  "version": 1,\n  "title": "Website",\n  "lists": [\n    { "name": "To-do", "items": [{ "title": "First item", "due": "2026-10-12" }] }\n  ]\n}',
    parse: (text, fileName) => parseProjectFile(text, fileName, TODOI_FILE_FORMATS),
    mapping: [
      ["lists[].name", "List", "Kept in order. A List named after a status (To-do, Done) is linked to it"],
      ["items[] · subitems[]", "Item · Subitem", "Subitems can't have Subitems of their own"],
      ["status · priority · start · due · dueTime", "Properties", "Same values as the schema, /schema/project-v1.json"],
      ["labels · assignees", "Labels · Assignees", "Labels are created. You're assigned where the file names you; other names are kept for export"],
      ["comments[]", "Comment", "Posted by you, headed with the original author and date"],
      ["attachments[]", "Attachment link", "Shown on the Item as a link; files aren't copied"],
      ["creator · fields.author", "Creator", "Who made the Item: a person, an AI and its details, an agent. Members of the new Project are linked"],
      ["fields", "—", "Others are kept for export, not shown yet"],
      ["id · key", "—", "Ids are kept. Keys are Todoi's own, so each Item gets a new one"],
    ],
  },
};
const SOURCE_OPTIONS = (Object.keys(SOURCES) as Source[])
  .filter((id) => id !== "file" || TODOI_FILE_FORMATS.length > 0)
  .map((id) => ({ id, label: SOURCES[id].label, icon: SOURCES[id].icon }));

export function ImportScreen() {
  const [source, setSource] = useState<Source>("md");
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [plan, setPlan] = useState<ReviewPlan | null>(null);
  const [picks, setPicks] = useState<Readonly<Record<number, "line" | "details">>>({});
  const [name, setName] = useState("");
  const [groupId, setGroupId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const creation = useRef<{ id: string; plan: ReviewPlan; picks: typeof picks; name: string; groupId: string } | null>(null);
  const choices = useGroupChoices();
  const pm = useProjectMutations();
  // Each Review brings its card into view and focus to its heading: it renders below the paste field, out of sight
  const reviewRef = useRef<HTMLDivElement>(null);
  const [reviewed, setReviewed] = useState(0);
  useEffect(() => {
    const heading = reviewed ? reviewRef.current?.querySelector<HTMLElement>("h2") : null;
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    reviewRef.current!.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [reviewed]);
  const notify = useFeedback((s) => s.notify);
  const openProject = useOpenProject();
  const { user } = useCurrentUser();
  const me = useMe();
  const src = SOURCES[source];
  const busy = pm.importProject.isPending;
  const review = (t: string, filename = fileName, bullets = false) => {
    creation.current = null;
    const p = src.parse(t, filename, { bullets });
    // The new Project has only you as a member (shared/import.ts › namesImporter). A file's other names are kept.
    const others = user ? (p.doc ? othersAssignedInDoc(p.doc, user) : othersAssigned(p, user)) : 0;
    const said = p.doc ? `${count(others, "item")} assigned to someone else arrive${others === 1 ? "s" : ""} without them; the names are kept for export. Invite them to the new Project, then assign them` : `${count(others, "item")} assigned to someone else will arrive unassigned. Invite them to the new Project, then assign them`;
    setPlan(others ? { ...p, warnings: [...p.warnings, said] } : p);
    setPicks({});
    setName(p.name);
    // Where the person was last working, in sidebar order
    setGroupId((g) => g ?? choices.defaultGroupId ?? null);
    setReviewed((n) => n + 1);
  };
  const create = () => {
    if (!plan || !groupId || !name.trim()) return;
    const projectName = name.trim();
    const previous = creation.current;
    const id = previous?.plan === plan && previous.picks === picks && previous.name === projectName && previous.groupId === groupId ? previous.id : newId();
    creation.current = { id, plan, picks, name: projectName, groupId };
    pm.importProject.mutate(
      // A file's document goes as it was read, with the creators picked here; the plan only showed it.
      plan.doc ? { id, groupId, name: projectName, doc: plan.credits ? settleCredits(plan.doc, picks) : plan.doc } : { id, groupId, name: projectName, plan },
      {
        onSuccess: (made) => {
          rememberSlug(made.project);
          // The counts Review showed, so the two never disagree.
          const n = planCounts(plan);
          notify({ message: `Imported ${quote(name.trim())}: ${[count(n.lists, "list"), count(n.items, "item"), n.subitems ? count(n.subitems, "subitem") : null].filter(Boolean).join(", ")}`, icon: "check" });
          openProject(id);
        },
      },
    );
  };
  const counts = plan ? planCounts(plan) : null;
  const unsettled = plan?.credits?.filter((c) => !picks[c.at]).length ?? 0;
  const refused = !!plan && !plan.doc && !plan.lists.length && plan.warnings.length > 0;
  // The new Project and its Items must fit the account's limits (shared/accountLimits.ts): said here, before Create, which
  // waits. The server holds the limits anyway.
  const limits = me.data?.limits;
  const overLimit = counts && limits && !refused ? (wouldExceedMessage(limits, "projects", 1) ?? wouldExceedMessage(limits, "items", counts.items + counts.subitems)) : null;
  const warnings = plan ? (overLimit ? [...plan.warnings, overLimit] : plan.warnings) : [];
  return (
    <SettingsPageFrame title="Import" crumb={`Create a Project from a ${orList(["Markdown", ...TODOI_FILE_FORMATS.map((f) => CODECS[f].label), "Trello", "CSV"])} file.`}>
      <SettingsCard
        group={{
          id: "source",
          title: "Source",
          rows: [
            { id: "format", label: "Format", hint: src.hint, control: <Segmented className="td-import-format" aria-label="Format" value={source} options={SOURCE_OPTIONS} onChange={(v) => {
              setSource(v);
              setPlan(null);
            }} /> },
            {
              id: "file",
              label: "File",
              hint: fileName ?? "Pick a file, or paste its contents below",
              control: (
                <>
                  <input ref={fileRef} type="file" accept={src.accept} className="td-import-file" aria-hidden tabIndex={-1} onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    e.target.value = "";
                    const sizeProblem = source === "file" || source === "md" ? projectFileSizeProblem(f.size) : null;
                    if (sizeProblem) {
                      setFileName(f.name);
                      setText("");
                      setPlan({ name: "", lists: [], labels: [], warnings: [sizeProblem] });
                      return;
                    }
                    // Strictly UTF-8: a byte that isn't is refused, never replaced, so nothing changes on the way in.
                    let t: string;
                    try {
                      t = decodeUtf8(await f.arrayBuffer());
                    } catch (err) {
                      if (!(err instanceof NotUtf8Error)) throw err;
                      // Nothing of an earlier file stays on screen as if it were this one's.
                      setFileName(null);
                      setText("");
                      setPlan(null);
                      notify({ message: `${quote(f.name)} can't be read: ${err.message}`, icon: "circle-alert" });
                      return;
                    }
                    setFileName(f.name);
                    setText(t);
                    review(t, f.name);
                  }} />
                  <Button icon="upload" onClick={() => fileRef.current?.click()}>
                    Choose file
                  </Button>
                </>
              ),
            },
          ],
        }}
      >
        <div className="td-import-paste">
          <TextField multiline rows={6} value={text} aria-label={`${src.label} contents`} placeholder={src.placeholder} onChange={(e) => {
            setText(e.target.value);
            setPlan(null);
          }} />
          <div className="td-import-paste-foot">
            <Button variant="primary" icon="file-search" disabled={!text.trim()} onClick={() => review(text)}>
              Review import
            </Button>
          </div>
        </div>
      </SettingsCard>
      {plan && counts ? (
        <div ref={reviewRef}>
        <SettingsCard
          group={{
            id: "review",
            title: "Review",
            tone: warnings.length || unsettled ? "warn" : undefined,
            // A refused file shows its reasons first: no counts, no name or group to fill in.
            sub: refused ? undefined : [count(counts.lists, "list"), count(counts.items, "item"), count(counts.subitems, "subitem"), count(counts.labels, "label"), counts.comments ? count(counts.comments, "comment") : null].filter(Boolean).join(" · "),
            rows: refused ? [] : [
              { id: "name", label: "Project name", hint: "Created in the group you pick", control: <TextField value={name} aria-label="Project name" onChange={(e) => setName(e.target.value)} /> },
              { id: "group", label: "Project group", control: <Select aria-label="Project group" value={groupId} options={choices.groups.map((g) => ({ value: g.id, label: g.name, icon: "folders" as IconName }))} onChange={(v) => setGroupId(v)} placement="bottom-end" tier="detached" width={220} /> },
            ],
          }}
        >
          <div className="td-import-body">
            {warnings.length ? (
              <>
                <div className="td-import-head">{refused ? "This file can't be imported" : "Check before creating"}</div>
                {warnings.map((w) => (
                  <div key={w} className="td-import-warn">
                    <Icon name="circle-alert" size={14} />
                    {sentence(w)}
                  </div>
                ))}
                {/* `*` and `+` bullets are free text in Embridge; Import alone offers to keep them. */}
                {plan.plainBullets ? (
                  <div className="td-import-warn-action">
                    <Button icon="list-checks" onClick={() => review(text, fileName, true)}>
                      Import these lines as Items
                    </Button>
                  </div>
                ) : null}
              </>
            ) : null}
            {plan.credits ? (
              <>
                <div className="td-import-head">Choose who made {plan.credits.length === 1 ? "this Item" : "these Items"}</div>
                <p className="td-import-ask">The file's author line and its creator details disagree. Todoi writes both from the one you keep.</p>
                {plan.credits.map((c) => (
                  <fieldset key={c.at} className="td-choices td-import-credit">
                    <legend>
                      <span className="td-sr-only">Who made </span>
                      {c.title}
                    </legend>
                    {([["line", "Keep the author line"], ["details", "Keep the details"]] as const).map(([side, label]) => (
                      <Choice key={side} name={`import-credit-${c.at}`} title={label} checked={picks[c.at] === side} onChange={() => setPicks((all) => ({ ...all, [c.at]: side }))}>
                        <span className="td-import-credit-who">{creditWords(c[side])}</span>
                        {c[side].ai ? <span className="td-import-credit-who">AI details: {aiWords(c[side].ai)}</span> : null}
                      </Choice>
                    ))}
                  </fieldset>
                ))}
              </>
            ) : null}
            {!refused ? (
              <>
                <div className="td-import-head">Lists that will be created</div>
                <ul className="td-import-list">
                  {plan.lists.map((l, i) => (
                    <li key={i}>
                      {l.name} · {count(l.items.length, "item")}
                      {l.statusRole ? ` · linked to ${STATUS_NAMES[l.statusRole]}` : ""}
                    </li>
                  ))}
                  {!plan.lists.length ? <li>No Lists found</li> : null}
                </ul>
              </>
            ) : null}
            <div className="td-import-head">How {src.label} fields map</div>
            <table className="td-import-table">
              <thead>
                <tr>
                  <th>{src.label}</th>
                  <th>Todoi</th>
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                {src.mapping.map((r) => (
                  <tr key={r[0]}>
                    <td className="td-import-strong">{r[0]}</td>
                    <td>{r[1]}</td>
                    <td>{r[2]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SettingsCard>
        </div>
      ) : null}
      {plan && counts ? (
        <SettingsCard
          group={{
            id: "create",
            title: "Create",
            rows: [
              {
                id: "confirm",
                label: "Create the Project",
                hint: unsettled ? `Choose who made ${count(unsettled, "item")} first` : "Nothing is saved until you create it",
                control: (
                  <>
                    <Button variant="ghost" onClick={() => setPlan(null)}>
                      Cancel
                    </Button>
                    <Button variant="primary" icon="plus" disabled={busy || !name.trim() || !groupId || refused || !!overLimit || unsettled > 0 || (!plan.doc && !counts.items)} onClick={create}>
                      {busy ? "Creating…" : "Create Project"}
                    </Button>
                  </>
                ),
              },
            ],
          }}
        />
      ) : null}
    </SettingsPageFrame>
  );
}
