// Project groups — groups with their Item ID prefix, item totals and completion, and for the group's owner an inline
// rename (a click on the name, the caret where it lands, or the pencil the row's hover shows after it), an inline prefix edit and a bin (Delete, which asks first). The rows
// are in the sidebar's order and reorder it: a grip handle at the start of each row drags (pointer events, so a finger
// works where the sidebar's drag and drop doesn't) and Alt+↑↓ moves the focused row. Spec: DESIGN.md › Sidebar reordering.
// `?group=` lands on a group (its Item ID prefix, from a Project's settings): the row in view and lit, its prefix focused.
import { isComposing } from "../design/core/shortcuts";
import { getRouteApi, useRouterState } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";

import type { GroupWithProjects } from "../data/api";
import { useProjectMutations } from "../data/projects";
import { useGroups } from "../data/queries";
import { Icon } from "../design/core/Icon";
import { IconButton } from "../design/core/IconButton";
import { ViewSkeleton } from "../design/core/Skeleton";
import { titleOffsetAt } from "../design/core/text";
import { useGripDrag } from "../design/core/useGripDrag";
import { DEFAULT_NAV } from "../design/navigation/Sidebar";
import { moveAmong, orderBy, orderIds } from "../design/navigation/sidebarArrangement";
import { useLifecycle } from "./lifecycle";
import { LoadFailed } from "./LoadFailed";
import "../design/core/text.css";
import { TableAddRow } from "./TableAddRow";
import { stepTableRow, useTableRowPageKeys } from "./tableRows";
import "./tables.css";
import { useOpenProject } from "./projectNav";
import { useCurrentUser } from "./session";
import { useSidebarOrder } from "./useSidebarOrder";

const route = getRouteApi("/app/groups");

