import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { sentence, softBreaks, titleText } from "./text";

const html = (s: string) => renderToStaticMarkup(<>{softBreaks(s)}</>);

describe("softBreaks", () => {
  it("leaves ordinary text alone", () => {
    expect(softBreaks("Write the order confirmation email")).toBe("Write the order confirmation email");
    expect(softBreaks("see a/b.md")).toBe("see a/b.md");
  });
  it("breaks a long path after its separators and before an extension", () => {
    expect(html("read (docs/feature_development/2026-12-01-board-pages.md#outcome) now")).toBe("read (docs/<wbr/>feature_<wbr/>development/<wbr/>2026-12-01-board-pages<wbr/>.md#<wbr/>outcome) now");
  });
  it("breaks a link after slashes and query separators, and before the domain's dots", () => {
    expect(html("https://staging.example.com/p/7SpN?v=board&x=1")).toBe("https://<wbr/>staging<wbr/>.example<wbr/>.com/<wbr/>p/<wbr/>7SpN?<wbr/>v=<wbr/>board&amp;<wbr/>x=<wbr/>1");
  });
  it("adds no hint after a trailing separator", () => {
    expect(html("averyveryverylongwordwithoutbreaks/")).toBe("averyveryverylongwordwithoutbreaks/");
  });
});

describe("titleText", () => {
  const t = (s: string, o?: { links?: boolean }) => renderToStaticMarkup(<>{titleText(s, o)}</>);
  it("draws `code` as inline code and a web link as its text, opening in a new tab", () => {
    expect(t("Move `site/` to the [new host](https://example.com/docs)")).toBe('Move <code class="td-title-code">site/</code> to the <a class="td-title-link" href="https://example.com/docs" target="_blank" rel="noopener noreferrer">new host</a>');
  });
  it("shows a relative link's text only, and no link at all inside a button", () => {
    expect(t("Read the [outcome](docs/outcome.md)")).toBe("Read the outcome");
    expect(t("See [it](https://example.com)", { links: false })).toBe("See it");
  });
  it("keeps brackets that belong to the address, and a closing one after the link", () => {
    expect(t("See [Foo](https://en.wikipedia.org/wiki/Foo_(bar))")).toBe('See <a class="td-title-link" href="https://en.wikipedia.org/wiki/Foo_(bar)" target="_blank" rel="noopener noreferrer">Foo</a>');
    expect(t("(see [docs](https://example.com/docs))")).toBe('(see <a class="td-title-link" href="https://example.com/docs" target="_blank" rel="noopener noreferrer">docs</a>)');
  });
  it("leaves a title without marks, and a lone backtick, as written", () => {
    expect(t("Plain title")).toBe("Plain title");
    expect(t("It's 5` long")).toBe("It&#x27;s 5` long");
  });
});

describe("sentence", () => {
  it("ends a line with a full stop unless it has its own", () => {
    expect(sentence("Todoi has two levels: Items and Subitems")).toBe("Todoi has two levels: Items and Subitems.");
    expect(sentence("It moved. Now it's done.")).toBe("It moved. Now it's done.");
    expect(sentence("Is this right?")).toBe("Is this right?");
    expect(sentence("Fields kept: ")).toBe("Fields kept: ");
  });
});
