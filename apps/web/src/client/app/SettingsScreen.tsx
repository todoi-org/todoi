// Settings and Account on the SettingsShell: every row is declared in the registries below, so the
// nav, search and layout follow. Rows that need a backend not built yet say so in their hint.
// Spec: DESIGN.md › Settings, Account.
import { getRouteApi, useNavigate, useRouterState } from "@tanstack/react-router";
import { useId, useMemo, useRef, useState, type ReactNode } from "react";

import { atBase } from "../basePath";
import { BRIGHT_COLORS, LABEL_COLORS, MY_ACTIVITY_LIMIT, type BrightColor, type LabelColor, type MemberRole } from "../../shared/enums";
import { AVATAR_HINT } from "../../shared/avatars";
import { CODECS } from "../../shared/projectDoc/codecs";
import { orList, TODOI_FILE_FORMATS } from "../../shared/projectDoc/comingSoon";
import { BUILD, buildLine } from "../../shared/build";
import { DOCS_URL, docsUrl, REPO_URL } from "../../shared/docs";
import { formatCount } from "../../shared/accountLimits";
import { formatLimit } from "../../shared/uploads";
import { INSTALL_HINT, useInstallState } from "../install";
import { useApiTokensSection } from "./ApiTokens";
import { MyActivityLog } from "./MyActivity";
import { AvatarUpload } from "./AvatarUpload";
import { authClient } from "../auth";
import { formatBytes } from "../design/overlay/Attachments";
import { activeTokenCount, useAccountMutations, useMe, useSessions, useTokens, type Me } from "../data/account";
import { errorMessage, type GroupWithProjects } from "../data/api";
import { useLabelMutations } from "../data/itemContent";
import { useArchive } from "../data/projects";
import { projectsOf, useGroups, useLabels, useProjectItems, useWorkspaceDownload } from "../data/queries";
import { heldVisibility } from "../data/syncModel";
import { Avatar } from "../design/core/Avatar";
import { useAppearance, STATUS_DISPLAY_OPTIONS } from "../design/core/appearance";
import { Button } from "../design/core/Button";
import { Checkbox } from "../design/core/Checkbox";
import { formatDate, formatRelative } from "../design/core/dates";
import { ConfirmDialog, Dialog } from "../design/core/Dialog";
import type { IconName } from "../design/core/Icon";
import { InlineError } from "../design/core/InlineError";
import { IconButton } from "../design/core/IconButton";
import { nextLabelColor } from "../design/core/LabelPicker";
import { labelInkVar } from "../design/core/labelInk";
import { MenuButton, MenuDivider, MenuItem } from "../design/core/Menu";
import { Segmented } from "../design/core/Segmented";
import { Select } from "../design/core/Select";
import { Keys } from "../design/core/ShortcutHint";
import { isComposing, SHORTCUTS } from "../design/core/shortcuts";
import { SwatchGroup } from "../design/core/SwatchGroup";
import { Switch } from "../design/core/Switch";
import { count } from "../design/core/text";
import { TextField } from "../design/core/TextField";
import { DEFAULT_MODE, DEFAULT_THEME, MODES, THEMES, backgroundsOf, getTheme } from "../design/core/themes";
import { relativeSent } from "../design/core/ConnectionStatus";
import { useSaveState } from "./saveState";
import { heldVisibilityHint, SyncRecovery, syncOperationLabel } from "./SyncRecovery";
import { useRestoreArchive } from "./RestoreArchive";
import { PasswordField } from "../design/auth/PasswordField";
import { MonoValue, SettingsLink, SettingsShell, StatusDot, type SettingsGroup, type SettingsPage, type SettingsRow } from "../design/settings/SettingsShell";
import { downloadAccountExport } from "./exportData";
import { copyAndNotify, notifyFailure, quote, useFeedback } from "./feedback";
import { useCookiePrefs } from "./cookiePrefs";
import { useLifecycle, useRemoveProject } from "./lifecycle";
import { useTour } from "./tour/store";
import { projectUrl } from "./links";
import { usePrefs, type Prefs } from "./prefs";
import { avatarColorVar } from "./items";
import { useCurrentUser } from "./session";
import { API_V1_PATH } from "../../shared/apiTokens";
import { useSidebarOrder } from "./useSidebarOrder";
import { useLastProject } from "./lastProject";
import { SidebarOrder } from "../design/navigation/SidebarOrder";
import { PROJECT_VISIBILITY } from "../design/project/ProjectDialog";
import { roleName } from "../design/project/ProjectPanel";
import { useOpenProject } from "./projectNav";
import { useChangeEmailFlow, useDeleteAccountFlow, usePasskeysFlow } from "./AccountFlows";
import { useEmailConfirmation } from "./emailConfirmation";
import { describeAgent } from "./deviceName";
import { emailNotificationsGroup, type EmailKind } from "../design/settings/EmailNotifications";
import { projectIconColorVar } from "../design/board/listIcons";

const settingsRoute = getRouteApi("/app/settings");
const accountRoute = getRouteApi("/app/account");

type Page = "settings" | "account";
type Notify = ReturnType<typeof useFeedback.getState>["notify"];
type Opt<V extends string = string> = { value: V; label: string };
const opts = <V extends string>(pairs: ReadonlyArray<readonly [V, string]>): Opt<V>[] => pairs.map(([value, label]) => ({ value, label }));

