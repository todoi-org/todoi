const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Where `query` matches in `text`: the whole query, else the earliest query word that starts a word (the server matches word by word). */
export function findMatch(text: string, query: string): { at: number; length: number } | null {
  const low = text.toLowerCase(), q = query.trim().toLowerCase();
  if (!q) return null;
  const whole = low.indexOf(q);
  if (whole >= 0) return { at: whole, length: q.length };
  let best: { at: number; length: number } | null = null;
  for (const w of q.split(/\s+/)) {
    const m = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(w)}`, "u").exec(low);
    const at = m ? m.index + m[1]!.length : -1;
    if (at >= 0 && (!best || at < best.at)) best = { at, length: w.length };
  }
  return best;
}
