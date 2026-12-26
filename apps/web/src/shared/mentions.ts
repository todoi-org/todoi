const characters = "[\\p{L}\\p{M}\\p{N}_.-]";
const start = "(?<![\\p{L}\\p{M}\\p{N}_@])@";

export const mentionPattern = start + characters + "+";
export const mentionDraft = new RegExp(start + "(" + characters + "*)$", "u");
export const normalizeMention = (handle: string) => handle.normalize("NFC").toLowerCase();

/** Prefer an exact handle before treating final punctuation as part of the surrounding sentence. */
export function matchingMention(handle: string, known: (handle: string) => boolean): string | null {
  if (known(normalizeMention(handle))) return handle;
  const shortened = handle.replace(/[.-]+$/, "");
  return shortened && known(normalizeMention(shortened)) ? shortened : null;
}