const DATE_FORMATS = opts([["mdy-text", "Jan 10, 2020"], ["dmy-text", "10 Jan 2020"], ["iso", "2020-01-10"], ["mdy", "01/10/2020"], ["dmy", "10/01/2020"]] as const);
const WEEK_STARTS = opts([["mon", "Monday"], ["sun", "Sunday"], ["sat", "Saturday"]] as const);
const PRIORITIES = opts([["none", "None"], ["URGENT", "Urgent"], ["HIGH", "High"], ["MEDIUM", "Medium"], ["LOW", "Low"]] as const);
const STATUS_DISPLAYS = STATUS_DISPLAY_OPTIONS.map((o) => ({ value: o.id, label: o.label }));
const swatchOf = (c: LabelColor) => ({ value: c, label: c, swatch: `var(--label-${c})` });
const LABEL_SWATCHES = LABEL_COLORS.map((c) => ({ ...swatchOf(c), ink: labelInkVar(c) }));
const AVATAR_SWATCHES = BRIGHT_COLORS.map(swatchOf);
const BROWSER_TZ = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
})();
/** English ships; the others are listed so the choice is visible, and stay unavailable until their translations exist */
const LANGUAGES = [{ value: "en", label: "English" }, ...[["nl", "Nederlands"], ["fr", "Français"], ["de", "Deutsch"], ["es", "Español"]].map(([value, label]) => ({ value: value!, label: label!, disabled: true, hint: "Later" }))];
/** "auto" is the device's zone (stored as null); a picked zone is its IANA name, with today's offset as a trail */
const tzOffset = (zone: string) => {
  try {
    return new Intl.DateTimeFormat("en", { timeZone: zone, timeZoneName: "shortOffset" }).formatToParts(new Date()).find((x) => x.type === "timeZoneName")?.value.replace("GMT", "UTC") ?? "";
  } catch {
    return "";
  }
};
const TIME_ZONES = (() => {
  let zones: string[];
  try {
    zones = Intl.supportedValuesOf("timeZone");
  } catch {
    zones = [BROWSER_TZ, "UTC", "Europe/Brussels", "Europe/London", "America/New_York", "America/Los_Angeles", "Asia/Tokyo", "Australia/Sydney"];
  }
  return [{ value: "auto", label: `Automatic (${BROWSER_TZ.replace(/_/g, " ")})` }, ...zones.map((z) => ({ value: z, label: z.replace(/_/g, " "), hint: tzOffset(z) }))];
})();
/** The todoi file's formats that are switched on, as Settings names them ("JSON"). */
const FILE_LABELS = TODOI_FILE_FORMATS.map((f) => CODECS[f].label);
const EXPORTS = orList(["PDF", "Markdown", ...FILE_LABELS, "CSV"]);
const READ_BACK = FILE_LABELS.length ? `${orList(["Markdown", ...FILE_LABELS], "and")} files import back into Todoi.` : "Markdown is the same format Import reads.";
const HELP_TOPICS = [
  { id: "h-add", label: "Add Items fast", hint: "Quick-add and its inline syntax", body: "Press N to open quick-add in the List you're in. Type #label @name !high due fri >List and the properties land on the new Item; the row under the field previews them. Enter adds the Item and keeps the field open for the next one." },
  { id: "h-move", label: "Move Items", hint: "Drag, or move with the keyboard", body: "Drag an Item within or across Lists in Board and List view, or press Ctrl + arrows to move the focused Item. Cross-list moves show a toast with Undo." },
  { id: "h-status", label: "Lists and statuses", hint: "How a List can set an Item's Status", body: "A List can carry a Status role. A List named like a stage (To-do, In progress, Done) takes that Status as its role, when it is created and when it is renamed; pick another role, or None, in the List's ⋯ menu and it stays as you set it. With Status follows List on for the Project, Items created in or moved into that List take its Status, and moving the Item is how you change it. Changing a role never rewrites Items silently — you're asked whether to apply it to existing Items." },
  { id: "h-views", label: "Saved views", hint: "Keep a filter and sort as a tab", body: "When a filter or sort is active, Save view keeps it as a tab under the toolbar. Shared views show a users glyph; personal ones don't. The URL mirrors the view, so a copied link reproduces it." },
  { id: "h-select", label: "Select several Items", hint: "Bulk actions with one undo", body: "Press S to select the focused Item, shift + arrows to extend, Ctrl + A for the whole List. The bar at the bottom applies Move, Priority, Label, Assign, Done or Delete to the selection with one undo." },
  { id: "h-keys", label: "Item keys", hint: "Short references like MP-102", body: "Every Item has a short key. Hover a key on a card to copy it and paste it into commits or chat. Search and the command palette (Ctrl + K) find Items by key." },
  { id: "h-undo", label: "Undo", hint: "Deletions, moves and bulk actions", body: "Anything undoable shows a toast at the bottom. Press Z or Ctrl + Z to undo it — also after the toast is gone, up to 10 steps back until you open another Project or page. Each undo confirms with its own toast; there is no redo." },
  { id: "h-export", label: "Export and print", hint: EXPORTS, body: `Share › Export view… writes what you see — filters and sort applied, with Comments — as ${EXPORTS}. Export Project… writes the whole Project, hidden Lists and done Items included. An Item's ⋯ menu has Export… for that Item with its Subitems and Comments, and Print. ${READ_BACK}` },
];
const ABOUT_LINKS = [["source", "Source code", REPO_URL], ["licences", "Licenses", `${REPO_URL}/blob/main/NOTICE`]] as const;
const SUPPORT_LINKS = [["issues", "Report an issue", "Bugs and ideas, on GitHub", `${REPO_URL}/issues`]] as const;

export function SettingsScreen({ page }: { page: Page }) {
  const search = (page === "settings" ? settingsRoute : accountRoute).useSearch();
  const navigate = useNavigate();
  // The page this visit started on stays first in the nav: it travels in the history entry, so Back, Forward and a reload keep it.
  const lead = useRouterState({ select: (s) => s.location.state.settingsLead }) ?? page;
  const { pages, dialogs } = useSettingsPages(page, search.s);
  return (
    <>
      <SettingsShell pages={pages} page={page} section={search.s} landOn={search.row} lead={lead} onNavigate={(p, s, row) => void navigate({ to: p === "settings" ? "/settings" : "/account", search: { s, row }, state: (prev) => ({ ...prev, settingsLead: lead }) })} />
      {dialogs}
    </>
  );
}

/** Fetches the export first, so "Exported" means the file was handed to the browser; a failure says why. */
function ExportAllButton({ notify, format = "archive" }: { notify: Notify; format?: "archive" | "ics" }) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await downloadAccountExport(format);
      notify({ message: format === "ics" ? "Exported dated Items as a calendar" : "Exported everything as a .zip", icon: "check" });
    } catch (err) {
      notifyFailure(err, "Couldn't export: ");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button icon="download" disabled={busy} onClick={() => void run()}>
      {busy ? "Exporting…" : `Export .${format === "archive" ? "zip" : format}`}
    </Button>
  );
}

/** The look Reset appearance gives, named from the defaults themselves: typed out, it went stale when they changed */
const RESET_LOOK = `${getTheme(DEFAULT_THEME).label} theme, ${DEFAULT_MODE} mode, ${backgroundsOf(DEFAULT_THEME, DEFAULT_MODE)[0]?.label} background`;

/** The export rows appear under Settings › Storage and Account › Data alike. */
const exportRows = (notify: Notify, onRestore?: () => void): SettingsRow[] => [
  { id: "exportJson", label: "Export everything", hint: "A .zip of every Project, your Inbox, Comments and files. Keep it to restore later", keywords: ["backup", "archive", "download"], control: <ExportAllButton notify={notify} /> },
  ...(onRestore ? [{ id: "restoreArchive", label: "Restore from an export", hint: "Add the Projects from an Export everything .zip, as new copies", keywords: ["backup", "archive", "import"], control: <Button icon="archive-restore" onClick={onRestore}>Restore…</Button> }] : []),
  { id: "exportCalendar", label: "Export calendar", hint: "Dated Items from your Projects and Inbox · archived and deleted Items stay out", control: <ExportAllButton notify={notify} format="ics" /> },
];

