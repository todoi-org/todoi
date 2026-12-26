// NavControls — the frame's controls, shared by the page header (PageHeader) and the top of the sidebar (SidebarTop):
// the page title (click to rename, or Back on pages outside a project), search with the ⌘K hint and its dropdown,
// the + create menu, the account menu and the sidebar toggle.
// Spec: DESIGN.md › Page header, Sidebar, Responsive.
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { useAppearanceStore } from "../core/appearance";
import { Avatar } from "../core/Avatar";
import { Icon, type IconName } from "../core/Icon";
import { IconButton } from "../core/IconButton";
import { MenuDivider, MenuItem, MenuPopover } from "../core/Menu";
import { useReturnFocus } from "../core/returnFocus";
import { isComposing, IS_MAC } from "../core/shortcuts";
import { TextField } from "../core/TextField";
import { tipProps } from "../core/Tooltip";
import { SearchDropdown, type SearchDropdownProps, type SearchEntity, type SearchRecent, type SearchResultType, type SearchSources } from "./SearchDropdown";
import "./NavControls.css";

export type CreateKind = "group" | "project" | "list" | "item";
const CREATE_ITEMS: ReadonlyArray<[CreateKind, IconName, string]> = [
  ["item", "square-check-big", "New Item"],
  ["list", "list", "New List"],
  ["project", "folder", "New Project"],
  ["group", "folders", "New Project group"],
];

export interface NavUser {
  name: string;
  /** Under the name on the account row, so someone with several accounts sees which one this is */
  email?: string;
  src?: string;
  /** "var(--label-teal)" */
  avatarColor?: string;
}

const useMinimal = () => useAppearanceStore((s) => s.theme) === "minimal";

// The rename field is as wide as the typed text: --td-title-field = the text and 2px for the caret. Minimal underlines
// that text: --td-title-line = its width, floored so an empty field still reads as a field, capped at the field.
let titleMeasure: CanvasRenderingContext2D | null = null;
function sizeTitleLine(input: HTMLInputElement) {
  titleMeasure ??= document.createElement("canvas").getContext("2d");
  if (!titleMeasure) return;
  const cs = getComputedStyle(input);
  titleMeasure.font = cs.font;
  if ("letterSpacing" in titleMeasure) titleMeasure.letterSpacing = cs.letterSpacing;
  const text = Math.ceil(titleMeasure.measureText(input.value).width);
  const w = text + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
  input.style.setProperty("--td-title-field", `${text + 2}px`);
  input.style.setProperty("--td-title-line", `${Math.min(Math.max(w, 24), input.clientWidth)}px`);
}

function GuestAvatar({ size, tone }: { size: number; tone: "chrome" | "card" }) {
  return (
    <span aria-hidden className="td-nav-guest" data-tone={tone} style={{ width: size, height: size }}>
      <Icon name="user" size={Math.round(size * 0.6)} />
    </span>
  );
}

export interface PageTitleProps {
  title: string;
  /** When set, the title is click-to-rename */
  onTitleChange?: (title: string) => void;
  /**
   * Back, for the pages outside a project (Inbox, Projects, Project groups, Settings, Account): the whole title, a
   * chevron-left and the text, renders as one button (`button.td-nav-title.td-nav-back[data-back="true"]`). The host
   * returns to the last used project in its last used view. Ignored when onTitleChange is set (a project title has no Back).
   */
  onBack?: () => void;
  /** Tooltip of the Back button, e.g. "Back to Mars programme"; its accessible name leads with the title it shows
   * ("Settings: Back to Mars programme", WCAG 2.5.3) @default "Back" */
  backLabel?: string;
}

