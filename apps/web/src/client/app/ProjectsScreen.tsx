// Projects — every project across groups in one table: icon, name (rename inline), lead, items,
// completed %, the per-project "Status follows List" switch, and a ⋯ with the lifecycle rows.
import { isComposing } from "../design/core/shortcuts";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { movesOnCheck } from "../../shared/completion";
import { newId } from "../data/mutations";
import { useProjectMutations } from "../data/projects";
import { projectsOf, useGroups } from "../data/queries";
import { Avatar } from "../design/core/Avatar";
import type { IconName } from "../design/core/Icon";
import { MenuButton, MenuDivider, MenuItem } from "../design/core/Menu";
import { ViewSkeleton } from "../design/core/Skeleton";
import { Switch } from "../design/core/Switch";
import { ProjectIconPicker } from "../design/project/ProjectIconPicker";
import { quote, useFeedback } from "./feedback";
import { avatarColorVar } from "./items";
import { useLifecycle, useRemoveProject } from "./lifecycle";
import { LoadFailed } from "./LoadFailed";
import "../design/core/text.css";
import { TableAddRow } from "./TableAddRow";
import { stepTableRow, useTableRowPageKeys } from "./tableRows";
import "./tables.css";
import { useOpenProject } from "./projectNav";

export function ProjectsScreen() {
  useTableRowPageKeys();
  const groups = useGroups();
  const m = useProjectMutations();
  const removeProject = useRemoveProject();
  const notify = useFeedback((s) => s.notify);
  const go = useOpenProject();
  const navigate = useNavigate();
  const openNewProject = useLifecycle((s) => s.openNewProject);
  const openSettings = useLifecycle((s) => s.openSettings);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  // The icon column is the icon picker's trigger; the row menu's "Change icon" opens it too
  const [iconOpenId, setIconOpenId] = useState<string | null>(null);
  if (groups.isError) return <LoadFailed what="the Projects" error={groups.error} onRetry={() => void groups.refetch()} />;
  if (!groups.data) return <ViewSkeleton view="list" lists={1} />;
  const projects = projectsOf(groups.data);
  const commitRename = (p: { id: string; name: string }) => {
    const v = draft.trim();
    setRenamingId(null);
    if (v && v !== p.name) m.updateProject.mutate({ id: p.id, name: v });
  };
  return (
    <div className="td-table-page">
      <div className="td-table-inner">
        {/* The page header shows the name; this is the page's heading for assistive tech */}
        <h1 className="td-sr-only">Projects</h1>
        <div className="td-table-card">
          <table className="td-table">
            <thead>
              <tr>
                {/* The name header spans the icon column, so its label starts at the table's edge above the row icons */}
                <th colSpan={2}>Project</th>
                <th>Lead</th>
                <th className="td-table-number">Items</th>
                <th className="td-table-number">Completed</th>
                <th className="td-table-link" title="Status follows List: when on, an Item created in or moved to a List with a Status role takes that Status. The Item window then shows the List only; move the Item to change its Status.">
                  Status follows List
                </th>
                <th className="td-table-link" title="When on, checking an Item also moves it to the List with the Done role, and unchecking sends it back. Follows the Status follows List setting until it is set. Subitems stay with their Item.">
                  Checked Items move to Done
                </th>
                <th>
                  <span className="td-sr-only">Settings</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {projects.map((p) => {
                const canAdmin = !p.role || p.role === "owner" || p.role === "admin";
                const canDelete = !p.role || p.role === "owner";
                const renaming = canAdmin && renamingId === p.id;
                const pct = p.itemCount ? Math.round((p.doneCount / p.itemCount) * 100) : null;
                return (
                  <tr
                    key={p.id}
                    className="td-table-row"
                    tabIndex={0}
                    aria-label={`Open ${p.name}`}
                    data-td-hint="table-row"
                    onClick={() => !renaming && go(p.id)}
                    onKeyDown={(e) => {
                      if (stepTableRow(e)) return;
                      if ((e.key === "Enter" && !isComposing(e) || e.key === " ") && e.target === e.currentTarget) {
                        e.preventDefault();
                        go(p.id);
                      }
                    }}
                  >
                    <td className="td-table-icon" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                      <ProjectIconPicker bare disabled={!canAdmin} icon={p.icon as IconName | null} color={p.color} size={16} iconSize={16} label={`Change icon for ${p.name}`} open={iconOpenId === p.id} onOpenChange={(o) => setIconOpenId(o ? p.id : null)} onChange={(v) => m.updateProject.mutate({ id: p.id, icon: v.icon, color: v.color })} />
                    </td>
                    <td className="td-table-name" onClick={renaming ? (e) => e.stopPropagation() : undefined} onKeyDown={renaming ? (e) => e.stopPropagation() : undefined}>
                      {renaming ? (
                        <input className="td-table-rename" autoFocus value={draft} aria-label={`Rename ${p.name}`} onChange={(e) => setDraft(e.target.value)} onFocus={(e) => e.target.select()} onBlur={() => commitRename(p)} onKeyDown={(e) => {
                          if (e.key === "Enter" && !isComposing(e)) commitRename(p);
                          else if (e.key === "Escape") setRenamingId(null);
                        }} />
                      ) : (
                        <>
                          {p.name}
                          {/* The group leads to the Project groups page (without opening the project) */}
                          <span className="td-table-sub">
                            <button type="button" className="td-table-sublink" aria-label={`${p.groupName}: open Project groups`} onClick={(e) => {
                              e.stopPropagation();
                              void navigate({ to: "/groups" });
                            }}>
                              {p.groupName}
                            </button>
                          </span>
                        </>
                      )}
                    </td>
                    <td>
                      {p.lead ? (
                        <span className="td-table-lead" title={p.lead}>
                          <Avatar name={p.lead} src={p.leadImage ?? undefined} color={avatarColorVar(p.leadAvatarColor)} size={22} decorative />
                          <span className="td-table-leadname">{p.lead}</span>
                        </span>
                      ) : (
                        <span className="td-table-dim">—</span>
                      )}
                    </td>
                    <td className="td-table-number">{p.itemCount}</td>
                    <td className="td-table-number">{pct != null ? `${pct}%` : <span className="td-table-dim">—</span>}</td>
                    <td className="td-table-link" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                      {/* The plain knob, as in Project settings; a flip says what changed with Undo, since a scanning click can hit it */}
                      <Switch disabled={!canAdmin} checked={p.linkStatuses} aria-label={`Status follows List for ${p.name}`} onChange={(v) => m.updateProject.mutate({ id: p.id, linkStatuses: v }, { onSuccess: () => notify({ message: `Turned ${v ? "on" : "off"} Status follows List for ${quote(p.name)}`, icon: "settings", restore: () => m.updateProject.mutateAsync({ id: p.id, linkStatuses: p.linkStatuses }) }) })} />
                    </td>
                    <td className="td-table-link" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                      <Switch disabled={!canAdmin} checked={movesOnCheck(p)} aria-label={`Checked Items move to Done for ${p.name}`} onChange={(v) => m.updateProject.mutate({ id: p.id, checkedMove: v }, { onSuccess: () => notify({ message: `Turned ${v ? "on" : "off"} Checked Items move to Done for ${quote(p.name)}`, icon: "settings", restore: () => m.updateProject.mutateAsync({ id: p.id, checkedMove: p.checkedMove }) }) })} />
                    </td>
                    <td className="td-table-set" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                      <span className="td-table-tools">
                        <MenuButton label={`Settings for ${p.name}`} tooltip="Project settings" placement="bottom-end" tier="detached" size={28} iconSize={16}>
                          <MenuItem icon="settings" onSelect={() => openSettings(p.id)}>
                            Project settings
                          </MenuItem>
                          {canAdmin && <MenuItem
                            icon="pencil"
                            onSelect={() => {
                              setDraft(p.name);
                              setRenamingId(p.id);
                            }}
                          >
                            Rename
                          </MenuItem>}
                          {canAdmin && <MenuItem icon="shapes" onSelect={() => setTimeout(() => setIconOpenId(p.id))}>
                            Change icon
                          </MenuItem>}
                          <MenuItem icon="copy" onSelect={() => m.createProject.mutate({ id: newId(), groupId: p.groupId, name: `${p.name} (copy)`, copyFrom: p.id }, { onSuccess: () => notify({ message: `Duplicated ${quote(p.name)} — Lists and settings, not the Items`, icon: "check" }) })}>
                            Duplicate
                          </MenuItem>
                          {canAdmin && <MenuDivider />}
                          {canAdmin && <MenuItem
                            icon="archive"
                            onSelect={() => removeProject(p, "archive")}
                          >
                            Archive
                          </MenuItem>}
                          {canDelete && <MenuItem
                            icon="trash-2"
                            danger
                            onSelect={() => removeProject(p, "delete")}
                          >
                            Delete
                          </MenuItem>}
                        </MenuButton>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <TableAddRow label="New Project" onClick={() => openNewProject()} />
        </div>
      </div>
    </div>
  );
}