/** Both registries: the other page's rows stay searchable, but its data loads only when it is open. */
function useSettingsPages(page: Page, section: string | undefined): { pages: SettingsPage[]; dialogs: ReactNode } {
  const prefs = usePrefs();
  const ap = useAppearance();
  const notify = useFeedback((s) => s.notify);
  const navigate = useNavigate();
  const save = useSaveState();
  const install = useInstallState();
  const download = useWorkspaceDownload();
  const online = save.online;
  const groups = useGroups();
  const projects = useMemo(() => projectsOf(groups.data), [groups.data]);
  const { user } = useCurrentUser();
  const sidebar = useSidebarOrder(groups.data, user?.id);
  const lastProjectId = useLastProject();
  const lastProject = projects.find((p) => p.id === lastProjectId);
  const lifecycle = useLifecycle();
  const startTour = useTour((t) => t.start);
  const [helpQ, setHelpQ] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [labelProject, setLabelProject] = useState<string | null>(null);
  // Labels open on the Project last open in this tab (as Back does), and the picker follows the sidebar's order, each
  // Project with its group
  const labelProjects = useMemo(() => {
    const byId = new Map(projects.map((p) => [p.id, p]));
    const groupOf = new Map((groups.data ?? []).map((g) => [g.id, g.name]));
    return sidebar.projects.flatMap((s) => {
      const p = byId.get(s.id);
      return p ? [{ ...p, groupName: groupOf.get(p.groupId) }] : [];
    });
  }, [projects, groups.data, sidebar.projects]);
  const labelsSection = useLabelsSection(page === "settings" ? (labelProject ?? lastProjectId ?? null) : null, setLabelProject, page === "settings" ? labelProjects : []);
  const registered = !!user && !user.isAnonymous;
  // API: where a script connects, and how many tokens work now.
  const tokens = useTokens(registered && page === "settings" && section === "api");
  const [tokensAt] = useState(() => Date.now());
  const activeTokens = activeTokenCount(tokens.data, tokensAt);
  const apiKeywords = ["REST", "HTTP", "OpenAPI", "script", "curl", "agent"];
  const apiGroup: SettingsGroup = {
    id: "api",
    title: "API",
    rows: [
      { id: "apiBase", icon: "code", label: "Address", hint: `${window.location.origin}${atBase(API_V1_PATH)}`, keywords: apiKeywords, control: <Button icon="copy" onClick={() => void copyAndNotify(`${window.location.origin}${atBase(API_V1_PATH)}`, "Copied the API address")}>Copy</Button> },
      registered
        ? { id: "apiTokens", icon: "key-round", label: "API tokens", hint: "A script logs in with one", keywords: ["token", "key", "revoke"], control: (
            <>
              {tokens.data ? <StatusDot on={activeTokens > 0} label={activeTokens ? count(activeTokens, "active token") : "No active tokens"} /> : null}
              <Button icon="arrow-right" onClick={() => navigate({ to: "/account", search: { s: "tokens" } })}>Manage tokens</Button>
            </>
          ) }
        : { id: "apiGuest", icon: "key-round", label: "API tokens", hint: "Log in to make a token for a script", keywords: ["token", "key"], control: <Button icon="log-in" onClick={() => void navigate({ to: "/login", search: { next: "/account?s=tokens" } })}>Log in</Button> },
      { id: "apiDocs", icon: "book-open", label: "API guide", hint: "Every operation, with examples", keywords: apiKeywords, control: <SettingsLink href={docsUrl("api")} /> },
    ],
  };
  const restore = useRestoreArchive({ email: user?.email ?? "", online });
  const account = useAccountPages(page === "account", groups.data, projects, online, registered ? restore.start : undefined);
  const me = useMe(page === "settings");
  const confirmation = useEmailConfirmation(me.data?.email ?? user?.email ?? "");
  const [emailFailed, setEmailFailed] = useState<{ key: EmailKind; message: string } | null>(null);
  const emailGroup = registered
    ? [
        emailNotificationsGroup({
          values: { emailMentions: prefs.emailMentions, emailAssignments: prefs.emailAssignments, emailComments: prefs.emailComments, emailInvites: prefs.emailInvites },
          onChange: (key, on) => {
            setEmailFailed(null);
            prefs.save({ [key]: on }).catch((err: unknown) => setEmailFailed({ key, message: errorMessage(err).replace(/\.$/, "") }));
          },
          email: me.data?.email ?? user.email,
          pendingEmail: me.data?.pendingEmail,
          // Until the account loads, don't flash the "not confirmed" state.
          confirmed: me.data ? me.data.emailVerified : true,
          failed: emailFailed,
          onOpenAccount: () => navigate({ to: "/account", search: { s: "signin" } }),
          onSendConfirmation: confirmation.send,
          confirmation: confirmation.state,
        }),
      ]
    : [];
  const [cookies, setCookie] = useCookiePrefs();
  const prefSwitch = (k: keyof Prefs, label: string) => <Switch aria-label={label} checked={!!prefs[k]} onChange={(v) => prefs.set({ [k]: v })} />;
  const sel = <V extends string>(label: string, value: V, options: ReadonlyArray<Opt<V>>, onChange: (v: V) => void, width = 220) => (
    <Select aria-label={label} value={value} options={options} onChange={(v) => v && onChange(v)} placement="bottom-end" tier="detached" width={width} />
  );
  const topics = helpQ.trim() ? HELP_TOPICS.filter((t) => `${t.label} ${t.hint} ${t.body}`.toLowerCase().includes(helpQ.trim().toLowerCase())) : HELP_TOPICS;
  const settings: SettingsPage = {
    id: "settings",
    title: "Settings",
    sections: [
      {
        id: "general",
        label: "General",
        icon: "settings-2",
        groups: [
          {
            id: "date",
            title: "Language and time",
            rows: [
              { id: "language", label: "Language", hint: "Menus, buttons and dates. Smart date recognition reads this language", control: <Select aria-label="Language" value={prefs.language} options={LANGUAGES} onChange={(v) => v === "en" && prefs.set({ language: v })} placement="bottom-end" tier="detached" width={220} /> },
              { id: "timeZone", label: "Time zone", hint: "Due times and “today” follow this zone on every device", control: <Select aria-label="Time zone" value={prefs.timeZone ?? "auto"} options={TIME_ZONES} onChange={(v) => prefs.set({ timeZone: v === "auto" ? null : v })} placement="bottom-end" tier="detached" width={300} searchPlaceholder="Search time zones…" /> },
              { id: "timeFormat", label: "Time format", hint: "14:00 or 2:00 pm on Items and in the calendar", control: <Segmented aria-label="Time format" value={prefs.timeFormat} options={[{ id: "24h", label: "24-hour" }, { id: "12h", label: "12-hour" }]} onChange={(v) => prefs.set({ timeFormat: v })} /> },
              { id: "weekStart", label: "Week starts on", hint: "First column in Week and Month views", control: sel("Week starts on", prefs.weekStart, WEEK_STARTS, (v) => prefs.set({ weekStart: v })) },
              { id: "dateFormat", label: "Date format", hint: "How dates appear on Items and in the calendar", control: sel("Date format", prefs.dateFormat, DATE_FORMATS, (v) => prefs.set({ dateFormat: v })) },
              { id: "showCompleted", label: "Show closed Items", hint: "Keep done and canceled Items visible instead of hiding them", control: prefSwitch("showCompleted", "Show closed Items") },
              { id: "smartDates", label: "Smart date recognition", hint: "Read “due fri” or “tomorrow” as a date while you type", control: prefSwitch("smartDates", "Smart date recognition") },
            ],
          },
          {
            id: "capture",
            title: "Capture defaults",
            rows: [
              { id: "defaultPriority", label: "Default priority", hint: "New Items start with this unless quick-add sets one", control: sel("Default priority", prefs.defaultPriority, PRIORITIES, (v) => prefs.set({ defaultPriority: v })) },
              { id: "defaultDestination", label: "Default destination", hint: "Where an Item lands when you don't pick a List", control: <Select aria-label="Default destination" value={projects.some((p) => p.id === prefs.defaultDestination) || prefs.defaultDestination === "inbox" ? prefs.defaultDestination : "current"} options={[{ value: "current", label: lastProject ? `Current Project — ${lastProject.name}` : "Current Project" }, { value: "inbox", label: "Inbox" }, ...projects.map((p) => ({ value: p.id, label: p.name, hint: p.groupName }))]} onChange={(v) => prefs.set({ defaultDestination: v })} placement="bottom-end" tier="detached" width={260} /> },
            ],
          },
        ],
      },
      {
        id: "storage",
        label: "Storage & sync",
        title: "Storage & sync",
        icon: "refresh-cw",
        groups: [
          // Two subsections, each opened by a heading on its first card: Import & export (the files you move by hand), This device.
          {
            id: "impexp",
            title: "Your data",
            heading: "Import & export",
            rows: [
              ...(me.data ? [attachmentStorageRow(me.data.uploads), ...accountLimitRows(me.data.limits)] : []),
              ...exportRows(notify, registered ? restore.start : undefined),
              { id: "importFile", label: "Import", hint: `${orList(["Markdown (Embridge)", ...FILE_LABELS.map((l) => `a Todoi ${l} file`), "a Trello board", "a CSV"])}. You review everything before it lands`, control: <Button icon="file-input" onClick={() => navigate({ to: "/import" })}>Import…</Button> },
            ],
          },
          {
            id: "offline",
            title: "Offline editing",
            heading: "This device",
            rows: [
              { id: "online", label: "Connection", hint: "Edits are saved on this device before they are sent to the server. Edits in the Outbox survive closing the tab and are sent when you reconnect; uploads and account actions need a connection", control: <StatusDot on={online} label={online ? "Online" : "Offline"} /> },
              { id: "pending", label: "Saved on this device", hint: save.waiting ? `${save.waiting === 1 ? "1 edit is" : `${save.waiting} edits are`} waiting to be sent to the server` : save.failed ? `${save.failed === 1 ? "1 edit needs" : `${save.failed} edits need`} review below. Saved drafts stay on this device until you resolve them` : `Nothing waiting to be sent · ${relativeSent(save.lastSaved)}`, control: <Button icon="cloud-upload" disabled={!online || !!save.saving || !save.waiting} onClick={save.retry}>{save.saving ? "Sending…" : "Send now"}</Button> },
              ...(download.total ? [{ id: "workspaceOnDevice", label: "Device copy", hint: download.done < download.total ? `${download.done} of ${download.total} projects so far. The rest load in the background; until then a Project not loaded yet opens from the network` : `All ${download.total === 1 ? "1 project is" : `${download.total} projects are`} here, so switching between them needs no network`, control: <StatusDot on={download.done >= download.total} label={download.done >= download.total ? "Complete" : "Loading"} /> }] : []),
              ...(save.storageError ? [{ id: "deviceError", label: "Device save failed", hint: `${save.storageError} Your changes are kept in this tab and still go to Todoi, so keep it open until they're sent` }] : []),
              ...(save.transientWaiting ? [{ id: "transientPending", label: "Waiting in this tab", hint: `${save.transientWaiting} ${save.transientWaiting === 1 ? "action hasn't" : "actions haven't"} been saved on this device. Keep this tab open until they finish` }] : []),
              ...(save.transientFailed && !save.failed ? [{ id: "transientFailed", label: "An action didn't save", hint: "The action failed before it could be saved. Check the error message and try your change again" }] : []),
              { id: "install", label: "Install app", hint: install.state === "installed" ? "Todoi is open in its own window" : install.state === "prompt" ? "Opens Todoi in its own window, from your home screen or dock" : INSTALL_HINT, control: install.state === "installed" ? <StatusDot on label="Installed" /> : <Button icon="monitor-down" disabled={install.state !== "prompt"} onClick={() => void install.install()}>Install</Button> },
            ],
          },
          ...(save.operations.length ? [{
            id: "savedChanges",
            title: "Saved changes",
            sub: `${save.operations.length} ${save.operations.length === 1 ? "change" : "changes"}`,
            rows: save.operations.map((operation) => ({
              id: operation.id,
              label: <span className="td-sync-label">{syncOperationLabel(operation)}</span>,
              bodyText: syncOperationLabel(operation),
              hint: operation.state === "failed" ? operation.error ?? "This change couldn't be saved. Review your draft below" : heldVisibility(save.operations).includes(operation) ? heldVisibilityHint(operation, projects.find((p) => p.id === operation.path.split("/")[3])?.name) : "Saved on this device · waiting to be sent",
              control: <StatusDot on={operation.state === "pending"} label={operation.state === "failed" ? "Needs review" : "In Outbox"} />,
              body: <SyncRecovery operation={operation} online={online} />,
            })),
          }] : []),
        ],
      },
      { id: "labels", label: "Labels", icon: "tag", groups: labelsSection },
      {
        id: "appearance",
        label: "Appearance",
        icon: "palette",
        hint: "Saved to your account — nothing here changes what your team sees.",
        groups: [
          {
            id: "theme",
            title: "Theme and colors",
            rows: [
              { id: "apTheme", label: "Theme", hint: "Rounded is the full look; Minimal is the ledger — type, hairlines and ink", control: <Segmented aria-label="Theme" value={ap.theme} options={THEMES.map((t) => ({ id: t.id, label: t.label }))} onChange={(t) => ap.set({ theme: t })} /> },
              { id: "apMode", label: "Mode", hint: "Dark or light inside the theme", control: <Segmented aria-label="Mode" value={ap.mode} options={MODES.map((m) => ({ id: m.id, icon: m.icon, label: m.label }))} onChange={(m) => ap.set({ mode: m })} /> },
              { id: "apBackground", label: "Background", hint: ap.theme === "minimal" ? "The page behind Lists and cards" : "The sidebar's color", control: <SwatchGroup aria-label="Background color" options={ap.backgrounds} value={ap.background} onChange={(c) => ap.set({ background: c })} /> },
              ...(ap.foregrounds.length ? [{ id: "apForeground", label: "Foreground", hint: "List and card surfaces", control: <SwatchGroup aria-label="Foreground color" options={ap.foregrounds.map((o) => ({ value: o.id, label: o.label, title: o.title, swatch: `linear-gradient(90deg, ${o.list} 50%, ${o.card} 50%)`, ink: o.ink }))} value={ap.foreground} onChange={(id) => ap.set({ foreground: id })} /> }] : []),
            ],
          },
          {
            id: "display",
            title: "What cards show",
            rows: [
              { id: "apIds", label: "Show Item IDs", hint: "The mono key on cards and rows", control: <Switch aria-label="Show Item IDs" checked={ap.showItemIds} onChange={(v) => ap.set({ showItemIds: v })} /> },
              { id: "apLabels", label: "Show labels", hint: "Label chips on cards and rows", control: <Switch aria-label="Show labels" checked={ap.showLabels} onChange={(v) => ap.set({ showLabels: v })} /> },
              { id: "apSubitems", label: "Show Subitems", hint: "Subitems as rows under their Item in List view; off, the row counts them", control: <Switch aria-label="Show Subitems" checked={ap.showSubitems} onChange={(v) => ap.set({ showSubitems: v })} /> },
              { id: "apStatus", label: "Status on cards", hint: "When the Status chip appears on a card", control: sel("Status on cards", ap.statusDisplay, STATUS_DISPLAYS, (v) => ap.set({ statusDisplay: v })) },
              { id: "apColorize", label: "Colorize Board columns", hint: "Tint columns and cards by their List's Status role", control: <Switch aria-label="Colorize Board columns" checked={ap.colorizeColumns} onChange={(v) => ap.set({ colorizeColumns: v })} /> },
              // A project setting, shared with its members: this row only leads to where it is set.
              { id: "apCheckedMove", label: "Checked Items move to Done", hint: "A Project setting, shared with its members. Set it per Project on the Projects page", control: <Button icon="arrow-right" onClick={() => navigate({ to: "/projects" })}>Projects</Button> },
            ],
          },
          // The touch twin of the sidebar's drag and drop, on the same state (per account); guests keep the default order
          ...(user && !user.isAnonymous
            ? [
                {
                  id: "sidebarOrder",
                  title: "Sidebar order",
                  rows: [
                    {
                      id: "apSidebarOrder",
                      label: "Groups, Projects and pages",
                      hint: "Drag a row by its handle or use the arrows; the sidebar follows. Saved to your account. A Project you move to another group moves for everyone, and its Items get that group's keys",
                      body: <SidebarOrder groups={sidebar.rail} order={sidebar.order} onReorder={sidebar.onReorder} onProjectMove={sidebar.onProjectMove} canMoveProject={sidebar.canMoveProject} />,
                    },
                  ],
                },
              ]
            : []),
          {
            id: "chrome",
            title: "Chrome",
            rows: [
              { id: "apSidebar", label: "Sidebar on left side", hint: "The rail docks right by default", control: <Switch aria-label="Sidebar on left side" checked={ap.sidebarLeft} onChange={(v) => ap.set({ sidebarLeft: v })} /> },
              ...(getTheme(ap.theme).projectIcons ? [] : [{ id: "apSidebarIcons", label: "Sidebar icons", hint: "A glyph before each Project and page, in the same ink as its name", control: <Switch aria-label="Sidebar icons" checked={ap.sidebarIcons} onChange={(v) => ap.set({ sidebarIcons: v })} /> }]),
              { id: "apHints", label: "Suggest shortcuts", hint: "A quiet nudge after pointer actions a key could have done, and the focused Item’s keys", control: <Switch aria-label="Suggest shortcuts" checked={ap.suggestShortcuts} onChange={(v) => ap.set({ suggestShortcuts: v })} /> },
              { id: "apReset", label: "Reset appearance", hint: `${RESET_LOOK}, sidebar on the right, Item IDs and labels shown`, control: <Button icon="rotate-ccw" onClick={() => ap.reset()}>Reset</Button> },
            ],
          },
        ],
      },
      {
        id: "keyboard",
        label: "Keyboard",
        icon: "keyboard",
        hint: (SHORTCUTS.isMac ? "Shown for macOS — ⌘ is Ctrl on Windows and Linux. " : "Shown for Windows and Linux — Ctrl is ⌘ on macOS. ") + "Shortcuts pause while you’re typing in a field.",
        groups: SHORTCUTS.sections.map((sec, i) => ({ id: `sc${i}`, title: sec.title, rows: sec.rows.map((r, j) => ({ id: `sc${i}-${j}`, label: r[1], keywords: r[0], control: <Keys keys={r[0]} /> })) })),
      },
      {
        id: "help",
        label: "Help",
        icon: "circle-help",
        groups: [
          {
            id: "help-reference",
            title: "Reference",
            rows: [
              { id: "docs", label: "How Todoi works", hint: "The basics on one page", control: <SettingsLink href={docsUrl("how-todoi-works")} /> },
              { id: "shortcuts", label: "Keyboard shortcuts", hint: "The full map, also behind ? anywhere in the app", control: <Button icon="keyboard" onClick={() => navigate({ to: "/settings", search: { s: "keyboard" } })}>Open</Button> },
              { id: "helpApi", label: "API docs", hint: "Every operation, with its fields", keywords: ["API", "OpenAPI", "REST", "token"], control: <SettingsLink href={docsUrl("api")} /> },
            ],
          },
          { id: "help-topics", title: "Topics", rows: [{ id: "helpSearch", label: "Search help", hint: helpQ.trim() ? `${count(topics.length, "topic")} match` : "Type to filter the topics below", control: <TextField icon="search" value={helpQ} onChange={(e) => setHelpQ(e.target.value)} placeholder="Search" aria-label="Search help" /> }, ...topics.map((t) => ({ id: t.id, label: t.label, hint: t.hint, bodyText: t.body, body: expanded === t.id ? t.body : undefined, control: <IconButton name="chevron-down" label={`${expanded === t.id ? "Collapse" : "Expand"} ${t.label}`} size={28} iconSize={16} aria-expanded={expanded === t.id} onClick={() => setExpanded((e) => (e === t.id ? null : t.id))} /> }))] },
          { id: "legal", title: "About", rows: [{ id: "version", label: "Version", hint: buildLine(), keywords: [BUILD.sha], control: <MonoValue value={BUILD.version} /> }, ...ABOUT_LINKS.map(([id, label, href]) => ({ id, label, hint: id === "licences" ? "Icons and fonts by others" : undefined, control: <SettingsLink href={href} /> }))] },
          {
            id: "help-start",
            title: "Getting started",
            rows: [
              { id: "tour", label: "Welcome tour", hint: "A 30-second demo in a temporary Project", keywords: ["demo", "guide", "onboarding", "tutorial", "walkthrough"], control: <Button icon="play" onClick={startTour}>Start tour</Button> },
              { id: "sample", label: "Sample Project", hint: "A small Project to click around in; delete it whenever you like", control: <Button icon="kanban" onClick={() => lifecycle.openNewProject()}>Create a Project</Button> },
            ],
          },
        ],
      },
      { id: "api", label: "API", icon: "code", groups: [apiGroup] },
      {
        id: "notifications",
        label: "Notifications",
        icon: "bell",
        groups: [
          { id: "nt-where", title: "Where they land", rows: [{ id: "ntInbox", label: "Inbox", hint: "Mentions, assignments and Comments on Items you watch arrive as unread Items in your Inbox", control: <Button icon="inbox" onClick={() => navigate({ to: "/inbox" })}>Open Inbox</Button> }] },
          // Email adds to the Inbox, per kind; only invites are emailed so far (the other switches are stored for when they are).
          ...emailGroup,
          {
            id: "nt-events",
            title: "Events",
            rows: [
              { id: "notifyMentions", label: "Mentions", hint: "When someone @mentions you in a Comment", control: prefSwitch("notifyMentions", "Mentions") },
              { id: "notifyAssignments", label: "Assignments", hint: "When an Item is assigned to you", control: prefSwitch("notifyAssignments", "Assignments") },
              { id: "notifyWatched", label: "Watched Items", hint: "New Comments on Items you watch (Watch is in the Item’s side panel)", control: prefSwitch("notifyWatched", "Watched Items") },
            ],
          },
        ],
      },
      // This browser's choice, kept in a cookie both sides read (shared/cookiePrefs.ts): not an account preference.
      {
        id: "cookies",
        label: "Cookies",
        icon: "cookie",
        hint: "Saved in this browser, not to your account — each browser you use keeps its own choice.",
        groups: [
          {
            id: "ck-optional",
            title: "Optional cookies",
            rows: [
              { id: "cookieHome", label: "Returning visit", hint: "Once your session has ended, asks you to log in instead of opening a new guest workspace. Kept for up to 400 days, removed when you log out", keywords: ["td-home"], control: <Switch aria-label="Returning visit cookie" checked={cookies.home} onChange={(on) => setCookie("home", on)} /> },
              { id: "cookieDevice", label: "Browser id", hint: "A random id for this browser, so Todoi doesn't send it news of the changes it made itself. It names no person. Kept for up to 400 days", keywords: ["td-device"], control: <Switch aria-label="Browser id cookie" checked={cookies.device} onChange={(on) => setCookie("device", on)} /> },
            ],
          },
          {
            id: "ck-needed",
            title: "Always on",
            rows: [
              { id: "cookieSession", label: "Session", hint: "Keeps you logged in, or keeps your guest workspace open", control: <span className="td-settings-status">Needed</span> },
              { id: "cookieLook", label: "Your look after logging in", hint: "Your theme and light or dark mode, set when you log in so the first page on a new device opens in them. Removed as soon as that page opens, or after 10 minutes", keywords: ["td-look", "theme"], control: <span className="td-settings-status">Needed</span> },
              { id: "cookieChoice", label: "Your choice here", hint: "Remembers what you turned off, for up to 400 days. Not set while both switches are on", keywords: ["td-cookies"], control: <span className="td-settings-status">Needed</span> },
            ],
          },
          { id: "ck-more", title: "More", rows: [{ id: "cookiePolicy", label: "About these cookies", hint: "Every cookie Todoi sets, and what your browser's local storage keeps instead", control: <SettingsLink href={docsUrl("cookie-settings")} /> }] },
        ],
      },
    ],
  };
  return {
    pages: [settings, account.page],
    dialogs: (
      <>
        {account.dialogs}
        {restore.dialog}
      </>
    ),
  };
}

