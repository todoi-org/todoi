import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { renderMarkdown } from "./Markdown";

const raw = (src: string, o?: Parameters<typeof renderMarkdown>[1]) => renderToStaticMarkup(<>{renderMarkdown(src, o)}</>);
// dir="auto" is rendering only (each block takes its own direction): the expectations below leave it out.
const html = (src: string, o?: Parameters<typeof renderMarkdown>[1]) => raw(src, o).replaceAll(' dir="auto"', "");

describe("renderMarkdown", () => {
  it("lets every text block take its own direction", () => {
    expect(raw("# T\n\nمرحبا\n\n- a\n\n> q")).toBe('<h1 dir="auto">T</h1><p dir="auto">مرحبا</p><ul dir="auto"><li>a</li></ul><blockquote dir="auto">q</blockquote>');
  });
  it("renders headings, paragraphs and line breaks", () => {
    expect(html("# Title\n\nOne\ntwo")).toBe("<h1>Title</h1><p>One<br/>two</p>");
    expect(html("### Small")).toBe("<h3>Small</h3>");
    expect(html("#### Not a heading")).toBe("<p>#### Not a heading</p>");
  });
  it("renders bullet, numbered and task lists", () => {
    expect(html("- a\n- b")).toBe("<ul><li>a</li><li>b</li></ul>");
    expect(html("1. a\n2) b")).toBe("<ol><li>a</li><li>b</li></ol>");
    const task = html("- [ ] open\n- [x] done");
    expect(task).toContain('class="td-markdown-task"');
    expect(task).toContain('data-on="false"');
    expect(task).toContain('class="td-markdown-task-done"');
  });
  it("renders quotes and fenced code without touching inline syntax inside the fence", () => {
    expect(html("> a\n> b")).toBe("<blockquote>a b</blockquote>");
    expect(html("```\n**raw**\n```")).toBe("<pre><code>**raw**</code></pre>");
  });
  it("renders the inline subset", () => {
    expect(html("**b** *i* _i_ ~~s~~ `c`")).toBe("<p><strong>b</strong> <em>i</em> <em>i</em> <del>s</del> <code>c</code></p>");
    expect(html("[Todoi](https://example.com) and https://x.y/z")).toBe(
      '<p><a href="https://example.com" target="_blank" rel="noopener noreferrer">Todoi</a> and <a href="https://x.y/z" target="_blank" rel="noopener noreferrer">x.y/z</a></p>',
    );
  });
  it("leaves trailing punctuation out of bare URLs unless a ) closes one inside", () => {
    const a = (href: string, text: string) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${text}</a>`;
    expect(html("see https://x.y/z.")).toBe(`<p>see ${a("https://x.y/z", "x.y/z")}.</p>`);
    expect(html("(see https://x.y/z?q=1)!")).toBe(`<p>(see ${a("https://x.y/z?q=1", "x.y/z?q=1")})!</p>`);
    expect(html("https://en.wikipedia.org/wiki/Bell_(helicopter), or")).toBe(`<p>${a("https://en.wikipedia.org/wiki/Bell_(helicopter)", "en.wikipedia.org/wiki/Bell_(helicopter)")}, or</p>`);
  });
  it("ends a bare URL at a >, so <https://…> links to the address alone", () => {
    const a = (href: string, text: string) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${text}</a>`;
    expect(html("<https://todoi.org> and <https://todoi.org/docs?a=1>.")).toBe(`<p>&lt;${a("https://todoi.org", "todoi.org")}&gt; and &lt;${a("https://todoi.org/docs?a=1", "todoi.org/docs?a=1")}&gt;.</p>`);
  });
  it("links web, mail and phone addresses and paths of this site; any other scheme stays text", () => {
    const a = (href: string, text: string) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${text}</a>`;
    expect(html("[a](https://todoi.org) [b](HTTP://todoi.org) [c](mailto:info@todoi.org) [d](tel:+3225550100) [e](/docs) [f](#top) [g](docs/agents)")).toBe(
      `<p>${a("https://todoi.org", "a")} ${a("HTTP://todoi.org", "b")} ${a("mailto:info@todoi.org", "c")} ${a("tel:+3225550100", "d")} ${a("/docs", "e")} ${a("#top", "f")} ${a("docs/agents", "g")}</p>`,
    );
    for (const address of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "\u0001javascript:alert(1)", "data:text/html,x", "vbscript:x", "file:///etc/hosts", "blob:x"]) {
      const out = html(`[click](${address})`);
      expect(out).not.toContain("<a");
      expect(out).toContain("[click](");
    }
  });
  it("highlights only known mentions and marks item keys", () => {
    const members = [{ name: "Todoi", nickname: "todoi" }];
    expect(html("hi @todoi and @nobody", { members })).toBe('<p>hi <span class="td-markdown-mention">@todoi</span> and @nobody</p>');
    expect(html("see MP-112 now")).toBe('<p>see <span class="td-markdown-key">MP-112</span> now</p>');
    expect(html("see MP-112 now", { onOpenKey: () => {} })).toContain('role="link"');
  });
  it("never emits raw HTML", () => {
    expect(html("<img src=x onerror=alert(1)>")).toBe("<p>&lt;img src=x onerror=alert(1)&gt;</p>");
  });
});
