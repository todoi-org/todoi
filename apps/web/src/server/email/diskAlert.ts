// The disk watch's email (diskGuard.ts), one of the inbox emails (inbox.ts), sent to the operators (ADMIN_EMAILS) once a day while the
// server's disk is short of space. Pure: no environment, no I/O.
import type { Deployment } from "../../shared/deployment";
import { inboxEmail } from "./inbox";
import type { RenderedEmail } from "./templates";

export interface DiskAlertInput {
  day: string;
  free: number;
  total: number;
  /** New guests and large writes are being refused */
  stopped: boolean;
  /** The free share at which that starts */
  stopAt: number;
  environment: Deployment;
  appUrl: string;
}
const gb = (bytes: number) => `${(bytes / 1e9).toFixed(1)} GB`;

export function diskAlertEmail(d: DiskAlertInput): RenderedEmail {
  const share = Math.round((d.free / d.total) * 100);
  return inboxEmail({
    subject: `[Disk ${d.environment}] ${share}% free${d.stopped ? ", large writes refused" : ""}`,
    said: d.stopped
      ? "The server's disk is nearly full. Todoi refuses new guest workspaces and large writes until there is room again; smaller changes still save."
      : `The server's disk is filling up. Below ${Math.round(d.stopAt * 100)}% free, Todoi refuses new guest workspaces and large writes.`,
    facts: [
      ["Free", `${gb(d.free)} of ${gb(d.total)} (${share}%)`],
      ["Server", `${d.environment} (${d.appUrl})`],
      ["Day", d.day],
    ],
    lists: [{ title: "What to do", lines: ["Find what grew: the database's tables, Docker images and logs, backups", "A flood of guest workspaces shows in the users table (is_anonymous)"] }],
    json: d,
  });
}