type ProjectOption = { id: string; name: string; icon: string | null; color: string | null; groupName?: string };
type LabelDraft = { id: string | null; name: string; color: LabelColor };

/** Settings › Labels: a project picker, then one row per label with rename / recolor / merge / delete. */
function useLabelsSection(projectId: string | null, setProject: (id: string) => void, projects: ProjectOption[]): SettingsGroup[] {
  const cur = projects.find((p) => p.id === projectId) ?? projects[0];
  const labels = useLabels(cur?.id ?? "");
  const items = useProjectItems(cur?.id ?? "");
  const ops = useLabelMutations(cur?.id ?? "");
  const notify = useFeedback((s) => s.notify);
  const navigate = useNavigate();
  const openProject = useOpenProject();
  const [edit, setEdit] = useState<LabelDraft | null>(null);
  const [merging, setMerging] = useState<string | null>(null);
  // A label on Items asks before it goes; either way the toast can undo it
  const [deleting, setDeleting] = useState<string | null>(null);
  const saving = useRef(false);
  const removeLabel = (l: { id: string; name: string }, n: number) => {
    const from = cur!.id;
    ops.remove.mutate(
      { id: l.id },
      {
        onSuccess: (taken) => {
          setDeleting(null);
          notify({ message: `Deleted the label ${l.name}${n ? ` — removed from ${count(n, "item")}` : ""}`, icon: "trash-2", restore: () => ops.restore.mutateAsync({ projectId: from, label: taken.label, itemIds: taken.itemIds }) });
        },
        onError: () => setDeleting(null),
      },
    );
  };
  // Items per label, one pass over the project's items.
  const usage = useMemo(() => {
    const m = new Map<string, number>();
    for (const it of items.data ?? []) for (const id of it.labelIds) m.set(id, (m.get(id) ?? 0) + 1);
    return m;
  }, [items.data]);
  if (!projects.length) return [{ id: "lb-noproject", title: "Labels", tone: "info", rows: [{ id: "lbNoProject", label: "No Projects yet", hint: "Labels belong to a Project", control: <Button icon="kanban" onClick={() => navigate({ to: "/projects" })}>Projects</Button> }] }];
  const ls = labels.data ?? [];
  // Items with at least one of these labels, each counted once: an Item with two labels is one labelled Item
  const known = new Set(ls.map((l) => l.id));
  const labelled = (items.data ?? []).filter((it) => it.labelIds.some((id) => known.has(id))).length;
  // The editor stays open with the draft until the server has it. A second Enter before the answer is ignored (a ref, as
  // two key presses can land before the next render).
  const saveEdit = (e: LabelDraft) => {
    if (!e.name.trim() || saving.current) return;
    saving.current = true;
    const done = { onSuccess: () => setEdit(null), onSettled: () => (saving.current = false) };
    if (e.id) ops.update.mutate({ id: e.id, name: e.name.trim(), color: e.color }, done);
    else ops.create.mutate({ name: e.name.trim(), color: e.color }, done);
  };
  const editRows = (e: LabelDraft): SettingsRow[] => [
    // Enter saves and Escape cancels, as in the Profile's name fields
    {
      id: `lb-edit-name`,
      label: "Name",
      control: (
        <TextField
          value={e.name}
          aria-label="Label name"
          autoFocus
          onChange={(ev) => setEdit({ ...e, name: ev.target.value })}
          onKeyDown={(ev) => {
            if (isComposing(ev)) return;
            if (ev.key === "Enter") {
              ev.preventDefault();
              saveEdit(e);
            } else if (ev.key === "Escape") {
              ev.preventDefault();
              ev.stopPropagation();
              setEdit(null);
            }
          }}
        />
      ),
    },
    { id: `lb-edit-color`, label: "Label color", control: <SwatchGroup size={22} className="td-settings-colors" aria-label="Label color" options={LABEL_SWATCHES} value={e.color} onChange={(c) => setEdit({ ...e, color: c as LabelColor })} /> },
    {
      id: `lb-edit-save`,
      label: e.id ? "Save changes" : "Create label",
      control: (
        <>
          <Button variant="ghost" onClick={() => setEdit(null)}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!e.name.trim()} onClick={() => saveEdit(e)}>
            {e.id ? "Save" : "Create"}
          </Button>
        </>
      ),
    },
  ];
  const rows: SettingsRow[] = [];
  for (const l of ls) {
    const n = usage.get(l.id) ?? 0;
    const others = ls.filter((x) => x.id !== l.id);
    rows.push({
      id: `lb-${l.id}`,
      label: l.name,
      hint: count(n, "item"),
      swatch: `var(--label-${l.color})`,
      control:
        merging === l.id ? (
          <>
            <Select aria-label={`Merge ${l.name} into`} placeholder="Merge into…" value={null} options={others.map((o) => ({ value: o.id, label: o.name }))} onChange={(v) => {
              setMerging(null);
              if (!v) return;
              const into = others.find((o) => o.id === v);
              const from = cur!.id;
              ops.merge.mutate(
                { id: l.id, intoLabelId: v },
                {
                  onSuccess: (res) =>
                    notify({
                      message: `Merged the label ${l.name} into ${into?.name ?? "the other label"} — ${count(res.moved, "item")} relabeled`,
                      icon: "merge",
                      // Undo: the label back on its Items, and the target off those that only had it from the merge
                      restore: () => ops.restore.mutateAsync({ projectId: from, label: res.deleted.label, itemIds: res.deleted.itemIds, unlabel: { labelId: v, itemIds: res.added } }),
                    }),
                },
              );
            }} width={220} tier="detached" />
            <Button variant="ghost" onClick={() => setMerging(null)}>
              Cancel
            </Button>
          </>
        ) : (
          <>
          <MenuButton label={`Options for ${l.name}`} tooltip="Options" placement="bottom-end" tier="detached" size={28} iconSize={16}>
            <MenuItem icon="pencil" onSelect={() => setEdit({ id: l.id, name: l.name, color: l.color as LabelColor })}>
              Name and color
            </MenuItem>
            <MenuItem icon="merge" disabled={!others.length} onSelect={() => setMerging(l.id)}>
              Merge into…
            </MenuItem>
            <MenuDivider />
            <MenuItem icon="trash-2" danger onSelect={() => (n ? setDeleting(l.id) : removeLabel(l, 0))}>
              Delete
            </MenuItem>
          </MenuButton>
          {deleting === l.id ? (
          <ConfirmDialog
            open
            danger
            title={`Delete the label ${quote(l.name)}?`}
            body={`It's on ${count(n, "item")}, and comes off ${n === 1 ? "it" : "them"}. Undo puts it back.`}
            confirmLabel="Delete label"
            busy={ops.remove.isPending}
            busyLabel="Deleting…"
            onConfirm={() => removeLabel(l, n)}
            onClose={() => setDeleting(null)}
          />
          ) : null}
          </>
        ),
    });
    if (edit?.id === l.id) rows.push(...editRows(edit));
  }
  if (edit && !edit.id) rows.push(...editRows(edit));
  return [
    {
      id: "lb-project",
      title: "Project",
      rows: [
        { id: "lbProject", label: "Project", hint: "Labels are per Project", control: <Select aria-label="Project" value={cur?.id ?? null} options={projects.map((p) => ({ value: p.id, label: p.name, hint: p.groupName, icon: (p.icon as IconName | null) ?? "kanban", iconColor: projectIconColorVar(p.color) }))} onChange={(v) => v && setProject(v)} placement="bottom-end" tier="detached" width={240} /> },
        { id: "lbOpen", label: "Open Project", hint: `Leave settings and go to “${cur?.name ?? ""}”`, control: <Button icon="arrow-right" onClick={() => cur && openProject(cur.id)}>Open</Button> },
      ],
    },
    {
      id: "labels",
      title: "Labels",
      sub: ls.length ? `${count(ls.length, "label")} · ${count(labelled, "labeled item")}` : undefined,
      empty: `No labels in “${cur?.name ?? "this Project"}” yet — add one below or with #name in quick-add.`,
      rows: [...rows, ...(edit && !edit.id ? [] : [{ id: "lb-new", label: "New label", hint: "Pick a name and one of the 16 colors", control: <Button icon="plus" onClick={() => setEdit({ id: null, name: "", color: nextLabelColor(ls) })}>New label</Button> }])],
    },
  ];
}

