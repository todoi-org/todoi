// SettingsShell — the secondary-page shell shared by /settings and /account: a page nav on the chrome
// (left) and one white card per group of 48px rows (right). Vocabulary: Page › Section › Group › Row;
// a row is a label + optional hint and exactly one control; a group's `heading` opens a subsection above
// its card; a row may fold rows under it (a project and its details). Search filters every row on every page (and matches group titles and headings) and renders
// matches as the same cards with a Page › Section breadcrumb. SettingsPageFrame and
// SettingsCard are the same canvas and card for a page without the nav (Import). Spec: DESIGN.md › Secondary pages.
import { Collapsible } from "@base-ui/react/collapsible";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { Icon, type IconName } from "../core/Icon";
import { count, Mark } from "../core/text";
import { TextField } from "../core/TextField";
import "./SettingsShell.css";

export interface SettingsRow {
  id: string;
  label: ReactNode;
  hint?: string | null;
  /** One control at the trailing edge (a project row pairs a quick bin with its ⋯) */
  control?: ReactNode;
  /** Expanded body under the row (help topics, the import paste area) */
  body?: ReactNode;
  bodyText?: string;
  /** Colour bar before the label (labels) */
  swatch?: string;
  /** Glyph before the label (a project's own icon), in `iconColor` or the hint's ink */
  icon?: IconName;
  iconColor?: string;
  /** Rows folded under this one (a project's details): the label becomes the disclosure, the control stays one control. Closed by default; search results show them open */
  rows?: SettingsRow[];
  /** Mono label (secrets) */
  mono?: boolean;
  /** Extra search terms (shortcut keys) */
  keywords?: ReadonlyArray<string>;
  /** Greyed out: an option that isn't available yet, with a disabled control or a state text such as "Coming soon" */
  disabled?: boolean;
}
export interface SettingsGroup {
  id: string;
  title: string;
  /** Opens a subsection: a heading on the chrome above this card, e.g. "Import & export" in Storage & sync. Section view only; searchable */
  heading?: string;
  /** Quiet text at the trailing edge of the head */
  sub?: string;
  /** One quiet line under the head, above the rows: what the group's rows have in common */
  note?: string;
  /** One control at the very end of the head: the group's own ⋯ menu, for what is done rarely (Disconnect) */
  action?: ReactNode;
  rows: SettingsRow[];
  /** Shown when there are no rows */
  empty?: string;
  tone?: "info" | "warn" | "danger";
  /** Compact field rows */
  fields?: boolean;
  /** Replaces the head (an identity card); the card is then labelled by its title */
  lead?: ReactNode;
  /** Content of its own after the rows, on the card's padding (Account › My activity's log). A search finds the card
   *  by its title, note or section and leads there; the body itself shows only in its section */
  body?: ReactNode;
}
export interface SettingsSection {
  id: string;
  label: string;
  title?: string;
  icon: IconName;
  hint?: string;
  groups: SettingsGroup[];
}
export interface SettingsPage {
  id: string;
  title: string;
  sections: SettingsSection[];
}

export interface SettingsShellProps {
  pages: SettingsPage[];
  page: string;
  section?: string;
  /** A row to land on as the page opens, from a link elsewhere: scrolled into view and lit for a moment, as a search result is */
  landOn?: string;
  /** The page listed first in the nav: the one the visit started on, so opening a section of the other page reorders nothing. Defaults to `page` */
  lead?: string;
  onNavigate: (page: string, section: string, row?: string) => void;
}

/** The row a search result opened scrolls into view as it mounts (or as it becomes the hit). */
const scrollToHit = (el: HTMLElement | null) => el?.scrollIntoView({ block: "center", behavior: "smooth" });