/** The page's title. Key it by the screen or project, so a rename draft never crosses to another one. */
export function PageTitle({ title, onTitleChange, onBack, backLabel = "Back" }: PageTitleProps) {
  const [editing, setEditing] = useState(false);
  // Minimal draws the chevron at its 16px size, so the pixel fit (core/iconHint) is made for the size shown
  const minimal = useMinimal();
  const backTip = tipProps(backLabel, "bottom-start");
  const triggerRef = useRef<HTMLSpanElement>(null);
  const leaving = useReturnFocus(editing, triggerRef);
  const commitTitle = (value: string) => {
    setEditing(false);
    const v = value.trim();
    if (v && v !== title) onTitleChange?.(v);
  };
  return editing ? (
    <input
      className="td-nav-title"
      defaultValue={title}
      autoFocus
      maxLength={120}
      aria-label="Project name"
      onFocus={(e) => {
        e.target.setSelectionRange(0, e.target.value.length, "backward");
        e.target.scrollLeft = 0;
        sizeTitleLine(e.target);
      }}
      onChange={(e) => sizeTitleLine(e.target)}
      onBlur={(e) => commitTitle(e.target.value)}
      onKeyDown={(e) => {
        if (isComposing(e)) return;
        if (e.key === "Enter" || e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          if (e.key === "Escape") e.currentTarget.value = title;
          leaving();
          e.currentTarget.blur();
        }
      }}
    />
  ) : onTitleChange ? (
    <span
      ref={triggerRef}
      className="td-nav-title"
      data-editable="true"
      title="Click to rename"
      role="button"
      tabIndex={0}
      aria-label={`Rename Project: ${title}`}
      onClick={() => setEditing(true)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          setEditing(true);
        }
      }}
    >
      <span className="td-nav-title-text">{title}</span>
      <span className="td-nav-title-pen" aria-hidden>
        <Icon name="pencil" size={14} />
      </span>
    </span>
  ) : onBack ? (
    // The whole title is the button, chevron and text
    <button type="button" {...backTip} className={`td-nav-title td-nav-back ${backTip.className}`} data-back="true" aria-label={`${title}: ${backLabel}`} onClick={onBack}>
      <span className="td-nav-backicon">
        <Icon name="chevron-left" size={minimal ? 16 : 20} />
      </span>
      <span className="td-nav-title-text">{title}</span>
    </button>
  ) : (
    <span className="td-nav-title">{title}</span>
  );
}

export interface NavSearchProps {
  /** Empty by default, as in Design (the ⌘K chip and the glyph say what it is; the field is named "Search") */
  placeholder?: string;
  sources?: SearchSources;
  onSelect?: (type: SearchResultType, id: string, entity: SearchEntity) => void;
  /** Adds "See all results" to the dropdown (and shift+↵): open the Search page with this query. The dropdown closes first. */
  onSeeAll?: (query: string) => void;
  /** The query as typed and whether the dropdown is open — for sources fetched per query */
  onChange?: (query: string, open: boolean) => void;
  /** State of the per-query sources (items), shown in the dropdown */
  status?: SearchDropdownProps["status"];
  /** The side of the window the field sits on: its suggestions open towards the other side, over the page @default "right" */
  side?: "left" | "right";
}

