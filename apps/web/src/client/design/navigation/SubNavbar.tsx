// SubNavbar — view switcher (List / Board / Calendar + optional Views toggle) and the Filter / Sort /
// Appearance / Members / Share actions. It owns its dropdowns with ONE open-menu value (controllable
// via openMenu / onOpenMenuChange), so exactly one is open at a time and the host can show the Filter
// and Sort rows while their menu is open. Appearance is the quick menu on the shared store (a
// dialog Popover); Share is a Menu with the Project link (a field that copies on click) and share targets. Below the desktop class it is a row of
// its own that never wraps: views left, actions right, stepping down a measured fit ladder (data-fit)
// until it fits — the actions are icons at every width (their names in the hints), then view labels go, then Appearance, Members and
// Share fold into a ⋯ More menu whose rows open the very same panels, anchored to ⋯. The levels show and hide buttons, they never mount them, so
// an open panel or menu and the focus survive a level change. Spec: DESIGN.md › Subnavbar · Responsive.
import { createPortal } from "react-dom";
import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactElement, type ReactNode, type RefObject } from "react";

import { THEME_PREF_DEFAULTS, useAppearance } from "../core/appearance";
import { Checkbox, CheckboxBox } from "../core/Checkbox";
import { COPY_FAILED, copyIcon, useCopy } from "../core/clipboard";
import { Icon, type IconName } from "../core/Icon";
import { EXPORT_FORMATS, ExportMenu, type ExportFormatId } from "../core/ExportMenu";
import { useFitLevel } from "../core/fitLevel";
import { MenuDivider, MenuDrillHead, MenuGroup, MenuHeading, MenuIconButton, MenuItem, MenuNote, MenuPopover, useMenuDrill } from "../core/Menu";
import { Popover } from "../core/Popover";
import { Segmented } from "../core/Segmented";
import { SwatchGroup } from "../core/SwatchGroup";
import { useViewport } from "../core/viewport";
import { MODES, THEMES, getTheme } from "../core/themes";
import { LabelChip } from "../board/LabelChip";
import "../core/text.css";
import "./SubNavbar.css";

export interface SubNavbarView {
  id: string;
  label: string;
  icon?: IconName;
}
export interface SubNavbarAction {
  id: string;
  label: string;
  icon?: IconName;
}
export const DEFAULT_VIEWS: SubNavbarView[] = [
  { id: "list", label: "List", icon: "list" },
  { id: "board", label: "Board", icon: "kanban" },
  { id: "calendar", label: "Calendar", icon: "calendar" },
];
const APPEARANCE_ACTION: SubNavbarAction = { id: "appearance", label: "Appearance", icon: "palette" };
export const DEFAULT_ACTIONS: SubNavbarAction[] = [
  { id: "filter", label: "Filter", icon: "filter" },
  { id: "sort", label: "Sort", icon: "arrow-up-narrow-wide" },
  APPEARANCE_ACTION,
];
const VIS_ICONS: Record<string, IconName> = { Private: "lock", Shared: "users", Public: "globe" };
// Design's list. Instagram, Slack and Discord have no share-a-link URL: they open the service, the link is copied above.
const SHARE_TARGETS: ReadonlyArray<{ id: string; label: string; icon: IconName; href: (u: string) => string }> = [
  { id: "instagram", label: "Instagram", icon: "instagram", href: () => "https://www.instagram.com/" },
  { id: "facebook", label: "Facebook", icon: "facebook", href: (u) => "https://www.facebook.com/sharer/sharer.php?u=" + encodeURIComponent(u) },
  { id: "x", label: "X", icon: "x-logo", href: (u) => "https://twitter.com/intent/tweet?url=" + encodeURIComponent(u) },
  { id: "telegram", label: "Telegram", icon: "send", href: (u) => "https://t.me/share/url?url=" + encodeURIComponent(u) },
  { id: "slack", label: "Slack", icon: "slack", href: () => "https://slack.com/" },
  { id: "discord", label: "Discord", icon: "discord", href: () => "https://discord.com/channels/@me" },
];

export type SubNavbarMenu = "filter" | "sort" | "appearance" | "members" | "share" | "more";
/** The chip row each menu drives: presses there toggle chips without closing the menu. */
const MENU_ROWS: Partial<Record<SubNavbarMenu, string>> = { filter: '[role="toolbar"][aria-label="Filters"]', sort: '[role="toolbar"][aria-label="Sorting"]' };
/** The compact row's fit ladder (data-fit), roomiest first: action icons (the actions are icons at every width) with the views in words; view icons too; folded. */
const FIT_LEVELS = ["actions", "icons", "folded"] as const;
/** Rounded on a phone: the views keep their words for as long as they fit beside Filter, Sort and ⋯ (folded, the views
 * in words), and only then become glyphs; a phone has no width at which every action shows. */