function Row({ row, q = "", hit }: { row: SettingsRow; q?: string; hit?: string | null }) {
  const label = typeof row.label === "string" ? <Mark text={row.label} q={q} /> : row.label;
  const fold = !!row.rows?.length;
  const text = (
    <>
      <span className="td-settings-rowlabel" data-mono={row.mono ? "true" : undefined}>
        {fold ? <Icon name="chevron-right" size={14} className="td-settings-foldchev" /> : null}
        {row.swatch ? <span className="td-settings-bar" style={{ background: row.swatch }} aria-hidden /> : null}
        {row.icon ? <Icon name={row.icon} size={16} color={row.iconColor} className="td-settings-rowicon" /> : null}
        <span>{label}</span>
      </span>
      {row.hint ? (
        <span className="td-settings-rowhint">
          <Mark text={row.hint} q={q} />
        </span>
      ) : null}
    </>
  );
  const isHit = hit === row.id;
  const line = (
    <div className="td-settings-row" data-hit={isHit || undefined} data-disabled={row.disabled || undefined} ref={isHit ? scrollToHit : undefined}>
      {fold ? (
        <Collapsible.Trigger className="td-settings-rowtext td-settings-foldtrigger" data-glyph={row.swatch || row.icon ? "true" : undefined}>
          {text}
        </Collapsible.Trigger>
      ) : (
        <div className="td-settings-rowtext" data-swatch={row.swatch ? "true" : undefined} data-glyph={row.icon ? "true" : undefined}>
          {text}
        </div>
      )}
      <div className="td-settings-row-control">{row.control}</div>
    </div>
  );
  if (fold)
    return (
      // Search results show every fold open, and a result opened from search lands on its fold open
      <Collapsible.Root className="td-settings-fold" defaultOpen={!!q || isHit}>
        {line}
        <Collapsible.Panel className="td-settings-foldrows">
          {row.rows!.map((r) => (
            <Row key={r.id} row={r} q={q} hit={hit} />
          ))}
        </Collapsible.Panel>
      </Collapsible.Root>
    );
  return (
    <>
      {line}
      {row.body ? <div className="td-settings-body">{row.body}</div> : null}
    </>
  );
}

/** One card: head (title, or a breadcrumb button in search results), rows, and anything composed after them. */
export function SettingsCard({ group, crumb, q = "", hit, children }: { group: SettingsGroup; crumb?: { label: string; onOpen: () => void }; q?: string; hit?: string | null; children?: ReactNode }) {
  const headingId = `set-g-${group.id}`;
  return (
    <section className="td-settings-group" data-fields={group.fields || undefined} data-tone={group.tone} aria-labelledby={group.lead ? undefined : headingId} aria-label={group.lead ? group.title : undefined}>
      {group.lead ?? (
        <div className="td-settings-grouphead">
          <h2 className="td-settings-grouptitle" id={headingId}>
            <Mark text={group.title} q={q} />
          </h2>
          {crumb ? (
            <button type="button" className="td-settings-grouppath-btn" onClick={crumb.onOpen} aria-label={`Open ${crumb.label}`}>
              {crumb.label}
              <Icon name="arrow-right" size={12} />
            </button>
          ) : group.sub || group.action ? (
            <span className="td-settings-grouppath">
              {group.sub}
              {group.action ? <span className="td-settings-groupaction">{group.action}</span> : null}
            </span>
          ) : null}
        </div>
      )}
      {group.note ? <p className="td-settings-note td-settings-groupnote">{group.note}</p> : null}
      {!group.rows.length && group.empty ? <p className="td-settings-note">{group.empty}</p> : null}
      {group.rows.map((r) => (
        <Row key={r.id} row={r} q={q} hit={hit} />
      ))}
      {group.body ? <div className="td-settings-groupbody">{group.body}</div> : null}
      {children}
    </section>
  );
}

/** The settings canvas and column without the page nav: a line about the page, then cards. The page header shows the
 * page's name, so `title` is an h1 for assistive tech only. */
export function SettingsPageFrame({ title, crumb, children }: { title: string; crumb?: string; children?: ReactNode }) {
  return (
    <div className="td-settings">
      <div className="td-settings-inner" data-nav="false">
        <div className="td-settings-main">
          <h1 className="td-sr-only">{title}</h1>
          {crumb ? <p className="td-settings-crumb">{crumb}</p> : null}
          {children}
        </div>
      </div>
    </div>
  );
}

