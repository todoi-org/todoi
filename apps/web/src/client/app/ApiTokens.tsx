// Account › API tokens: make a token — a name, how long it lasts, whether it may change
// things, and which projects it reaches — copy it once, and revoke it. A token's reach is fixed when it is
// made (shared/apiTokens.ts); the list says what each one can do.
import { isComposing } from "../design/core/shortcuts";
import { useRef, useState } from "react";

import { DEFAULT_TOKEN_DAYS, describeTokenReach, MAX_TOKEN_PROJECTS, TOKEN_ACCESS_NAMES, TOKEN_EXPIRIES, type TokenAccess } from "../../shared/apiTokens";
import { type ApiToken, useAccountMutations, useTokens } from "../data/account";
import { Button } from "../design/core/Button";
import { copyIcon, copyText, type CopyState } from "../design/core/clipboard";
import { formatDate, formatRelative } from "../design/core/dates";
import { IconButton } from "../design/core/IconButton";
import { MenuHeading, MenuItem, MenuPopover } from "../design/core/Menu";
import { Select } from "../design/core/Select";
import { count } from "../design/core/text";
import { TextField } from "../design/core/TextField";
import { StatusDot, type SettingsGroup } from "../design/settings/SettingsShell";
import { quote, useFeedback } from "./feedback";
import "./apiTokens.css";

const EXPIRIES = TOKEN_EXPIRIES.map((e) => ({ value: String(e.days), label: e.label }));
const ACCESS = (Object.entries(TOKEN_ACCESS_NAMES) as Array<[TokenAccess, string]>).map(([value, label]) => ({ value, label }));
const REACH = [{ value: "all", label: "All Projects and the Inbox" }, { value: "some", label: "Only the Projects I pick" }] as const;

export interface TokenProject {
  id: string;
  name: string;
  groupName: string;
}

