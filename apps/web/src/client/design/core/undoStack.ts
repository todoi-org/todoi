// Shared undo entry contract. The session stack is owned by app/feedback.ts.

export interface UndoEntry {
  /** The outcome as the toast worded it: 'Moved “Campaign proposal” to Ongoing' */
  message: string;
  /** Puts the state back to the snapshot taken before the outcome */
  restore: () => void | Promise<unknown>;
  /** When it was made, among all changes: the history is in that order (data/itemChange.ts) */
  at: number;
  /** The Item it changed, if it was one */
  item?: unknown;
}

export const UNDO_DEPTH = 10;

/** 'Undid: moved “Campaign proposal” to Ongoing' — the confirmation message for the toast after an undo. */
export function undoneMessage(entry: Omit<UndoEntry, "at">, result?: unknown): string {
  const m = entry.message;
  const fields = result && typeof result === "object" && "revertedFields" in result ? result.revertedFields : null;
  const later = Array.isArray(fields) && fields.length ? ` — also reverted later edits to ${fields.join(", ")}` : "";
  const kept = result && typeof result === "object" && "kept" in result && Array.isArray(result.kept) ? result.kept : [];
  if (kept.length) return `Undo finished. ${kept.join(" ")}${later}`;
  // An acronym keeps its capitals: "Undid: CSV import…", not "cSV import…".
  const first = /^[A-Z]{2}/.test(m) ? m.charAt(0) : m.charAt(0).toLowerCase();
  return "Undid: " + first + m.slice(1) + later;
}
