// Emails to the server's operators (short disk space, heavy use, the R2 allowance), not to a person with an
// account, so they are not among the account emails. Each is written to be read later by a person or an agent: what was
// said first, then every fact as a labelled line, then the same facts as JSON. Pure: no environment, no I/O.
import { escapeHtml, type RenderedEmail } from "./templates";

/** Names, titles and subjects are one line: no breaks smuggled into a header. */
export { oneLine } from "./templates";

export interface InboxEmailInput {
  subject: string;
  /** The message itself, before the facts (line breaks kept) */
  said: string;
  /** Label and value pairs, in reading order */
  facts: Array<[string, string]>;
  /** Lists after the facts (numbered; `dashes` in the text part); an empty one is left out */
  lists?: Array<{ title: string; lines: string[]; dashes?: boolean }>;
  /** Everything again, for an agent */
  json: unknown;
}

export function inboxEmail({ subject, said, facts, lists = [], json }: InboxEmailInput): RenderedEmail {
  const width = Math.max(...facts.map(([label]) => label.length)) + 1;
  const data = JSON.stringify(json, null, 2);
  const shown = lists.filter((l) => l.lines.length);

  const text = [
    said,
    `--\n${facts.map(([label, value]) => `${`${label}:`.padEnd(width + 1)}${value}`).join("\n")}`,
    ...shown.map((l) => `${l.title}:\n${l.lines.map((line, i) => `${l.dashes ? "-" : `${i + 1}.`} ${line}`).join("\n")}`),
    `JSON:\n${data}`,
  ].join("\n\n");

  const cell = `style="padding:2px 12px 2px 0;font:13px/20px Helvetica,Arial,sans-serif;color:#111111;vertical-align:top;"`;
  const list = (title: string, lines: string[]) =>
    `<p style="margin:16px 0 4px;font:bold 13px/20px Helvetica,Arial,sans-serif;color:#111111;">${title}</p><ol style="margin:0;padding-left:20px;font:13px/20px Helvetica,Arial,sans-serif;color:#111111;">${lines.map((l) => `<li>${escapeHtml(l)}</li>`).join("")}</ol>`;
  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:24px;background:#ffffff;">
<p style="margin:0 0 16px;font:16px/24px Helvetica,Arial,sans-serif;color:#111111;white-space:pre-wrap;">${escapeHtml(said)}</p>
<table role="presentation" cellpadding="0" cellspacing="0" border="0">${facts.map(([label, value]) => `<tr><td ${cell}><b>${escapeHtml(label)}</b></td><td ${cell}>${escapeHtml(value)}</td></tr>`).join("")}</table>
${shown.map((l) => list(l.title, l.lines)).join("")}
<p style="margin:16px 0 4px;font:bold 13px/20px Helvetica,Arial,sans-serif;color:#111111;">JSON</p>
<pre style="margin:0;padding:12px;background:#f3f3f1;font:12px/18px Menlo,Consolas,monospace;color:#111111;white-space:pre-wrap;word-break:break-word;">${escapeHtml(data)}</pre>
</body>
</html>
`;
  return { subject, html, text: `${text}\n` };
}
