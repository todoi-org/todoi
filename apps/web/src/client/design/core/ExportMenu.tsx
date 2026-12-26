// ExportMenu — export an item, a view or the whole Project: PDF · Markdown · JSON · CSV rows with the extension as a mono
// trail, one summary note, an optional Print row. Menu rows, so it lives inside an existing menu
// (a ⋯ drill view) or behind ExportButton. Spec: DESIGN.md › Export & print.

import { isComingSoon } from "../../../shared/projectDoc/comingSoon";
import type { IconName } from "./Icon";
import { MenuButton, MenuDivider, MenuDrillHead, MenuGroup, MenuItem, MenuNote } from "./Menu";
import "./ProjectPicker.css";
import "./ExportMenu.css";

export type ExportFormatId = "pdf" | "md" | "yaml" | "json" | "csv";
export interface ExportFormat {
  id: ExportFormatId;
  label: string;
  ext: string;
  icon: IconName;
  hint: string;
}
const FORMATS: ReadonlyArray<ExportFormat> = [
  { id: "pdf", label: "PDF", ext: ".pdf", icon: "file-text", hint: "Laid out as shown — for print and sharing" },
  { id: "md", label: "Markdown", ext: ".md", icon: "file-code", hint: "Embridge format — imports back into Todoi" },
  { id: "yaml", label: "YAML", ext: ".yaml", icon: "file-code-2", hint: "Todoi Project file — imports back; attachments are links" },
  { id: "json", label: "JSON", ext: ".json", icon: "file-code-2", hint: "Todoi Project file — imports back; attachments are links" },
  { id: "csv", label: "CSV", ext: ".csv", icon: "table", hint: "One row per Item — for spreadsheets" },
];
/** The formats on offer: one that isn't ready (comingSoon.ts) has no row. */
export const EXPORT_FORMATS = FORMATS.filter((f) => !isComingSoon(f.id));

/**
 * "This list view · 7 items · filters applied" / "This Item · 3 subitems · Comments included" /
 * "The whole Project · 42 items · hidden Lists and done Items included"
 */
export function exportSummary({ scope = "view", count, filtered, view, subitems, comments }: { scope?: ExportScope; count?: number; filtered?: boolean; view?: string; subitems?: number; comments?: boolean }): string {
  const items = (n: number) => `${n} item${n === 1 ? "" : "s"}`;
  if (scope === "project") return ["The whole Project", count != null && items(count), "hidden Lists and done Items included"].filter(Boolean).join(" · ");
  const parts = [scope === "item" ? "This Item" : view ? `This ${view.toLowerCase()} view` : "This view"];
  if (scope === "item") {
    if (subitems) parts.push(`${subitems} subitem${subitems === 1 ? "" : "s"}`);
    if (comments) parts.push("Comments included");
  } else {
    if (count != null) parts.push(items(count));
    if (filtered) parts.push("filters applied");
  }
  return parts.join(" · ");
}
export type ExportScope = "item" | "view" | "project";

export interface ExportMenuProps {
  scope?: ExportScope;
  count?: number;
  filtered?: boolean;
  view?: string;
  subitems?: number;
  comments?: boolean;
  summary?: string;
  formats?: ReadonlyArray<ExportFormat>;
  onExport: (format: ExportFormatId) => void;
  onPrint?: () => void;
  printShortcut?: string;
  /** Back arrow + heading above the rows (a ⋯ drill view) */
  onBack?: () => void;
  heading?: string;
}

export function ExportMenu({ scope = "view", count, filtered, view, subitems, comments, summary, formats = EXPORT_FORMATS, onExport, onPrint, printShortcut, onBack, heading }: ExportMenuProps) {
  const title = heading ?? (scope === "item" ? "Export Item" : scope === "project" ? "Export Project" : "Export view");
  const rows = (
    <>
      {formats.map((f) => (
        <MenuItem key={f.id} icon={f.icon} title={f.hint} trailing={<span className="td-export-ext">{f.ext}</span>} onSelect={() => onExport(f.id)}>
          {f.label}
        </MenuItem>
      ))}
      <MenuNote>{summary ?? exportSummary({ scope, count, filtered, view, subitems, comments })}</MenuNote>
      {onPrint ? (
        <>
          <MenuDivider />
          <MenuItem icon="printer" shortcut={printShortcut} onSelect={onPrint}>
            Print
          </MenuItem>
        </>
      ) : null}
    </>
  );
  if (!onBack) return rows;
  // Drill view: Back is a menu row (arrow keys reach it) and the title names the group of export rows.
  return (
    <MenuGroup>
      <MenuDrillHead title={title} onBack={onBack} />
      {rows}
    </MenuGroup>
  );
}

/** An IconButton that opens the ExportMenu. */
export function ExportButton({ label = "Export", tooltip = "Export", variant = "ghost", size = 32, tier = "menu", width = 232, ...menu }: ExportMenuProps & { label?: string; tooltip?: string; variant?: "ghost" | "chrome"; size?: number; tier?: "menu" | "nav" | "detached" | "toolbar"; width?: number }) {
  return (
    <MenuButton icon="file-output" label={label} tooltip={tooltip} variant={variant} size={size} tier={tier} width={width}>
      <ExportMenu {...menu} />
    </MenuButton>
  );
}