const rowText = (r: SettingsRow): string => [typeof r.label === "string" ? r.label : "", r.hint ?? "", r.bodyText ?? "", ...(r.keywords ?? []), ...(r.rows ?? []).map(rowText)].join(" ").toLowerCase();
const groupText = (g: SettingsGroup) => [g.title, g.heading ?? ""].join(" ").toLowerCase();

/** Every row of these groups, the folded ones too. */
const rowsOf = (groups: SettingsGroup[]): SettingsRow[] => groups.flatMap((g) => g.rows.flatMap((r) => [r, ...(r.rows ?? [])]));

/** What a section's long title adds to its name, which heads the page: "Sign-in and security › Devices" → "Sign-in and security". */
function crumbLead(sec: { title?: string; label: string }) {
  if (!sec.title || sec.title === sec.label) return null;
  const tail = ` › ${sec.label}`;
  return sec.title.endsWith(tail) ? sec.title.slice(0, -tail.length) : sec.title;
}

export function SettingsShell({ pages, page, section, landOn, lead, onNavigate }: SettingsShellProps) {
  const [q, setQ] = useState("");
  const [hit, setHit] = useState<string | null>(landOn ?? null);
  // A link that lands on a row while the page is open already (from Account to Settings) lights it too.
  const [landed, setLanded] = useState(landOn);
  if (landOn !== landed) {
    setLanded(landOn);
    if (landOn) setHit(landOn);
  }
  const query = q.trim().toLowerCase();
  const cur = pages.find((p) => p.id === page) ?? pages[0]!;
  const sec = cur.sections.find((s) => s.id === section) ?? cur.sections[0]!;
  const first = pages.find((p) => p.id === lead) ?? cur;
  const results = query
    ? pages.flatMap((p) =>
        p.sections.flatMap((s) =>
          s.groups
            .map((g) => {
              const card = groupText(g) + " " + s.label.toLowerCase();
              return { page: p, section: s, bodyHit: !!g.body && (card + " " + (g.note ?? "").toLowerCase()).includes(query), group: { ...g, body: undefined, rows: g.rows.filter((r) => (rowText(r) + " " + card).includes(query)) } };
            })
            .filter((x) => x.group.rows.length || x.bodyHit),
        ),
      )
    : null;
  const go = (p: string, s: string, row?: string) => {
    setQ("");
    setHit(row ?? null);
    onNavigate(p, s, row);
  };
  const openResult = (x: { page: SettingsPage; section: SettingsSection; group: SettingsGroup }) => {
    go(x.page.id, x.section.id);
    setHit(x.group.rows[0]?.id ?? null);
  };
  // The hit highlight fades after a moment; the scroll itself happens as the row mounts. A row still loading (a
  // project's sync card) gets a few seconds to arrive before the landing is given up.
  const hitHere = !!hit && rowsOf(sec.groups).some((r) => r.id === hit);
  useEffect(() => {
    if (!hit || query) return;
    const t = setTimeout(() => setHit(null), hitHere ? 1600 : 5000);
    return () => clearTimeout(t);
  }, [hit, hitHere, query]);
  // Phone: the nav is one scrolling strip, and the current tab can start off screen (the last ones).
  // Only the strip scrolls, and only sideways; the column nav of wider screens has nothing to scroll.
  const navList = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = navList.current, row = list?.querySelector<HTMLElement>(`[data-nav="${cur.id}/${sec.id}"]`);
    if (!list || !row || list.scrollWidth <= list.clientWidth) return;
    const a = list.getBoundingClientRect(), b = row.getBoundingClientRect();
    if (b.left < a.left || b.right > a.right) list.scrollLeft += b.left - a.left - (a.width - b.width) / 2;
  }, [cur.id, sec.id]);
  const total = results?.reduce((n, x) => n + (x.group.rows.length || 1), 0) ?? 0;
  const matched = results ? `${count(total, "setting")} match “${q.trim()}”` : "";
  return (
    <div className="td-settings">
      <div className="td-settings-inner">
        <nav className="td-settings-nav" aria-label="Settings pages">
          <div className="td-settings-search" role="search">
            <TextField
              dark
              icon="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape" && q) {
                  e.preventDefault();
                  e.stopPropagation();
                  setQ("");
                } else if (e.key === "Enter" && results?.[0]) {
                  e.preventDefault();
                  openResult(results[0]);
                }
              }}
              placeholder="Search settings"
              aria-label="Search settings"
            />
            {q ? (
              <button type="button" className="td-settings-clear" aria-label="Clear search" onClick={() => setQ("")}>
                <Icon name="x" size={14} />
              </button>
            ) : null}
          </div>
          <div className="td-settings-navlist" ref={navList}>
            {[first, ...pages.filter((p) => p.id !== first.id)].map((p) => (
              <div key={p.id} className="td-settings-navpage">
                <div className="td-settings-navhead">{p.title}</div>
                {p.sections.map((s) => (
                  <button key={s.id} type="button" className="td-settings-navrow" data-nav={`${p.id}/${s.id}`} aria-current={!query && p.id === cur.id && s.id === sec.id ? "true" : undefined} onClick={() => go(p.id, s.id)}>
                    <span className="td-settings-navicon">
                      <Icon name={s.icon} size={16} />
                    </span>
                    <span className="td-settings-navlabel">{s.label}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        </nav>
        <div className="td-settings-main">
          {/* Always mounted (so a changed count is announced) and its own node (Minimal hides the crumb). */}
          <p className="td-sr-only" role="status">
            {results ? `${matched}${results.length ? ". Enter opens the first result" : ""}` : ""}
          </p>
          {results ? (
            <>
              <div>
                <h1 className="td-settings-title">Search</h1>
                <p className="td-settings-crumb">
                  {matched}
                  {results.length ? " · Enter opens the first result" : ""}
                </p>
              </div>
              {results.length ? (
                results.map((x) => <SettingsCard key={`${x.page.id}/${x.section.id}/${x.group.id}`} group={x.group} crumb={{ label: `${x.page.title} › ${x.section.label}`, onOpen: () => openResult(x) }} q={query} />)
              ) : (
                <div className="td-settings-group">
                  <div className="td-settings-empty">No settings match “{q.trim()}”</div>
                </div>
              )}
            </>
          ) : (
            <>
              <div>
                {/* The page header names the page (Settings, Account): here the section's name is the title; a
                    page with one section keeps its own */}
                <h1 className="td-settings-title">
                  <span className="td-settings-titlepage">{cur.title}</span>
                  {cur.sections.length > 1 ? <span className="td-settings-titlesec">{sec.label}</span> : null}
                </h1>
                {/* Under it, what the title does not already say */}
                {cur.sections.length > 1 && (crumbLead(sec) || sec.hint) ? (
                  <p className="td-settings-crumb">{[crumbLead(sec), sec.hint].filter(Boolean).join(" · ")}</p>
                ) : null}
              </div>
              {/* One flat list, the heading keyed by its own text */}
              {sec.groups.flatMap((g) => [
                g.heading ? (
                  <div key={`heading:${g.heading}`} className="td-settings-subsection">
                    <div className="td-settings-subsection-head">
                      <h2 className="td-settings-subsection-title">{g.heading}</h2>
                    </div>
                  </div>
                ) : null,
                <SettingsCard key={g.id} group={g} hit={hit} />,
              ])}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** `live`: announce changes (role status); off inside a region that already does @default true */
export function StatusDot({ on, label, live = true }: { on?: boolean; label: string; live?: boolean }) {
  return (
    <span className="td-settings-status" role={live ? "status" : undefined}>
      <span className="td-settings-dot" data-on={on ? "true" : undefined} aria-hidden />
      {label}
    </span>
  );
}

export function SettingsLink({ href, label = "Open" }: { href: string; label?: string }) {
  return (
    <a className="td-settings-link" href={href} target="_blank" rel="noreferrer">
      {label}
      <Icon name="external-link" size={14} />
    </a>
  );
}

export function MonoValue({ value }: { value: string }) {
  return (
    <span className="td-settings-mono" title={value}>
      {value}
    </span>
  );
}