/** The search field with its suggestions. In the sidebar the suggestions are wider than the field and open over the page. */
export function NavSearch({ placeholder = "", sources, onSelect, onSeeAll, onChange, status, side = "right" }: NavSearchProps) {
  const minimal = useMinimal();
  const kbdHint = IS_MAC ? "⌘K" : "Ctrl+K";
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [focus, setFocus] = useState(false);
  const [recent, setRecent] = useState<SearchRecent[]>([]);
  const wrapRef = useRef<HTMLDivElement>(null);
  // The field is the dropdown's combobox: it controls the results listbox and points at its highlighted option.
  const listId = useId();
  const [active, setActive] = useState<string>();
  useEffect(() => onChange?.(q, open), [q, open, onChange]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);
  // The sidebar clips what it holds, so the suggestions are placed on the window (position: fixed) from the field's
  // own box: 6px under it, their outer edge on the field's.
  const shown = !!sources && open;
  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    if (!shown || !wrap) return;
    const place = () => {
      const r = wrap.getBoundingClientRect();
      wrap.style.setProperty("--td-search-top", `${Math.round(r.bottom) + 6}px`);
      wrap.style.setProperty("--td-search-left", `${Math.round(r.left)}px`);
      wrap.style.setProperty("--td-search-right", `${Math.round(document.documentElement.clientWidth - r.right)}px`);
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [shown]);
  const closeSearch = () => {
    setOpen(false);
    setQ("");
  };
  const pickResult = (type: SearchResultType, id: string, entity: SearchEntity) => {
    setRecent((r) => [{ type, entity }, ...r.filter((x) => !(x.type === type && x.entity.id === entity.id))].slice(0, 5));
    closeSearch();
    onSelect?.(type, id, entity);
  };
  const seeAll = onSeeAll
    ? (query: string) => {
        closeSearch();
        onSeeAll(query);
      }
    : undefined;
  const showKbd = !focus && !open && !q;
  return (
    <div
      ref={wrapRef}
      className="td-nav-search"
      data-side={side}
      data-open={shown ? "true" : undefined}
      data-filled={q ? "true" : undefined}
      onFocus={() => {
        setFocus(true);
        if (sources) setOpen(true);
      }}
      onBlur={(e) => {
        setFocus(false);
        // Tab out of the search closes its suggestions, so they never cover the control focus moved to.
        // A pointer press outside is the mousedown above; no related target (another window) leaves it as it was.
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false);
      }}
      onClick={sources ? (e) => (e.target as HTMLElement).tagName === "INPUT" && setOpen(true) : undefined}
    >
      <TextField
        dark
        icon="search"
        // Minimal shows the search glyph at 14px (CSS); its pixel-snapped ring is drawn at that size
        iconSize={minimal ? 14 : 16}
        placeholder={placeholder}
        value={sources ? q : undefined}
        onChange={(e) => {
          if (sources) {
            setQ(e.target.value);
            setOpen(true);
          }
        }}
        aria-label="Search"
        {...(sources ? ({ role: "combobox", "aria-autocomplete": "list", "aria-expanded": !!active, "aria-controls": active ? listId : undefined, "aria-activedescendant": active } as const) : null)}
        className="td-nav-field"
        data-kbd={showKbd ? (IS_MAC ? "short" : "long") : undefined}
        // Suggest shortcuts: the suggestions' keys while the field has focus (ShortcutHint › search-field)
        data-td-hint={sources ? "search-field" : undefined}
      />
      {showKbd ? (
        <span className="td-nav-kbd" aria-hidden>
          {kbdHint}
        </span>
      ) : null}
      {shown ? <SearchDropdown id={listId} onActiveChange={setActive} query={q} sources={sources} status={status} recent={recent} onSelect={pickResult} onClose={closeSearch} onSeeAll={seeAll} /> : null}
    </div>
  );
}

export interface CreateMenuProps {
  /** The host decides where the kind lands */
  onCreate: (kind: CreateKind) => void;
  /** The kinds the menu offers here (default all): New List only where there is a Project to add it to */
  kinds?: ReadonlyArray<CreateKind>;
  /** The side of the window the button sits on: the menu's outer edge meets the button's @default "right" */
  side?: "left" | "right";
}

export function CreateMenu({ onCreate, kinds, side = "right" }: CreateMenuProps) {
  return (
    <div className="td-nav-create">
      <MenuPopover
        label="Create"
        tier="nav"
        placement={side === "left" ? "bottom-start" : "bottom-end"}
        offset={10}
        minWidth={null}
        className="td-create-menu"
        // A pick that already moved focus into the page (New Item opens quick-add) keeps it there
        finalFocus={() => !document.activeElement?.closest(".td-app-content, [role=dialog]")}
        trigger={
          <button type="button" className="td-nav-plus td-tooltip" aria-label="Create" data-tip="Create">
            <Icon name="plus" size={20} />
          </button>
        }
      >
        {CREATE_ITEMS.filter(([kind]) => !kinds || kinds.includes(kind)).map(([kind, icon, label]) => (
          <MenuItem key={kind} icon={icon} onSelect={() => onCreate(kind)}>
            {label}
          </MenuItem>
        ))}
      </MenuPopover>
    </div>
  );
}

export interface AccountMenuProps {
  user: NavUser;
  /** @default true */
  signedIn?: boolean;
  onOpenSettings?: () => void;
  /** Open the account page (/account) */
  onOpenAccount?: () => void;
  /** Label of the account row, e.g. the account owner's name @default "Account" */
  accountLabel?: string;
  onLogout?: () => void;
  onLogin?: () => void;
  onCreateAccount?: () => void;
  /** The side of the window the button sits on @default "right" */
  side?: "left" | "right";
  /** The control that shares the account button's group, on its outer side: the sidebar toggle (or a sheet's ×). Design
   * hangs the menu from the whole group, its outer edge on that control's */
  children?: ReactNode;
}