export function useApiTokensSection(active: boolean, projects: TokenProject[]): SettingsGroup[] {
  const tokens = useTokens(active);
  const am = useAccountMutations();
  const notify = useFeedback((s) => s.notify);
  const creating = useRef(false);
  const [name, setName] = useState("");
  const [days, setDays] = useState(String(DEFAULT_TOKEN_DAYS));
  const [access, setAccess] = useState<TokenAccess>("read");
  const [reach, setReach] = useState<"all" | "some">("all");
  const [picked, setPicked] = useState<string[]>([]);
  const [secret, setSecret] = useState<{ value: string; copied: CopyState } | null>(null);
  const [now] = useState(() => new Date());
  const [showEnded, setShowEnded] = useState(false);
  const projectName = (id: string) => projects.find((p) => p.id === id)?.name;
  // Projects left since they were picked drop out of the choice.
  const chosen = picked.filter((id) => projectName(id));
  const ready = !!name.trim() && (reach === "all" || chosen.length > 0);
  const toggle = (id: string) => setPicked((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : ids.length < MAX_TOKEN_PROJECTS ? [...ids, id] : ids));
  const groups = [...new Set(projects.map((p) => p.groupName))];
  const working = (t: ApiToken) => !t.revokedAt && new Date(t.expiresAt) > now;
  const all = tokens.data ?? [];
  const live = all.filter(working);
  const ended = all.filter((t) => !working(t));
  const lastUsed = (t: ApiToken) => (t.lastUsedAt ? `Last used ${formatRelative(t.lastUsedAt, now)}` : "Never used");

  const create = () => {
    if (!ready || creating.current) return;
    creating.current = true;
    am.createToken.mutate(
      { name: name.trim(), days: Number(days), access, projectIds: reach === "some" ? chosen : null },
      {
        onSettled: () => { creating.current = false; },
        onSuccess: (t) => {
          setSecret({ value: t.secret, copied: "idle" });
          setName("");
          setPicked([]);
        },
      },
    );
  };

  return [
    {
      id: "newtoken",
      title: "New token",
      fields: true,
      rows: [
        { id: "tokenName", label: "Token name", hint: "Where it's used", control: <TextField value={name} aria-label="Token name" placeholder="CI deploy" maxLength={80} onKeyDown={(e) => { if (e.key === "Enter" && !isComposing(e)) create(); }} onChange={(e) => setName(e.target.value)} /> },
        { id: "tokenExpiry", label: "Expires", control: <Select aria-label="Expires" value={days} options={EXPIRIES} onChange={(v) => v && setDays(v)} placement="bottom-end" tier="detached" width={160} /> },
        { id: "tokenAccess", label: "Access", hint: access === "read" ? "It can look, but never change anything" : "It can change what you can change", control: <Select aria-label="Access" value={access} options={ACCESS} onChange={(v) => v && setAccess(v)} placement="bottom-end" tier="detached" width={200} /> },
        { id: "tokenReach", label: "Projects", hint: reach === "all" ? "Every Project you're in, including ones you join later" : "Not your Inbox or your other Projects", control: <Select aria-label="Projects" value={reach} options={REACH} onChange={(v) => v && setReach(v)} placement="bottom-end" tier="detached" width={240} /> },
        ...(reach === "some"
          ? [
              {
                id: "tokenProjects",
                label: chosen.length ? count(chosen.length, "project") : "No Projects picked yet",
                hint: chosen.length ? chosen.map(projectName).join(", ") : "Pick the Projects this token may reach",
                control: (
                  <MenuPopover label="Projects this token reaches" className="td-token-projects" tier="detached" minWidth={240} trigger={<Button icon="folder">Choose Projects</Button>}>
                    {groups.map((g) => (
                      <div key={g} role="group" aria-label={g}>
                        <MenuHeading>{g}</MenuHeading>
                        {projects
                          .filter((p) => p.groupName === g)
                          .map((p) => (
                            <MenuItem key={p.id} role="menuitemcheckbox" checked={chosen.includes(p.id)} closeOnSelect={false} onSelect={() => toggle(p.id)}>
                              {p.name}
                            </MenuItem>
                          ))}
                      </div>
                    ))}
                  </MenuPopover>
                ),
              },
            ]
          : []),
        { id: "tokenCreate", label: "Shown once", hint: "Copy it right after you create it", control: <Button variant="primary" icon="plus" disabled={!ready || am.createToken.isPending} onClick={create}>{am.createToken.isPending ? "Creating…" : "Create token"}</Button> },
      ],
    },
    ...(secret
      ? [
          {
            id: "secret",
            title: "Copy your new token now",
            tone: "info" as const,
            rows: [
              {
                id: "secretValue",
                label: secret.value,
                mono: true,
                hint: secret.copied === "copied" ? "Copied. It won't be shown again." : secret.copied === "failed" ? "Couldn't copy. Select the token and copy it yourself; it won't be shown again." : "Copy it once — it won't be shown again",
                control: (
                  <>
                    <Button icon={copyIcon(secret.copied, "copy")} onClick={() => void copyText(secret.value).then((ok) => setSecret({ ...secret, copied: ok ? "copied" : "failed" }))}>{secret.copied === "copied" ? "Copied" : "Copy"}</Button>
                    <IconButton name="x" label="Dismiss" size={28} iconSize={16} onClick={() => setSecret(null)} />
                  </>
                ),
              },
            ],
          },
        ]
      : []),
    {
      id: "tokenlist",
      title: "Tokens",
      empty: ended.length ? undefined : "No tokens yet.",
      rows: [
        ...live.map((t) => ({
          id: `tk-${t.id}`,
          label: t.name,
          hint: [describeTokenReach(t, projectName), `${t.prefix}…`, `Expires ${formatDate(t.expiresAt)}`, lastUsed(t)].join(" · "),
          control: <Button icon="ban" onClick={() => am.revokeToken.mutate({ id: t.id }, { onSuccess: () => notify({ message: `Revoked the token ${quote(t.name)}`, icon: "ban" }) })}>Revoke</Button>,
        })),
        // Revoked and expired ones stay listed for the record, folded away
        ...(ended.length && !showEnded ? [{ id: "ended", label: count(ended.length, "ended token"), hint: "Revoked or expired", control: <Button onClick={() => setShowEnded(true)}>Show</Button> }] : []),
        ...(showEnded
          ? ended.map((t) => ({
              id: `tk-${t.id}`,
              label: t.name,
              hint: [`${t.prefix}…`, t.revokedAt ? `Revoked ${formatDate(t.revokedAt)}` : `Expired ${formatRelative(t.expiresAt, now)}`].join(" · "),
              control: <StatusDot label={t.revokedAt ? "Revoked" : "Expired"} />,
            }))
          : []),
      ],
    },
  ];
}