type AccountProject = ProjectOption & { slug: string; groupId: string; groupName: string; visibility: string; itemCount: number; role: string };

/** What the person's attachments use of what their workspace kind allows (shared/uploads.ts). */
function attachmentStorageRow(u: Me["uploads"]): SettingsRow {
  return { id: "attachmentStorage", label: "Attachments", hint: `${formatBytes(u.usedBytes) || "0 B"} of ${formatLimit(u.quotaBytes)} used · files up to ${formatLimit(u.maxFileBytes)} each${u.tier === "guest" ? " · Guest workspace" : ""}` };
}

/** How many Projects and Items the account holds of what it may (shared/accountLimits.ts), beside its attachments. */
function accountLimitRows(l: Me["limits"]): SettingsRow[] {
  return [
    { id: "projectLimit", label: "Projects", hint: `${formatCount(l.projects.used)} of ${formatCount(l.projects.limit)}` },
    { id: "itemLimit", label: "Items", hint: `${formatCount(l.items.used)} of ${formatCount(l.items.limit)} · in Projects you own and your Inbox` },
    // A copy of the account kept on this device from before text was counted has no number for it.
    ...((l as Partial<typeof l>).text ? [{ id: "textLimit", label: "Text", hint: `${formatBytes(l.text.used) || "0 B"} of ${formatLimit(l.text.limit)} · Trash included` }] : []),
  ];
}