const PHONE_FIT_LEVELS = ["actions", "words", "folded"] as const;
/** Never folded: the most used, and they drive the chip rows under the toolbar. */
const UNFOLDED = new Set(["filter", "sort"]);
/** The panels the More menu's rows open */
const FOLDED_MENUS = new Set<string>(["appearance", "members", "share"]);
/** ⋯, which a folded panel hangs from: a press there is the panel's own (⋯ closes it), not an outside press */
const MORE_BUTTON = '.td-subnav [data-menu="more"]';

/** A toolbar-tier dialog Popover behind an action button (Filter, Sort, Members); its body draws its own header, so the popup is flush. Folded, its button is hidden: it hangs from `anchorRef` (⋯) and `finalFocus` takes focus back there. */
function ActionPopover({ label, trigger, anchorRef, finalFocus, children, width = 296, offset, open, onOpenChange, keepOpenWithin }: { label: string; trigger: ReactElement; anchorRef?: RefObject<HTMLButtonElement | null>; finalFocus?: () => HTMLElement | boolean | null; children: ReactNode; width?: number; offset: number; open: boolean; onOpenChange: (open: boolean) => void; keepOpenWithin?: string }) {
  return (
    <Popover
      open={open}
      offset={offset}
      onOpenChange={onOpenChange}
      keepOpenWithin={keepOpenWithin}
      tier="toolbar"
      placement={anchorRef ? "bottom-end" : "bottom-start"}
      role="dialog"
      aria-label={label}
      width={width}
      className="td-popover-flush"
      trigger={trigger}
      anchorRef={anchorRef}
      finalFocus={finalFocus}
    >
      {children}
    </Popover>
  );
}

export interface SubNavbarProps {
  views?: SubNavbarView[];
  activeView?: string;
  onViewChange?: (id: string) => void;
  actions?: SubNavbarAction[];
  /** An action was opened (or pressed, when it has no menu) */
  onAction?: (id: string) => void;
  /** The one open dropdown; leave undefined to let the SubNavbar keep it */
  openMenu?: SubNavbarMenu | null;
  onOpenMenuChange?: (menu: SubNavbarMenu | null) => void;
  /** Body of the Filter action's Popover (a FilterMenu); without it the action only fires onAction */
  filterMenu?: ReactNode;
  /** Body of the Sort action's Popover (a SortMenu) */
  sortMenu?: ReactNode;
  /** Rounded marks active filters with a dot (Minimal relies on the chip row) */
  filterActive?: boolean;
  /** Marks Sort active while sorting or grouping is applied */
  sortActive?: boolean;
  /** "Import…" in the Share menu's Import & Export group */
  onImport?: () => void;
  /** "Export view…" in the Share menu's Import & Export group, which opens the formats ("Export this view") */
  onExport?: (format: ExportFormatId) => void;
  exportCount?: number;
  exportFiltered?: boolean;
  /** "Export Project…" beside it: the whole Project, hidden Lists and done Items included (no PDF: that prints the view) */
  onExportProject?: (format: ExportFormatId) => void;
  exportProjectCount?: number;
  /** Body of the Members action's Popover (a MembersMenu); renders the Members button */
  membersMenu?: ReactNode;
  /** "Invite members…" in the Share menu too, under Share to…: people who press Share to add someone find it there. Pass it only to a person who may invite */
  onInvite?: () => void;
  /** "Copy invite link" under it: the Project's invite link, whose preview names the Project (the Project link's doesn't). Pass it only to a person who may invite */
  onCopyInviteLink?: () => void;
  /** @default true */
  share?: boolean;
  projectUrl?: string;
  /** @default "Private" */
  visibility?: "Private" | "Shared" | "Public";
  /** "More options" footer in the Appearance menu → Settings › Appearance */
  onOpenAppearance?: () => void;
  /** Appearance-menu "Checked items move to Done" row, below Colorize Board columns: a shortcut, not a toggle. The setting
   * belongs to the project (ProjectPanel › Defaults, the Projects page). Laid out like its checkbox neighbours (box,
   * label) with a chevron on the right: the box shows `checkedMove` and a click anywhere on the row calls
   * onOpenCheckedMove (the menu closes first). Rendered only when onOpenCheckedMove is given */
  checkedMove?: boolean;
  onOpenCheckedMove?: () => void;
  /** Adds "Views", first of the view tools (before Filter), that toggles the saved-views row */
  savedViewsToggle?: boolean;
  savedViewsOpen?: boolean;
  onSavedViewsToggle?: (open: boolean) => void;
  /** Desktop: the element on the page's title row (PageHeader's `actionsRef`) that takes the Project's own buttons,
   * Members and Share. The view tools (Views, Filter, Sort, Appearance) stay on this row, after the views.
   * Without it every button stays on this row. */
  projectSlot?: HTMLElement | null;
  /** The saved-views row's id (the Views toggle's aria-controls); the host passes the same id to SavedViewTabs */
  savedViewsId?: string;
  style?: CSSProperties;
  className?: string;
}

