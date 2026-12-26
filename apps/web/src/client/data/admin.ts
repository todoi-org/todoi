// The operator console's data (/admin): an overview of todoi's health and the account list.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";

import { api, unwrap } from "./api";

export type AdminOverview = InferResponseType<typeof api.api.admin.overview.$get, 200>;
export type AdminAccount = InferResponseType<typeof api.api.admin.accounts.$get, 200>["accounts"][number];

export const useAdminOverview = () => useQuery({ queryKey: ["admin", "overview"], queryFn: ({ signal }) => api.api.admin.overview.$get(undefined, { init: { signal } }).then((r) => unwrap<AdminOverview>(r)), refetchInterval: 30_000 });
export type AdminOutbox = InferResponseType<typeof api.api.admin.emails.$get, 200>;
/** Emails written instead of sent while the server doesn't send (`reason`: no mail service set up, or development without EMAIL_SEND): the operator hands testers their links */
export const useAdminOutbox = () => useQuery({ queryKey: ["admin", "emails"], queryFn: ({ signal }) => api.api.admin.emails.$get(undefined, { init: { signal } }).then((r) => unwrap<AdminOutbox>(r)), refetchInterval: 30_000 });
/** `suspended`: only suspended accounts, most recently suspended first */
export const useAdminAccounts = (q: string, suspended = false) => useQuery({ queryKey: ["admin", "accounts", q, suspended], queryFn: ({ signal }) => api.api.admin.accounts.$get({ query: { q: q || undefined, suspended: suspended ? "true" : undefined } }, { init: { signal } }).then((r) => unwrap<{ accounts: AdminAccount[] }>(r)).then((r) => r.accounts) });

export function useAdminMutations() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["admin", "overview"] });
  const resolveError = useMutation({ mutationFn: (fingerprint: string) => api.api.admin.errors[":fingerprint"].resolve.$post({ param: { fingerprint } }).then((r) => unwrap<void>(r)), onSettled: refresh });
  const retryJob = useMutation({ mutationFn: (id: string) => api.api.admin.jobs[":id"].retry.$post({ param: { id } }).then((r) => unwrap<void>(r)), onSettled: refresh });
  const confirmEmail = useMutation({ mutationFn: (id: string) => api.api.admin.accounts[":id"]["confirm-email"].$post({ param: { id } }).then((r) => unwrap<void>(r)), onSettled: () => qc.invalidateQueries({ queryKey: ["admin"] }) });
  // Suspension (server/services/suspension.ts)
  const suspend = useMutation({ mutationFn: ({ id, reason }: { id: string; reason: string }) => api.api.admin.accounts[":id"].suspension.$post({ param: { id }, json: { reason } }).then((r) => unwrap<void>(r)), onSettled: () => qc.invalidateQueries({ queryKey: ["admin", "accounts"] }) });
  const lift = useMutation({ mutationFn: (id: string) => api.api.admin.accounts[":id"].suspension.$delete({ param: { id } }).then((r) => unwrap<void>(r)), onSettled: () => qc.invalidateQueries({ queryKey: ["admin", "accounts"] }) });
  return { resolveError, retryJob, confirmEmail, suspend, lift };
}

export type AdminR2 = NonNullable<InferResponseType<typeof api.api.admin.r2.$get, 200>["r2"]>;
/** Cloudflare R2 against this server's share (server/services/r2Watch.ts); null when it isn't set up */
export const useAdminR2 = () => useQuery({ queryKey: ["admin", "r2"], queryFn: ({ signal }) => api.api.admin.r2.$get(undefined, { init: { signal } }).then((r) => unwrap<{ r2: AdminR2 | null }>(r)).then((r) => r.r2), refetchInterval: 60_000 });
export function useAdminR2Mutations() {
  const qc = useQueryClient();
  const onSettled = () => qc.invalidateQueries({ queryKey: ["admin", "r2"] });
  const pause = useMutation({ mutationFn: (paused: boolean) => api.api.admin.r2.pause.$post({ json: { paused } }).then((r) => unwrap<void>(r)), onSettled });
  const acknowledge = useMutation({ mutationFn: (id: string) => api.api.admin.r2.alerts.acknowledge.$post({ json: { id } }).then((r) => unwrap<void>(r)), onSettled });
  return { pause, acknowledge };
}

export type AdminUsage = InferResponseType<typeof api.api.admin.usage.$get, 200>;
/** The accounts the daily usage watch flagged on its latest day (server/services/usageWatch.ts) */
export const useAdminUsage = () => useQuery({ queryKey: ["admin", "usage"], queryFn: ({ signal }) => api.api.admin.usage.$get(undefined, { init: { signal } }).then((r) => unwrap<AdminUsage>(r)), staleTime: 5 * 60_000 });