/** Account: profile, sign-in, tokens, security, devices, projects, data, support. */
function useAccountPages(active: boolean, groups: GroupWithProjects[] | undefined, projects: AccountProject[], online: boolean, onRestore?: () => void): { page: SettingsPage; dialogs: ReactNode } {
  const { user } = useCurrentUser();
  const me = useMe(active);
  const changeEmail = useChangeEmailFlow(me.data, user?.email ?? "", online);
  const deleteAccount = useDeleteAccountFlow(me.data?.email ?? user?.email ?? "", online);
  const passkeys = usePasskeysFlow(online, !!user && !user.isAnonymous, me.data?.email ?? user?.email ?? "");
  const confirmEmail = useEmailConfirmation(me.data?.email ?? user?.email ?? "");
  const am = useAccountMutations();
  const tokenGroups = useApiTokensSection(active, projects);
  const archive = useArchive(undefined, active);
  const sessions = useSessions(active);
  const notify = useFeedback((s) => s.notify);
  const navigate = useNavigate();
  const lifecycle = useLifecycle();
  const removeProject = useRemoveProject();
  const openProject = useOpenProject();
  const session = authClient.useSession();
  const [draft, setDraft] = useState<{ name: string; nickname: string } | null>(null);
  const [pwOpen, setPwOpen] = useState(false);
  const [now] = useState(() => new Date());
  const m = me.data;
  const name = draft?.name ?? m?.name ?? user?.name ?? "";
  const nickname = draft?.nickname ?? m?.nickname ?? "";
  const dirty = !!draft && (draft.name !== (m?.name ?? "") || draft.nickname !== (m?.nickname ?? ""));
  const saveProfile = () => {
    if (!dirty) return;
    // The typed name stays in the field until the server has it.
    am.updateMe.mutate({ name: name.trim(), nickname: nickname.trim() || null }, { onSuccess: () => {
      setDraft(null);
      notify({ message: "Profile saved", icon: "check" });
    } });
  };
  const currentToken = (session.data as { session?: { token?: string } } | null)?.session?.token;
  const sessionRows = (sessions.data ?? []).map((s) => ({ ...s, current: s.token === currentToken }));
  const otherSessions = sessionRows.filter((s) => !s.current).length;
  const logOutSessions = async (revoke: () => ReturnType<typeof authClient.revokeOtherSessions> | ReturnType<typeof authClient.revokeSession>, message: string) => {
    try {
      const result = await revoke();
      if (result.error) throw new Error(result.error.message ?? "Couldn't log out the device.");
      await sessions.refetch();
      notify({ message, icon: "log-out" });
    } catch (err) {
      notifyFailure(err);
    }
  };
  const archived = (archive.data?.items.length ?? 0) + (archive.data?.projects.length ?? 0);
  const ago = (d: Date | string | null | undefined) => (d ? formatRelative(d, now) : "never");
  const page: SettingsPage = {
    id: "account",
    title: "Account",
    sections: [
      {
        id: "profile",
        label: "Profile",
        icon: "user",
        groups: [
          {
            id: "identity",
            title: "Profile",
            lead: (
              <div className="td-settings-id">
                <Avatar name={name || "?"} src={m?.image ?? undefined} color={avatarColorVar(m?.avatarColor)} size={40} decorative />
                <div className="td-settings-idtext">
                  <div className="td-settings-idname">{name}</div>
                  <div className="td-settings-idmail">{m?.email ?? user?.email}</div>
                </div>
              </div>
            ),
            rows: [
              { id: "name", label: "Display name", hint: "Shown on Comments, avatars and activity", control: <TextField value={name} aria-label="Display name" onChange={(e) => setDraft({ name: e.target.value, nickname })} onKeyDown={(e) => e.key === "Enter" && saveProfile()} /> },
              { id: "nickname", label: "Handle", hint: `@${nickname || (name.split(/\s+/)[0] ?? "").toLowerCase()} · used for @mentions and quick-add`, control: <TextField value={nickname} aria-label="Handle" placeholder="handle" onChange={(e) => setDraft({ name, nickname: e.target.value.replace(/[^a-z0-9._-]/gi, "").toLowerCase() })} onKeyDown={(e) => e.key === "Enter" && saveProfile()} /> },
              { id: "avatarImage", label: "Avatar image", hint: AVATAR_HINT, control: <AvatarUpload image={m?.image} onChange={(file) => am.updateAvatar.mutateAsync({ file, quiet: true })} /> },
              { id: "avatarColor", label: "Avatar color", hint: "Behind your initials when you have no image", control: <SwatchGroup size={22} className="td-settings-colors" aria-label="Avatar color" options={AVATAR_SWATCHES} value={m?.avatarColor} onChange={(c) => am.updateMe.mutate({ avatarColor: c as BrightColor })} /> },
              {
                id: "save",
                label: "Save profile",
                hint: dirty ? "Unsaved changes" : "Everything is saved",
                control: (
                  <>
                    <Button variant="ghost" disabled={!dirty} onClick={() => setDraft(null)}>
                      Reset
                    </Button>
                    <Button variant="primary" disabled={!dirty} onClick={saveProfile}>
                      Save
                    </Button>
                  </>
                ),
              },
            ],
          },
        ],
      },
      { id: "activity", label: "My activity", icon: "history", groups: [{ id: "my-activity", title: "Recent changes", note: `Your latest changes, up to ${MY_ACTIVITY_LIMIT}, in the Projects you’re in.`, rows: [], body: <MyActivityLog /> }] },
      {
        id: "signin",
        label: "Sign-in methods",
        title: "Sign-in and security › Sign-in methods",
        icon: "key-round",
        groups: [
          {
            id: "primary",
            title: "Primary email",
            rows: [changeEmail.row],
          },
          {
            id: "methods",
            title: "Connected methods",
            rows: [
              { id: "m-password", label: "Email and password", hint: "Change it any time; other devices can be logged out at the same time", control: <Button icon="key-round" onClick={() => setPwOpen(true)}>Change password</Button> },
              passkeys.row,
            ],
          },
        ],
      },
      {
        id: "tokens",
        label: "API tokens",
        title: "Sign-in and security › API tokens",
        icon: "code",
        groups: tokenGroups,
      },
      {
        id: "security",
        label: "Security",
        title: "Sign-in and security › Security",
        icon: "lock",
        groups: [
          {
            id: "checklist",
            title: "Security checklist",
            rows: [
              { id: "ckEmail", label: "Verified primary email", hint: m?.emailVerified || !m ? "Recovery links reach you" : confirmEmail.state === "sent" ? `Sent. Open the link in the email to ${m.email}` : typeof confirmEmail.state === "object" ? `Couldn't send the link: ${confirmEmail.state.error}` : "Confirm your address so reset links reach you", control: m?.emailVerified || !m ? <StatusDot on label="Ready" /> : <Button icon="mail-check" disabled={confirmEmail.state === "busy"} onClick={confirmEmail.send}>{confirmEmail.state === "busy" ? "Sending…" : confirmEmail.state === "sent" ? "Send it again" : "Send confirmation"}</Button> },
              { id: "ckSessions", label: "Active sessions", hint: otherSessions ? `${count(otherSessions, "other device")} logged in` : "Only this device is logged in", control: <Button icon="monitor-smartphone" onClick={() => navigate({ to: "/account", search: { s: "devices" } })}>Review sessions</Button> },
              { id: "ckEverywhere", label: "Log out everywhere else", hint: "Ends every other session; this device stays logged in", control: <Button icon="log-out" disabled={!otherSessions} onClick={() => void logOutSessions(() => authClient.revokeOtherSessions(), "Logged out everywhere else")}>Log out others</Button> },
            ],
          },
        ],
      },
      {
        id: "devices",
        label: "Devices",
        title: "Sign-in and security › Devices",
        icon: "monitor-smartphone",
        groups: [
          {
            id: "sessions",
            title: "Signed-in devices",
            empty: sessions.isPending ? "Loading sessions…" : "No sessions found.",
            rows: sessions.isError ? [{ id: "session-error", label: "Couldn't load sessions", hint: errorMessage(sessions.error), control: <Button onClick={() => void sessions.refetch()}>Try again</Button> }] : sessionRows.map((s) => ({ id: `s-${s.id}`, label: describeAgent(s.userAgent) + (s.current ? " · this device" : ""), hint: `${s.ipAddress ?? "unknown address"} · last seen ${ago(s.updatedAt)} · expires ${formatDate(s.expiresAt, { year: "never" })}`, control: s.current ? <StatusDot on label="Current" /> : <Button icon="log-out" onClick={() => void logOutSessions(() => authClient.revokeSession({ token: s.token }), `Logged out ${describeAgent(s.userAgent)}`)}>Log out</Button> })),
          },
        ],
      },
      {
        id: "projects",
        label: "Projects",
        title: "Projects and storage",
        icon: "kanban",
        // One card per project group (empty ones too, so they can be deleted here), in sidebar order, with its own ⋯
        // for the group's owner; one row per project: its summary on one line, its details folded under it
        groups: [
          ...(groups ?? []).map(({ id: groupId, name: groupName, keyPrefix, ownerId }) => {
            const ps = projects.filter((p) => p.groupId === groupId);
            const group = { id: groupId, name: groupName };
            return {
              id: `pj-g-${groupId}`,
              title: groupName,
              empty: "No Projects in this Project group yet",
              // Only the group's owner may change it or add projects to it (server: access.ts)
              action:
                ownerId === user?.id ? (
                  <MenuButton label={`Options for ${groupName}`} tooltip="Group options" placement="bottom-end" tier="detached" size={28} iconSize={16}>
                    <MenuItem icon="plus" onSelect={() => lifecycle.openNewProject(groupId)}>
                      New Project here
                    </MenuItem>
                    <MenuItem icon="pencil" onSelect={() => lifecycle.openEditGroup({ ...group, keyPrefix })}>
                      Edit group
                    </MenuItem>
                    <MenuDivider />
                    <MenuItem icon="trash-2" danger onSelect={() => lifecycle.openDeleteGroup({ ...group, projects: ps })}>
                      Delete group
                    </MenuItem>
                  </MenuButton>
                ) : undefined,
              rows: ps.map((p): SettingsRow => {
                const visibility = PROJECT_VISIBILITY.find((v) => v.value === p.visibility);
                return {
                  id: `pj-${p.id}`,
                  label: p.name,
                  icon: (p.icon as IconName | null) ?? "kanban",
                  iconColor: projectIconColorVar(p.color),
                  hint: [roleName(p.role as MemberRole), visibility?.label, count(p.itemCount, "item")].filter(Boolean).join(" · "),
                  keywords: [p.groupName],
                  control: (
                    <>
                      {/* The bin is the quick Delete, beside the ⋯ that also lists it; owners only, like the menu row */}
                      {p.role === "owner" ? <IconButton name="trash-2" label={`Delete ${p.name}`} tooltip="Delete Project" size={28} iconSize={16} onClick={() => removeProject(p, "delete")} /> : null}
                      <MenuButton label={`Options for ${p.name}`} tooltip="Project options" placement="bottom-end" tier="detached" size={28} iconSize={16}>
                        <MenuItem icon="arrow-right" onSelect={() => openProject(p.id)}>
                          Open Project
                        </MenuItem>
                        <MenuItem icon="settings" onSelect={() => lifecycle.openSettings(p.id)}>
                          Project settings
                        </MenuItem>
                        <MenuItem icon="link" onSelect={() => void copyAndNotify(projectUrl(p), `Copied the link to ${quote(p.name)}`)}>
                          Copy link
                        </MenuItem>
                        {/* Archiving is for owners and admins, deleting for the owner (server: access.ts) */}
                        {p.role === "owner" || p.role === "admin" ? (
                          <>
                            <MenuDivider />
                            <MenuItem icon="archive" onSelect={() => removeProject(p, "archive")}>
                              Archive
                            </MenuItem>
                            {p.role === "owner" ? (
                              <MenuItem icon="trash-2" danger onSelect={() => removeProject(p, "delete")}>
                                Delete
                              </MenuItem>
                            ) : null}
                          </>
                        ) : null}
                      </MenuButton>
                    </>
                  ),
                  rows: [
                    { id: `pj-${p.id}-members`, label: "Members and invites", icon: "users", hint: "Roles, invites and the Project link live in Project settings", control: <Button icon="users" onClick={() => lifecycle.openSettings(p.id, "members")}>Open</Button> },
                    { id: `pj-${p.id}-link`, label: "Share link", icon: "link", hint: p.visibility === "public" ? "Anyone with the link can read this Project" : p.visibility === "shared" ? "Anyone with a Todoi account and the link can read this Project" : "Only members can open the link", control: <Button icon="link" onClick={() => void copyAndNotify(projectUrl(p), `Copied the link to ${quote(p.name)}`)}>Copy link</Button> },
                  ],
                };
              }),
            };
          }),
          {
            id: "pj-new",
            title: "New",
            rows: [
              { id: "pjNew", label: "New Project", hint: "Pick a group, a template and who can see it", control: <Button icon="plus" onClick={() => lifecycle.openNewProject()}>New Project</Button> },
              { id: "pjNewGroup", label: "New Project group", hint: "A name, and the Item ID prefix its Items' keys start with", control: <Button icon="plus" onClick={() => lifecycle.openNewGroup()}>New group</Button> },
            ],
          },
        ],
      },
      {
        id: "data",
        label: "Data",
        icon: "database",
        groups: [
          {
            id: "export",
            title: "Your data",
            rows: [
              ...exportRows(notify, onRestore),
              { id: "archive", label: "Archive and trash", hint: `${count(archived, "entry", "entries")} waiting to be restored or removed for good`, control: <Button icon="archive" onClick={() => navigate({ to: "/archive", search: {} })}>Open</Button> },
            ],
          },
          { id: "danger", title: "Delete account", tone: "danger", rows: [deleteAccount.row] },
        ],
      },
      { id: "support", label: "Support", icon: "life-buoy", groups: [{ id: "support", title: "Support", rows: [{ id: "sup-docs", label: "Documentation", hint: "How Todoi works, and the API", control: <SettingsLink href={DOCS_URL} /> }, ...SUPPORT_LINKS.map(([id, label, hint, href]) => ({ id: `sup-${id}`, label, hint, control: <SettingsLink href={href} /> })), ...(me.data?.operator ? [{ id: "sup-admin", label: "Operator console", hint: "Errors, background jobs and accounts across Todoi", control: <Button icon="activity" onClick={() => navigate({ to: "/admin" })}>Open</Button> }] : [])] }] },
    ],
  };
  const dialogs = (
    <>
      <ChangePasswordDialog open={pwOpen} onClose={() => setPwOpen(false)} onDone={() => notify({ message: "Password updated", icon: "check" })} />
      {changeEmail.dialog}
      {deleteAccount.dialog}
      {passkeys.dialog}
    </>
  );
  return { page, dialogs };
}

function ChangePasswordDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [others, setOthers] = useState(true);
  const [error, setError] = useState<{ message: string; current?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const currentRef = useRef<HTMLInputElement>(null);
  const formId = useId();
  const can = cur.length > 0 && next.length >= 10 && !busy;
  const close = () => {
    setCur("");
    setNext("");
    setOthers(true);
    setError(null);
    onClose();
  };
  const save = async () => {
    if (!can) return;
    setBusy(true);
    setError(null);
    try {
      const r = await authClient.changePassword({ currentPassword: cur, newPassword: next, revokeOtherSessions: others });
      if (r.error) {
        setError({ message: r.error.message ?? "Couldn't change the password.", current: r.error.code === "INVALID_PASSWORD" });
      } else {
        onDone();
        close();
      }
    } catch (err) {
      setError({ message: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onClose={() => { if (!busy) close(); }} title="Change password" width={420} initialFocus={currentRef} footer={<><Button variant="ghost" disabled={busy} onClick={close}>Cancel</Button><Button variant="primary" type="submit" form={formId} disabled={!can}>{busy ? "Saving…" : "Save password"}</Button></>}>
      <form id={formId} className="td-account-form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <PasswordField label="Current password" value={cur} onChange={setCur} autoComplete="current-password" inputRef={currentRef} error={error?.current ? error.message : null} disabled={busy} />
        <PasswordField label="New password" value={next} onChange={setNext} minLength={10} disabled={busy} />
        <Checkbox checked={others} onChange={setOthers} label="Log out other devices" disabled={busy} />
        <InlineError message={error && !error.current ? error.message : null} />
      </form>
    </Dialog>
  );
}
