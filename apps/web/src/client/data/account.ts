// The signed-in person's own data: profile, API tokens, the full export.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";

import { apiFetch } from "../basePath";
import type { BrightColor } from "../../shared/enums";
import { authClient } from "../auth";
import type { CreateTokenInput } from "../../shared/apiTokens";
import { api, unwrap } from "./api";

export type Me = InferResponseType<typeof api.api.me.$get, 200>;
export type ApiToken = InferResponseType<typeof api.api.me.tokens.$get, 200>[number];

/** The person's own account, upload limits included: for `useMe`, and for code outside React (app/uploads.ts). */
export const meQuery = { queryKey: ["me"], queryFn: ({ signal }: { signal?: AbortSignal }) => api.api.me.$get(undefined, { init: { signal } }).then((r) => unwrap<Me>(r)) };
export const useMe = (enabled = true) => useQuery({ ...meQuery, enabled });
export const useTokens = (enabled = true) =>
  useQuery({ queryKey: ["me", "tokens"], queryFn: () => api.api.me.tokens.$get().then((r) => unwrap<ApiToken[]>(r)), enabled });
/** How many of the tokens work at `at` (ms): neither revoked nor expired */
export const activeTokenCount = (tokens: ApiToken[] | undefined, at: number) => (tokens ?? []).filter((t) => !t.revokedAt && new Date(t.expiresAt).getTime() > at).length;
export type CalendarFeed = InferResponseType<(typeof api.api.me)["calendar-feed"]["$get"], 200>;
/** The person's private calendar feed link (the server makes it on first read). */
export const useCalendarFeed = (enabled = true) => useQuery({ queryKey: ["me", "calendar-feed"], queryFn: ({ signal }) => api.api.me["calendar-feed"].$get(undefined, { init: { signal } }).then((r) => unwrap<CalendarFeed>(r)), enabled });
export type MyActivityEntry = InferResponseType<typeof api.api.me.activity.$get, 200>[number];
/** Account › My activity: the person's own latest changes (at most MY_ACTIVITY_LIMIT). Read while the section is open, at most every 30 s. */
export const useMyActivity = (enabled = true) => useQuery({ queryKey: ["me", "activity"], queryFn: ({ signal }) => api.api.me.activity.$get(undefined, { init: { signal } }).then((r) => unwrap<MyActivityEntry[]>(r)), enabled, staleTime: 30_000 });
/** The person's signed-in devices (Better Auth sessions). */
export const useSessions = (enabled = true) => useQuery({ queryKey: ["me", "sessions"], queryFn: async () => {
  const result = await authClient.listSessions();
  if (result.error) throw new Error(result.error.message ?? "Couldn't load sessions.");
  return result.data ?? [];
}, enabled });
/** A passkey as Better Auth's list returns it (`lastUsedAt` comes from the server's passkey-last-used plugin). */
export interface StoredPasskey {
  id: string;
  name?: string | null;
  createdAt: string | Date | null;
  lastUsedAt?: string | Date | null;
  credentialID: string;
}
/** The person's passkeys, oldest first. */
export const usePasskeys = (enabled = true) =>
  useQuery({
    queryKey: ["me", "passkeys"],
    queryFn: async () => {
      const r = await authClient.passkey.listUserPasskeys();
      if (r.error) throw new Error(r.error.message || "The server didn't answer");
      return ((r.data ?? []) as unknown as StoredPasskey[]).toSorted((a, b) => new Date(a.createdAt ?? 0).getTime() - new Date(b.createdAt ?? 0).getTime());
    },
    enabled,
  });

export function useAccountMutations() {
  const qc = useQueryClient();
  // The groups reply too: it names and pictures each Project's lead
  const updateMe = useMutation({ mutationFn: (vars: { name?: string; nickname?: string | null; avatarColor?: BrightColor | null }) => api.api.me.$patch({ json: vars }).then((r) => unwrap<Me>(r)), onSettled: () => void Promise.all([qc.invalidateQueries({ queryKey: ["me"] }), qc.invalidateQueries({ queryKey: ["groups"] })]) });
  const updateAvatar = useMutation({
    mutationFn: async ({ file }: { file: File | null; quiet?: boolean }) => {
      if (!file) return api.api.me.avatar.$delete().then((r) => unwrap<Me>(r));
      const body = new FormData();
      body.set("file", file);
      return apiFetch("/api/me/avatar", { method: "POST", body }).then((r) => unwrap<Me>(r));
    },
    onSuccess: async () => {
      await authClient.getSession({ query: { disableCookieCache: true } });
      authClient.$store.notify("$sessionSignal");
      // A first read of /api/me still on its way would otherwise be reused, and it predates the image.
      await qc.cancelQueries({ queryKey: ["me"], exact: true });
      await Promise.all([qc.invalidateQueries({ queryKey: ["me"] }), qc.invalidateQueries({ queryKey: ["groups"] }), qc.invalidateQueries({ queryKey: ["project"] }), qc.invalidateQueries({ queryKey: ["activity"] }), qc.invalidateQueries({ queryKey: ["item"] })]);
    },
  });
  // `quiet`: the caller shows a refusal beside its own form
  // gcTime 0: the answer holds the secret, which shouldn't stay in the cache once nobody shows it.
  const createToken = useMutation({ mutationFn: ({ quiet: _quiet, ...json }: CreateTokenInput & { quiet?: boolean }) => api.api.me.tokens.$post({ json }).then((r) => unwrap<ApiToken & { secret: string }>(r)), gcTime: 0, onSettled: () => void qc.invalidateQueries({ queryKey: ["me", "tokens"] }) });
  const revokeToken = useMutation({ mutationFn: (vars: { id: string }) => api.api.me.tokens[":id"].$delete({ param: vars }).then((r) => unwrap<void>(r)), onSettled: () => void qc.invalidateQueries({ queryKey: ["me", "tokens"] }) });
  /** A new feed link; the old one stops at once, so the answer replaces the cached link. `quiet`: the caller shows a failure itself. */
  const resetCalendarFeed = useMutation({ mutationFn: (_: { quiet?: boolean }) => api.api.me["calendar-feed"].reset.$post().then((r) => unwrap<CalendarFeed>(r)), onSuccess: (feed) => qc.setQueryData(["me", "calendar-feed"], feed) });
  // A change of sign-in address: the server keeps it until the emailed link is opened (`pendingEmail` on /api/me).
  const refreshMe = () => qc.invalidateQueries({ queryKey: ["me"] });
  const requestEmailChange = useMutation({ mutationFn: (vars: { email: string; quiet?: boolean }) => api.api.me["email-change"].$post({ json: { email: vars.email } }).then((r) => unwrap<{ pendingEmail: string }>(r)), onSuccess: refreshMe });
  const resendEmailChange = useMutation({ mutationFn: (_vars: { quiet?: boolean }) => api.api.me["email-change"].resend.$post().then((r) => unwrap<{ pendingEmail: string }>(r)), onSuccess: refreshMe });
  const cancelEmailChange = useMutation({ mutationFn: (_vars: { quiet?: boolean }) => api.api.me["email-change"].$delete().then((r) => unwrap<void>(r)), onSettled: refreshMe });
  return { updateMe, updateAvatar, createToken, revokeToken, resetCalendarFeed, requestEmailChange, resendEmailChange, cancelEmailChange };
}