export function AccountMenu({ user, signedIn = true, onOpenSettings, onOpenAccount, accountLabel, onLogout, onLogin, onCreateAccount, side = "right", children }: AccountMenuProps) {
  const groupRef = useRef<HTMLDivElement>(null);
  const hasMenu = !!(onOpenSettings || onOpenAccount || onLogout || onLogin || onCreateAccount);
  const avatarEl = signedIn ? <Avatar name={user.name} src={user.src} color={user.avatarColor} size={28} /> : <GuestAvatar size={28} tone="chrome" />;
  return (
    <div className="td-nav-user" data-side={side} ref={groupRef}>
      {/* In the document in the order they are seen, so Tab and the arrow keys follow it on either side */}
      {side === "left" ? children : null}
      {hasMenu ? (
    <MenuPopover
      label="Account"
      tier="nav"
      placement={side === "left" ? "bottom-start" : "bottom-end"}
      offset={10}
      minWidth={null}
      anchor={groupRef}
      className="td-user-menu"
      trigger={
        <button type="button" className="td-nav-avatarbtn td-tooltip" data-tip="Account" data-tip-side={side === "left" ? "bottom-start" : "bottom-end"} aria-label={signedIn ? `Account: ${user.name}` : "Account (not logged in)"}>
          {avatarEl}
        </button>
      }
    >
      {/* Signed in, the rows start at once: the account row carries the owner's name. Signed out, a header
          says so above the rows. */}
      {signedIn ? null : (
        <>
          <div className="td-user-menu-id td-user-menu-idrow">
            <GuestAvatar size={36} tone="card" />
            <span className="td-user-menu-idtext">
              <span className="td-user-menu-name">Not logged in</span>
              <span className="td-user-menu-email">Log in to send your work</span>
            </span>
          </div>
          <MenuDivider />
        </>
      )}
      {onOpenAccount ? (
        <MenuItem icon="user" onSelect={onOpenAccount} className={signedIn && user.email ? "td-user-menu-account" : undefined}>
          {signedIn && user.email ? (
            <span className="td-user-menu-idtext">
              <span>{accountLabel ?? "Account"}</span>
              <span className="td-user-menu-address" title={user.email}>
                {user.email}
              </span>
            </span>
          ) : (
            (accountLabel ?? "Account")
          )}
        </MenuItem>
      ) : null}
      {onOpenSettings ? (
        <MenuItem icon="settings" onSelect={onOpenSettings}>
          Settings
        </MenuItem>
      ) : null}
      {signedIn ? (
        onLogout ? (
          <MenuItem icon="log-out" onSelect={onLogout}>
            Log out
          </MenuItem>
        ) : null
      ) : onLogin ? (
        <MenuItem icon="log-in" onSelect={onLogin}>
          Log in
        </MenuItem>
      ) : null}
      {!signedIn && onCreateAccount ? (
        <MenuItem icon="user" onSelect={onCreateAccount}>
          Create account
        </MenuItem>
      ) : null}
    </MenuPopover>
      ) : (
        avatarEl
      )}
      {side === "left" ? null : children}
    </div>
  );
}

/** × in the sidebar toggle's place, on a sheet (phone, tablet) */
export function SidebarClose({ onClose }: { onClose: () => void }) {
  return <IconButton name="x" label="Hide sidebar" size={32} iconSize={18} variant="chrome" className="td-sidebar-close" onClick={onClose} />;
}

export interface SidebarToggleProps {
  /** Whether the sidebar shows; while it is hidden, the toggle's glyph is mirrored */
  open: boolean;
  onToggle: (open: boolean) => void;
  /** The side the sidebar docks on @default "right" */
  side?: "left" | "right";
}

// Each press flips the glyph: drawn as is while the sidebar shows, mirrored while it is hidden (CSS on aria-expanded,
// the same box and size).
export function SidebarToggle({ open, onToggle, side = "right" }: SidebarToggleProps) {
  // Minimal shows the toggle at 16px (CSS), like every other glyph of the frame. The pixel-snapped glyph must be drawn
  // at that size: drawn for 20px its 1.46px rules spread over two pixels and its corners round by 2px.
  const minimal = useMinimal();
  const left = side === "left";
  return (
    <IconButton
      name={left ? "panel-left" : "panel-right"}
      label={open ? "Hide sidebar" : "Show sidebar"}
      tooltip={open ? "Hide sidebar" : "Show sidebar"}
      tooltipSide={left ? "bottom-start" : "bottom-end"}
      variant="chrome"
      className="td-nav-sbtoggle"
      iconSize={minimal ? 16 : undefined}
      aria-expanded={open}
      onClick={() => onToggle(!open)}
    />
  );
}