export function GroupsScreen() {
  useTableRowPageKeys();
  const { group: landOn } = route.useSearch();
  const groups = useGroups();
  const m = useProjectMutations();
  const { user } = useCurrentUser();
  const openDeleteGroup = useLifecycle((s) => s.openDeleteGroup);
  const openProject = useOpenProject();
  const openNewGroup = useLifecycle((s) => s.openNewGroup);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState("");
  // A click on the name puts the caret where it landed (as the Item title does); the pencil selects the whole name
  const nameCaret = useRef<number | null>(null);
  const startRename = (g: { id: string; name: string }, caret: number | null = null) => {
    nameCaret.current = caret;
    setNameDraft(g.name);
    setRenamingId(g.id);
  };
  // Groups and their projects as the sidebar arranges them, so a row opens the group's first project there
  const { groups: arranged, order, onReorder } = useSidebarOrder(groups.data, user?.id);
  const rows = orderBy(arranged, order);
  const movable = rows.length > 1;

  // ── Reordering: the groups' places in the top-level order the sidebar shows; its nav rows keep theirs ──
  const cardRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  const [moved, setMoved] = useState<{ id: string; n: number } | null>(null);
  const [say, setSay] = useState("");
  const reorder = (g: GroupWithProjects, index: number) => {
    const top = orderIds(order, [...arranged.map((x) => x.id), ...DEFAULT_NAV.map((n) => n.id)]);
    onReorder(moveAmong(top, new Set(rows.map((x) => x.id)), g.id, index));
    setMoved((was) => ({ id: g.id, n: was ? was.n + 1 : 0 }));
    setSay(`${g.name} moved. ${index + 1} of ${rows.length}.`);
  };
  // Alt+↑↓ keeps the focus on the row it moved
  const focusAfter = useRef<string | null>(null);
  useLayoutEffect(() => {
    const id = focusAfter.current;
    if (!id) return;
    focusAfter.current = null;
    const row = bodyRef.current?.querySelector<HTMLElement>(`[data-group-id="${CSS.escape(id)}"]`);
    if (row && document.activeElement !== row) row.focus();
  });
  const onMoveKey = (e: KeyboardEvent, g: GroupWithProjects) => {
    if (!movable || !e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return false;
    e.preventDefault();
    const j = rows.findIndex((x) => x.id === g.id) + (e.key === "ArrowUp" ? -1 : 1);
    if (j >= 0 && j < rows.length) {
      focusAfter.current = g.id;
      reorder(g, j);
    }
    return true;
  };
  // A grip drag lands between rows: `index` is the row's place once moved, `y` the line's
  const landing = useRef<{ index: number; y: number } | null>(null);
  const [line, setLine] = useState<number | null>(null);
  const place = (g: GroupWithProjects, y: number) => {
    const body = bodyRef.current, box = cardRef.current;
    if (!body || !box) return;
    const rects = [...body.rows].map((r) => r.getBoundingClientRect());
    if (rects.length !== rows.length || !rects.length) return;
    let i = rects.findIndex((r) => y < (r.top + r.bottom) / 2);
    if (i < 0) i = rects.length;
    const from = rows.findIndex((x) => x.id === g.id);
    const top0 = box.getBoundingClientRect().top + box.clientTop;
    const next = i === from || i === from + 1 ? null : { index: i > from ? i - 1 : i, y: (i < rects.length ? rects[i]!.top : rects[rects.length - 1]!.bottom) - top0 };
    if (next?.y === landing.current?.y && next?.index === landing.current?.index) return;
    landing.current = next;
    setLine(next?.y ?? null);
  };
  const { active: dragged, grip } = useGripDrag<GroupWithProjects>(cardRef, {
    place,
    end: (g, commit) => {
      const t = landing.current;
      landing.current = null;
      setLine(null);
      if (commit && t) reorder(g, t.index);
    },
  });
  // A link that lands on a group (Project settings › its Item ID prefix): the row scrolled to the middle, as Settings
  // lands on a row, and washed as a moved row is, its prefix focused so Enter edits it (the row itself where the
  // account may not change it). Once per link followed: each brings its own `groupLanding` (LifecycleDialogs), so the
  // same link followed again from this page, to the same address, lands again. A group that arrives with a later fetch
  // is landed on then, once a name or prefix being typed is done: taking the focus would save it half typed. One the
  // account can't see, nowhere.
  const nonce = useRouterState({ select: (s) => s.location.state.groupLanding });
  const landed = useRef<string | null>(null);
  const present = !!landOn && !!user && rows.some((g) => g.id === landOn);
  const typing = renamingId !== null || editing !== null;
  useEffect(() => {
    const at = `${nonce ?? ""}:${landOn}`;
    if (!landOn || !present || typing || landed.current === at) return;
    const row = bodyRef.current?.querySelector<HTMLElement>(`[data-group-id="${CSS.escape(landOn)}"]`);
    if (!row) return;
    landed.current = at;
    setMoved((was) => ({ id: landOn, n: was ? was.n + 1 : 0 }));
    // Scrolled and focused a frame later. Followed from this page, the router first puts this page's scroll back where
    // it was, and Project settings, closing, gives the focus back to its opener (Base UI, in a microtask): the landing
    // comes after both. Not cancelled with the effect: Strict Mode's second run returns early above.
    const target = row.querySelector<HTMLElement>('.td-table-abbr[role="button"]') ?? row;
    requestAnimationFrame(() => {
      row.scrollIntoView({ block: "center" });
      target.focus({ preventScroll: true });
    });
  }, [nonce, landOn, present, typing]);

  if (groups.isError) return <LoadFailed what="the Project groups" error={groups.error} onRetry={() => void groups.refetch()} />;
  if (!groups.data) return <ViewSkeleton view="list" lists={1} />;
  const commitAbbr = (id: string) => {
    const v = draft.trim().toUpperCase();
    setEditing(null);
    if (/^[A-Z0-9]{2,5}$/.test(v)) m.updateGroup.mutate({ id, keyPrefix: v });
  };
  const commitRename = (g: { id: string; name: string }) => {
    const v = nameDraft.trim();
    setRenamingId(null);
    if (v && v !== g.name) m.updateGroup.mutate({ id: g.id, name: v });
  };
  return (
    <div className="td-table-page">
      <div className="td-table-inner">
        {/* The page header shows the name; this is the page's heading for assistive tech */}
        <h1 className="td-sr-only">Project groups</h1>
        <div ref={cardRef} className="td-table-card" data-dragging={dragged ? "true" : undefined}>
          <table className="td-table">
            <thead>
              <tr>
                {/* The name header spans the handle and icon columns, so its label starts at the table's edge */}
                <th colSpan={3}>Project group</th>
                <th className="td-table-center">Item ID</th>
                <th className="td-table-number">Projects</th>
                <th className="td-table-number">Items</th>
                <th className="td-table-number">Completed</th>
                <th>
                  <span className="td-sr-only">Delete</span>
                </th>
              </tr>
            </thead>
            <tbody ref={bodyRef}>
              {rows.map((g) => {
                const items = g.projects.reduce((n, p) => n + p.itemCount, 0);
                const done = g.projects.reduce((n, p) => n + p.doneCount, 0);
                const renaming = renamingId === g.id;
                const first = g.projects[0];
                const owner = g.ownerId === user?.id;
                return (
                  <tr
                    key={g.id}
                    className="td-table-row"
                    tabIndex={0}
                    aria-label={`Open ${g.name}`}
                    aria-keyshortcuts={movable ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
                    data-group-id={g.id}
                    data-td-hint={movable ? "group-row" : "table-row"}
                    data-drag-self={dragged?.id === g.id ? "true" : undefined}
                    data-moved={moved?.id === g.id ? (moved.n % 2 ? "a" : "b") : undefined}
                    onClick={() => !renaming && first && openProject(first.id)}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget || onMoveKey(e, g) || stepTableRow(e)) return;
                      if ((e.key === "Enter" && !isComposing(e) || e.key === " ") && first) {
                        e.preventDefault();
                        openProject(first.id);
                      }
                    }}
                  >
                    {/* Pointer only and hidden from assistive tech: Alt+↑↓ on the row is the keyboard path */}
                    <td className="td-table-grip" onClick={(e) => e.stopPropagation()}>
                      {movable ? (
                        <span className="td-table-handle" aria-hidden="true" {...grip(g)}>
                          <Icon name="grip-vertical" size={16} />
                        </span>
                      ) : null}
                    </td>
                    <td className="td-table-icon">
                      <Icon name="folders" size={16} color="var(--ink-600)" />
                    </td>
                    <td className="td-table-name" onClick={renaming ? (e) => e.stopPropagation() : undefined} onKeyDown={renaming ? (e) => e.stopPropagation() : undefined}>
                      {renaming ? (
                        <input className="td-table-rename" autoFocus value={nameDraft} aria-label={`Rename ${g.name}`} onChange={(e) => setNameDraft(e.target.value)} onFocus={(e) => {
                          const at = nameCaret.current;
                          nameCaret.current = null;
                          if (at == null) e.target.select();
                          else e.target.setSelectionRange(at, at);
                        }} onBlur={() => commitRename(g)} onKeyDown={(e) => {
                          if (e.key === "Enter" && !isComposing(e)) commitRename(g);
                          else if (e.key === "Escape") setRenamingId(null);
                        }} />
                      ) : owner ? (
                        // Pointer only: the pencil is the keyboard path, and Enter on the row opens it
                        <>
                          <span className="td-table-nametext" onClick={(e) => {
                            e.stopPropagation();
                            startRename(g, titleOffsetAt(e.currentTarget, g.name, e.clientX, e.clientY));
                          }}>
                            {g.name}
                          </span>
                          <IconButton className="td-table-nameedit" name="pencil" label={`Rename ${g.name}`} tooltip="Rename" size={22} iconSize={14} onClick={(e) => {
                            e.stopPropagation();
                            startRename(g);
                          }} />
                        </>
                      ) : (
                        g.name
                      )}
                    </td>
                    {/* The prefix is the group's owner's to change (server: access.ts); others read it, and a click there opens the row */}
                    <td onClick={owner ? (e) => e.stopPropagation() : undefined} onKeyDown={owner ? (e) => e.stopPropagation() : undefined}>
                      <div className="td-table-idcell">
                        {!owner ? (
                          <>
                            <span className="td-table-abbr">{g.keyPrefix}</span>
                            <span className="td-table-idspace" aria-hidden="true" />
                          </>
                        ) : editing === g.id ? (
                          <input className="td-table-idinput" value={draft} autoFocus maxLength={5} aria-label={`Item ID prefix for ${g.name}`} onChange={(e) => setDraft(e.target.value.replace(/[^A-Za-z0-9]/g, ""))} onFocus={(e) => e.target.select()} onBlur={() => commitAbbr(g.id)} onKeyDown={(e) => {
                            if (e.key === "Enter" && !isComposing(e)) commitAbbr(g.id);
                            else if (e.key === "Escape") setEditing(null);
                          }} />
                        ) : (
                          <span className="td-table-abbr" role="button" tabIndex={0} aria-label={`Edit Item ID prefix ${g.keyPrefix} for ${g.name}`} onClick={() => {
                            setEditing(g.id);
                            setDraft(g.keyPrefix);
                          }} onKeyDown={(e) => {
                            if (e.key === "Enter" && !isComposing(e) || e.key === " ") {
                              e.preventDefault();
                              setEditing(g.id);
                              setDraft(g.keyPrefix);
                            }
                          }}>
                            {g.keyPrefix}
                          </span>
                        )}
                        {owner && editing !== g.id ? <IconButton className="td-table-idedit" name="pencil" label={`Edit Item ID prefix for ${g.name}`} tooltip="Edit Item ID prefix" size={22} iconSize={14} onClick={() => {
                          setEditing(g.id);
                          setDraft(g.keyPrefix);
                        }} /> : null}
                      </div>
                    </td>
                    <td className="td-table-number">{g.projects.length}</td>
                    <td className="td-table-number">{items}</td>
                    <td className="td-table-number">{items ? `${Math.round((done / items) * 100)}%` : <span className="td-table-dim">—</span>}</td>
                    {/* Only the group's owner may rename or delete it (server: access.ts); the cell stays so the columns line up */}
                    <td className="td-table-set" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                      {owner ? (
                        <span className="td-table-tools">
                          <IconButton name="trash-2" label={`Delete ${g.name}`} tooltip="Delete" size={28} iconSize={16} onClick={() => openDeleteGroup({ id: g.id, name: g.name, projects: g.projects })} />
                        </span>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {line != null ? <span className="td-table-line" style={{ top: line - 1 }} /> : null}
          <TableAddRow label="New Project group" onClick={openNewGroup} />
        </div>
        <span className="td-sr-only" role="status">
          {say}
        </span>
      </div>
    </div>
  );
}