export function SubNavbar({ views = DEFAULT_VIEWS, activeView, onViewChange, actions = DEFAULT_ACTIONS, onAction, openMenu, onOpenMenuChange, filterMenu, sortMenu, filterActive = false, sortActive = false, onImport, onExport, exportCount, exportFiltered, onExportProject, exportProjectCount, membersMenu, onInvite, onCopyInviteLink, share = true, projectUrl, visibility = "Private", onOpenAppearance, checkedMove = false, onOpenCheckedMove, savedViewsToggle = false, savedViewsOpen = false, onSavedViewsToggle, savedViewsId, projectSlot, style, className }: SubNavbarProps) {
  const ap = useAppearance();
  const vp = useViewport();
  // Below the desktop class the toolbar is a row of its own (the app shell's sub row): the compact row.
  const compact = vp.device !== "desktop";
  const active = activeView ?? views[0]?.id;
  // One open-menu value for all the dropdowns. The ref guards against a late close of the previous
  // menu (its outside press) clearing the one that has just opened.
  const [ownMenu, setOwnMenu] = useState<SubNavbarMenu | null>(null);
  const curMenu = openMenu !== undefined ? openMenu : ownMenu;
  const menuRef = useRef(curMenu);
  useLayoutEffect(() => {
    menuRef.current = curMenu;
  }, [curMenu]);
  const setMenu = (m: SubNavbarMenu | null) => {
    menuRef.current = m;
    if (openMenu === undefined) setOwnMenu(m);
    onOpenMenuChange?.(m);
  };
  const menuState = (id: SubNavbarMenu) => ({
    open: curMenu === id,
    onOpenChange: (open: boolean) => {
      if (open) {
        setMenu(id);
        onAction?.(id);
      } else if (menuRef.current === id) setMenu(null);
    },
  });
  const closeMenu = () => setMenu(null);
  // The compact row's fit ladder: measured, so it holds whatever the row carries (Members once the Project loads,
  // an active filter's dot, either theme). Its key names everything that changes the row's width.
  const rowRef = useRef<HTMLDivElement>(null);
  const foldedActions = actions.filter((a) => !UNFOLDED.has(a.id));
  const canFold = savedViewsToggle || foldedActions.length > 0 || !!membersMenu || share;
  const fitKey = [ap.theme, vp.device, vp.touch, views.map((v) => v.id + ":" + v.label).join(), actions.map((a) => a.id + ":" + a.label).join(), membersMenu ? "members" : "", share ? "share" : "", savedViewsToggle ? "views" : "", filterActive ? "filtered" : "", sortActive ? "sorted" : ""].join("|");
  const levels = canFold && vp.device === "phone" && ap.theme !== "minimal" ? PHONE_FIT_LEVELS : FIT_LEVELS;
  // Desktop and tablet, on a page with a header: the Project's own buttons go to its title row (one open-menu value
  // still holds every dropdown), and the saved-views toggle joins the view tools here. A phone keeps them in the
  // compact row, where they fold into ⋯.
  const split = vp.device !== "phone" && !!projectSlot;
  // A tablet's row then holds the views and four view tools, which fit at its narrowest: it never steps down or folds
  const level = useFitLevel(rowRef, { max: split ? 0 : canFold ? levels.length - 1 : levels.length - 2, enabled: compact, key: fitKey });
  const shown = compact ? levels[level] : undefined;
  // Folded with the views in words is the folded row (data-fit), its views drawn as at the roomiest level
  const viewWords = shown === "words";
  const fit = viewWords ? "folded" : shown;
  const folded = fit === "folded";
  // ⋯ More: below the desktop class it is always there (when anything can fold), and so are the buttons it folds;
  // data-fit shows one or the other (SubNavbar.css). Its rows open the folded panels, which hang from ⋯. A row that
  // opens a panel hands focus to it, so the closing More menu must not take focus back to ⋯; the panel gives it back
  // there when it closes.
  const hasMore = compact && canFold && !split;
  const moreRef = useRef<HTMLButtonElement>(null);
  const handoff = useRef(false);
  const panelOpen = folded && !!curMenu && FOLDED_MENUS.has(curMenu);
  const more$ = menuState("more");
  const moreState = {
    open: more$.open,
    onOpenChange: (open: boolean) => {
      if (open) {
        // ⋯ looks pressed while a folded panel hangs from it: a press closes that panel, as its own button's would
        if (menuRef.current && FOLDED_MENUS.has(menuRef.current)) return setMenu(null);
        handoff.current = false;
      }
      more$.onOpenChange(open);
    },
  };
  const openFolded = (id: string) => {
    if (!FOLDED_MENUS.has(id)) return onAction?.(id);
    handoff.current = true;
    menuState(id as SubNavbarMenu).onOpenChange(true);
  };
  // A folded panel or the More menu closing: focus goes back to ⋯, as it would to a panel's own button — but only from
  // where the closing popup leaves it (nowhere, or still inside it, as it is no longer open). Focus that has moved on
  // stays there: a panel or sheet that has just opened (a shortcut), a dialog the panel opened, a Tab out of it.
  const backToMore = () => {
    const el = typeof document !== "undefined" ? document.activeElement : null;
    const popup = el?.closest(".td-popover");
    return !el || el === document.body || (popup && !popup.hasAttribute("data-open")) ? (moreRef.current ?? true) : false;
  };
  // Folded, a panel's own button is hidden: it hangs from ⋯, and ⋯ closes it
  const foldedRef = folded ? moreRef : undefined;
  const foldedFocus = folded ? backToMore : undefined;
  const foldedKeep = folded ? MORE_BUTTON : undefined;
  const fold = compact ? "true" : undefined;
  // Room again while More is open: ⋯ is hidden, so the open-menu value lets go of its menu. Only once the ladder has
  // settled: a new key steps it up from labels again within the same task, so the check waits for the next frame.
  const unfold = useEffectEvent(() => {
    if (menuRef.current === "more") setMenu(null);
  });
  useEffect(() => {
    if (folded) return;
    const frame = requestAnimationFrame(() => unfold());
    return () => cancelAnimationFrame(frame);
  }, [folded]);
  // The compact row's last button sits at the screen's edge: its hint ends at the button instead of centring past it.
  const lastAction = folded ? "more" : share ? "share" : membersMenu ? "members" : actions[actions.length - 1]?.id;
  const tipSide = (id: string) => (compact && lastAction === id ? "bottom-end" : undefined);
  // The Share menu's drill views: the services to share to and the export formats. Closing returns to the main one.
  const shareDrill = useMenuDrill<"main" | "targets" | "export" | "export-project">("main");
  const share$ = menuState("share");
  const shareState = {
    open: share$.open,
    onOpenChange: (open: boolean) => {
      if (!open) shareDrill.back();
      share$.onOpenChange(open);
    },
  };
  const menuOffset = getTheme(ap.theme).toolbarMenuOffset;
  const [copied, copy] = useCopy();
  const shareUrl = projectUrl ?? (typeof location !== "undefined" ? location.href : "");
  // A refused copy focuses the field with the address selected, for the person's own ⌘C (also after a keyboard copy).
  const shareUrlId = useId();
  const inviteLinkNoteId = useId();
  const copyUrl = () =>
    void copy(shareUrl).then((ok) => {
      if (ok) return;
      const field = document.getElementById(shareUrlId) as HTMLInputElement | null;
      field?.focus();
      field?.select();
    });
  // The display checkboxes, those on by default (in this theme) first and those off below them.
  const themeDefaults = THEME_PREF_DEFAULTS[ap.theme];
  const theme = getTheme(ap.theme);
  const appearanceRows = [
    { id: "ids", on: true, node: (
      <>
        <Checkbox checked={ap.showItemIds} onChange={(v) => ap.set({ showItemIds: v })} label="Show Item IDs" />
        <span className="td-appearance-example" aria-hidden>
          TD-102
        </span>
      </>
    ) },
    { id: "labels", on: true, node: (
      <>
        <Checkbox checked={ap.showLabels} onChange={(v) => ap.set({ showLabels: v })} label="Show labels" />
        <span className="td-appearance-trail td-appearance-example-label" aria-hidden>
          <LabelChip color="teal" text="label" size="sm" />
        </span>
      </>
    ) },
    // Only List view draws Subitems as rows (Board and Calendar count them)
    ...(active === "list" ? [{ id: "subitems", on: true, node: <Checkbox checked={ap.showSubitems} onChange={(v) => ap.set({ showSubitems: v })} label="Show Subitems" /> }] : []),
    // Only List rows are ruled, so Board and Calendar leave the option out
    ...(theme.ruledRows && active === "list" ? [{ id: "dividers", on: themeDefaults.rowDividers, node: <Checkbox checked={ap.rowDividers} onChange={(v) => ap.set({ rowDividers: v })} label="Row dividers" /> }] : []),
    { id: "sidebar", on: themeDefaults.sidebarLeft, node: (
      <>
        <Checkbox checked={ap.sidebarLeft} onChange={(v) => ap.set({ sidebarLeft: v })} label="Sidebar on left side" />
        <span className="td-appearance-trail" aria-hidden>
          <Icon name={ap.sidebarLeft ? "panel-left" : "panel-right"} size={14} />
        </span>
      </>
    ) },
    // Rounded always shows the sidebar's glyphs; Minimal leads with the names unless asked
    ...(theme.projectIcons ? [] : [{ id: "icons", on: themeDefaults.sidebarIcons, node: <Checkbox checked={ap.sidebarIcons} onChange={(v) => ap.set({ sidebarIcons: v })} label="Sidebar icons" /> }]),
    { id: "shortcuts", on: themeDefaults.suggestShortcuts, node: <Checkbox checked={ap.suggestShortcuts} onChange={(v) => ap.set({ suggestShortcuts: v })} label="Suggest shortcuts" /> },
    { id: "colorize", on: themeDefaults.colorizeColumns, node: <Checkbox checked={ap.colorizeColumns} onChange={(v) => ap.set({ colorizeColumns: v })} label="Colorize Board columns" /> },
  ].sort((a, b) => Number(b.on) - Number(a.on));
  const appearanceMenu = (
    <div className="td-appearance-menu">
      <div className="td-appearance-label">Theme</div>
      <Segmented
        stretch
        aria-label="Theme"
        value={ap.theme}
        onChange={(t) => {
          ap.set({ theme: t });
          closeMenu();
        }}
        options={THEMES.map((t) => ({ id: t.id, label: t.label }))}
      />
      <div className="td-appearance-label td-appearance-label-gap">Mode</div>
      <Segmented stretch aria-label="Mode" value={ap.mode} onChange={(m) => ap.set({ mode: m })} options={MODES.map((m) => ({ id: m.id, icon: m.icon, label: m.label }))} />
      <div className="td-appearance-label td-appearance-label-gap">Background</div>
      <SwatchGroup aria-label="Background color" options={ap.backgrounds} value={ap.background} onChange={(c) => ap.set({ background: c })} />
      {ap.foregrounds.length ? (
        <>
          <div className="td-appearance-label td-appearance-label-gap">Foreground</div>
          <SwatchGroup aria-label="Foreground color" options={ap.foregrounds.map((o) => ({ value: o.id, label: o.label, title: o.title, swatch: `linear-gradient(90deg, ${o.list} 50%, ${o.card} 50%)`, ink: o.ink }))} value={ap.foreground} onChange={(id) => ap.set({ foreground: id })} />
        </>
      ) : null}
      <div className="td-appearance-divider" aria-hidden />
      {appearanceRows.map((row) => (
        <div key={row.id} className="td-appearance-row">
          {row.node}
        </div>
      ))}
      {onOpenCheckedMove ? (
        // A project setting, not a device preference: one button laid out like the checkbox rows. The box shows the
        // project's value (decoration, not a second control) and a click anywhere on the row opens where it is set.
        <button
          type="button"
          className="td-appearance-row td-appearance-goto"
          aria-label={`Checked Items move to Done: ${checkedMove ? "on" : "off"}. Opens the Projects page`}
          title="A Project setting. Opens the Projects page, where it is set."
          onClick={() => {
            closeMenu();
            onOpenCheckedMove();
          }}
        >
          <CheckboxBox on={!!checkedMove} />
          <span className="td-appearance-goto-label">Checked Items move to Done</span>
          <Icon name="chevron-right" size={14} className="td-appearance-goto-chevron" />
        </button>
      ) : null}
      {onOpenAppearance ? (
        <button
          type="button"
          className="td-appearance-more"
          onClick={() => {
            closeMenu();
            onOpenAppearance();
          }}
        >
          <Icon name="settings-2" size={14} />
          More options
        </button>
      ) : null}
    </div>
  );
  const toolsPart = (
      <>
        {actions.map((a) => {
          if (a.id === "appearance") {
            return (
              <Popover
                key={a.id}
                {...menuState("appearance")}
                offset={menuOffset}
                tier="toolbar"
                placement={folded ? "bottom-end" : "bottom-start"}
                role="dialog"
                aria-label="Appearance"
                width={264}
                className="td-popover-flush td-appearance-popover"
                trigger={
                  <button type="button" className="td-subnav-action td-tooltip td-tooltip-labeled" data-tip={a.label} data-tip-side={tipSide(a.id)} data-menu="appearance" data-fold={fold}>
                    {a.icon ? <Icon name={a.icon} size={16} /> : null}
                    {a.label}
                  </button>
                }
                anchorRef={foldedRef}
                finalFocus={foldedFocus}
                keepOpenWithin={foldedKeep}
              >
                {appearanceMenu}
              </Popover>
            );
          }
          const menu = a.id === "filter" ? filterMenu : a.id === "sort" ? sortMenu : null;
          const marked = a.id === "filter" ? filterActive : a.id === "sort" && sortActive;
          // The active marker is its own element: the trigger's ::after belongs to the tooltip.
          const button = (
            <button type="button" className="td-subnav-action td-tooltip td-tooltip-labeled" data-tip={a.label} data-tip-side={tipSide(a.id)} data-menu={menu ? a.id : undefined} data-active={marked ? "true" : undefined} onClick={menu ? undefined : () => onAction?.(a.id)}>
              {a.icon ? <Icon name={a.icon} size={16} /> : null}
              {a.label}
              {marked ? (
                <>
                  <span className="td-subnav-dot" aria-hidden />
                  <span className="td-sr-only"> (active)</span>
                </>
              ) : null}
            </button>
          );
          // Folded into More (hidden at that level): a row there presses it
          if (!menu) return <span key={a.id} data-fold={UNFOLDED.has(a.id) ? undefined : fold}>{button}</span>;
          const id = a.id as SubNavbarMenu;
          return (
            <ActionPopover key={a.id} label={`${a.label} options`} trigger={button} offset={menuOffset} {...menuState(id)} keepOpenWithin={MENU_ROWS[id]}>
              {menu}
            </ActionPopover>
          );
        })}
      </>
  );
  const projectPart = (
      <>
        {membersMenu ? (
          <ActionPopover
            label="Project members and sharing"
            width={320}
            offset={menuOffset}
            {...menuState("members")}
            anchorRef={foldedRef}
            finalFocus={foldedFocus}
            keepOpenWithin={foldedKeep}
            trigger={
              <button type="button" className="td-subnav-action td-tooltip td-tooltip-labeled" data-tip="Members" data-tip-side={tipSide("members")} data-menu="members" data-fold={fold}>
                <Icon name="users" size={16} />
                Members
              </button>
            }
          >
            {membersMenu}
          </ActionPopover>
        ) : null}
        {share ? (
          <MenuPopover
            {...shareState}
            shouldClose={shareDrill.shouldClose}
            label="Share Project"
            className="td-share-menu"
            tier="toolbar"
            offset={menuOffset}
            placement="bottom-end"
            minWidth={296}
            trigger={
              // Labelled like Members: it holds Import and Export, not only links
              <button type="button" className="td-subnav-action td-tooltip td-tooltip-labeled" data-tip="Share" data-tip-side={tipSide("share")} data-menu="share" data-fold={fold}>
                <Icon name="share-2" size={16} />
                Share
              </button>
            }
            anchor={foldedRef}
            finalFocus={foldedFocus}
            keepOpenWithin={foldedKeep}
          >
            {(close) =>
              shareDrill.view === "targets" ? (
                <MenuGroup>
                  <MenuDrillHead title="Share to" onBack={shareDrill.back} />
                  {SHARE_TARGETS.map((t) => (
                    <MenuItem key={t.id} icon={t.icon} onSelect={() => window.open(t.href(shareUrl), "_blank", "noopener")}>
                      {t.label}
                    </MenuItem>
                  ))}
                </MenuGroup>
              ) : shareDrill.view === "export" && onExport ? (
                <ExportMenu
                  scope="view"
                  heading="Export this view"
                  view={views.find((v) => v.id === active)?.label}
                  count={exportCount}
                  filtered={exportFiltered}
                  onBack={shareDrill.back}
                  onExport={(format) => {
                    close();
                    onExport(format);
                  }}
                />
              ) : shareDrill.view === "export-project" && onExportProject ? (
                <ExportMenu
                  scope="project"
                  heading="Export Project"
                  count={exportProjectCount}
                  formats={EXPORT_FORMATS.filter((f) => f.id !== "pdf")}
                  onBack={shareDrill.back}
                  onExport={(format) => {
                    close();
                    onExportProject(format);
                  }}
                />
              ) : (
                <>
                  {/* The link as a field: a click copies it and selects it, a drag selects part of it,
                      and it scrolls to the end. Its copy button is the group's one row, so the keyboard copies there and
                      a screen reader hears the address as the row's description. */}
                  <MenuGroup>
                    <div className="td-share-linkhead">
                      <MenuHeading>Project link</MenuHeading>
                      <span className="td-share-visibility">
                        <Icon name={VIS_ICONS[visibility] ?? "lock"} size={12} />
                        {visibility}
                      </span>
                    </div>
                    <div className="td-share-link" data-copied={copied === "idle" ? undefined : copied}>
                      <input
                        id={shareUrlId}
                        className="td-share-url"
                        readOnly
                        tabIndex={-1}
                        aria-hidden
                        spellCheck={false}
                        value={shareUrl}
                        onClick={(e) => {
                          const el = e.currentTarget;
                          // A drag (or a double click) that picked part of the address keeps it for the person's own copy.
                          if (el.selectionStart !== el.selectionEnd && !(el.selectionStart === 0 && el.selectionEnd === el.value.length)) return;
                          el.select();
                          copyUrl();
                        }}
                      />
                      <MenuIconButton icon={copyIcon(copied, "copy")} label={copied === "copied" ? "Link copied" : "Copy link"} tooltip={copied === "copied" ? "Copied" : copied === "failed" ? COPY_FAILED : "Copy"} aria-describedby={shareUrlId} size={vp.phone ? 36 : 26} className="td-share-copy" onSelect={copyUrl} />
                    </div>
                  </MenuGroup>
                  {/* The services fold into one row, so the Import & Export rows below sit in reach. */}
                  <MenuItem icon="share-2" drill onSelect={() => shareDrill.setView("targets")}>
                    Share to…
                  </MenuItem>
                  {onInvite ? (
                    <MenuItem icon="user-plus" onSelect={onInvite}>
                      Invite members…
                    </MenuItem>
                  ) : null}
                  {onCopyInviteLink ? (
                    <>
                      <MenuItem icon="link" onSelect={onCopyInviteLink} aria-describedby={inviteLinkNoteId}>
                        Copy invite link
                      </MenuItem>
                      <div id={inviteLinkNoteId}>
                        <MenuNote>Its preview names the Project.</MenuNote>
                      </div>
                    </>
                  ) : null}
                  {onImport || onExport || onExportProject ? (
                    <>
                      <MenuDivider />
                      <MenuGroup>
                        <MenuHeading>Import &amp; Export</MenuHeading>
                        {onImport ? (
                          <MenuItem icon="file-input" onSelect={onImport}>
                            Import…
                          </MenuItem>
                        ) : null}
                        {onExport ? (
                          <MenuItem icon="file-output" drill onSelect={() => shareDrill.setView("export")}>
                            Export view…
                          </MenuItem>
                        ) : null}
                        {onExportProject ? (
                          <MenuItem icon="file-output" drill onSelect={() => shareDrill.setView("export-project")}>
                            Export Project…
                          </MenuItem>
                        ) : null}
                      </MenuGroup>
                    </>
                  ) : null}
                </>
              )
            }
          </MenuPopover>
        ) : null}
      </>
  );
  const morePart = (
      <>
        {hasMore ? (
          <MenuPopover
            {...moreState}
            label="More actions"
            tier="toolbar"
            offset={menuOffset}
            placement="bottom-end"
            finalFocus={() => (handoff.current ? false : backToMore())}
            trigger={
              // Named "More" by its hidden label (the hint says it too).
              // Pressed, and expanded, while a folded panel hangs from it (the menu's own state says nothing then).
              <button ref={moreRef} type="button" className="td-subnav-action td-tooltip td-tooltip-labeled" data-tip="More" data-tip-side={tipSide("more")} data-menu="more" data-panel-open={panelOpen ? "true" : undefined} {...(panelOpen ? { "aria-expanded": true } : null)}>
                <Icon name="ellipsis" size={16} />
                More
              </button>
            }
          >
            {/* The folded buttons, in toolbar order, with their own glyphs and words */}
            {savedViewsToggle ? (
              <MenuItem icon="bookmark" trailing={savedViewsOpen ? "Shown" : undefined} onSelect={() => onSavedViewsToggle?.(!savedViewsOpen)}>
                Saved views
              </MenuItem>
            ) : null}
            {foldedActions.map((a) => (
              <MenuItem key={a.id} icon={a.icon} onSelect={() => openFolded(a.id)}>
                {a.label}
              </MenuItem>
            ))}
            {membersMenu ? (
              <MenuItem icon="users" onSelect={() => openFolded("members")}>
                Members
              </MenuItem>
            ) : null}
            {share ? (
              <MenuItem icon="share-2" onSelect={() => openFolded("share")}>
                Share
              </MenuItem>
            ) : null}
          </MenuPopover>
        ) : null}
        {/* The Share menu's copy, said aloud: outside the menu (a menu holds only rows), and live while a phone sheet hides the rest.
            Only while the menu is open (empty until a copy), so the bar holds no status of its own otherwise. */}
        {curMenu === "share" ? (
          <span className="td-sr-only" role="status" aria-live="polite">
            {copied === "copied" ? "Link copied" : copied === "failed" ? COPY_FAILED : ""}
          </span>
        ) : null}
      </>
  );
  // The saved-views toggle leads the view tools: a disclosure, so its state is a caret. Folded, a row of ⋯ More.
  const viewsToggle = savedViewsToggle ? (
    <button type="button" className="td-subnav-action td-subnav-viewstoggle" data-fold={fold} aria-expanded={!!savedViewsOpen} aria-controls={savedViewsId} aria-label={savedViewsOpen ? "Hide saved views" : "Show saved views"} onClick={() => onSavedViewsToggle?.(!savedViewsOpen)}>
      Views
      <Icon name="chevron-down" size={14} className="td-subnav-viewscaret" />
    </button>
  ) : null;
  const actionsGroup =
    actions.length || membersMenu ? (
      <div className="td-subnav-actions">
        {viewsToggle}
        {toolsPart}
        {split ? null : projectPart}
        {morePart}
      </div>
    ) : null;
  const projectGroup = split
    ? createPortal(
        <div className="td-subnav-actions td-subnav-project" role="group" aria-label="Project" data-open-menu={curMenu ?? undefined}>
          {projectPart}
        </div>,
        projectSlot,
      )
    : null;
  // ← / → walk the row's buttons, as in any toolbar, wrapping at its ends; Home and End jump. Landing on a view
  // opens it, as tabs do. Keys from an open menu or a field in it are that menu's own.
  const onRowKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key) || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const from = e.target as HTMLElement;
    const row = e.currentTarget;
    if (from.tagName !== "BUTTON" || !row.contains(from) || from.closest('[role="dialog"], [role="menu"]')) return;
    const stops = [...row.querySelectorAll<HTMLElement>("button:not(:disabled)")].filter((b) => !b.closest('[role="dialog"], [role="menu"]') && b.getClientRects().length);
    const at = stops.indexOf(from);
    if (at < 0) return;
    const to = stops[e.key === "Home" ? 0 : e.key === "End" ? stops.length - 1 : (at + (e.key === "ArrowLeft" ? -1 : 1) + stops.length) % stops.length]!;
    e.preventDefault();
    e.stopPropagation();
    to.focus();
    const view = to.classList.contains("td-subnav-seg") ? views[[...to.parentElement!.children].indexOf(to)] : undefined;
    if (view && view.id !== active) onViewChange?.(view.id);
  };
  const viewsGroup = views.length ? (
    <div className="td-subnav-views" role="group" aria-label="View">
      {views.map((v) => (
        <button key={v.id} type="button" // In words on a phone the tab says its own name: no hint to repeat it
          className={viewWords ? "td-subnav-seg" : "td-subnav-seg td-tooltip td-tooltip-labeled"} data-tip={v.label} aria-pressed={v.id === active} onClick={() => onViewChange?.(v.id)}>
          {v.icon ? <Icon name={v.icon} size={16} /> : null}
          {v.label}
        </button>
      ))}
    </div>
  ) : null;
  return (
    <div ref={rowRef} onKeyDown={onRowKey} className={["td-subnav", className ?? ""].join(" ").trim()} style={style} role="toolbar" aria-label="Project views and actions" data-open-menu={curMenu ?? undefined} data-fit={fit} data-split={split ? "true" : undefined} data-views={viewWords ? "words" : undefined}>
      {projectGroup}
      {compact || split ? (
        // The compact row reads like tabs over the content: where you are (the views) first, the tools at the right edge.
        <>
          {viewsGroup}
          {actionsGroup}
        </>
      ) : (
        <>
          <div className="td-subnav-spacer" />
          {actionsGroup}
          {viewsGroup}
        </>
      )}
    </div>
  );
}
