import { describe, expect, it } from "vitest";

import { blockedName, executableBytes, fileLimitMessage, previewType, showsAsImage, SNIFF_BYTES, svgImage } from "./uploads";

const bytes = (...b: number[]) => new Uint8Array([...b, ...Array(16).fill(0)].slice(0, 16));

describe("what counts as an image", () => {
  it("goes by the file's first bytes: PNG, JPEG, GIF and WebP", () => {
    expect(previewType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe("image/png");
    expect(previewType(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg");
    expect(previewType(bytes(0x47, 0x49, 0x46, 0x38, 0x39, 0x61))).toBe("image/gif");
    expect(previewType(bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50))).toBe("image/webp");
  });
  it("is null for anything else, whatever the file is called", () => {
    expect(previewType(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull();
    expect(previewType(new TextEncoder().encode("%PDF-1.7"))).toBeNull();
    expect(previewType(new Uint8Array())).toBeNull();
  });
});

describe("what counts as an SVG", () => {
  const text = (s: string) => new TextEncoder().encode(s);
  const svg = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 10'><path d='M0 0h10v10z'/></svg>";

  it("is a file whose first element is <svg>, after what an editor writes before it", () => {
    for (const source of [
      svg,
      "<svg>",
      "<svg/>",
      "  \r\n\t<svg\n  width='10'>",
      `﻿${svg}`,
      `<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n${svg}`,
      `<?xml version="1.0"?><!-- Generator: Adobe Illustrator 27.0.0, SVG Export Plug-In . SVG Version: 6.00 Build 0)  -->\n${svg}`,
      `<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">${svg}`,
      // Illustrator's internal subset, with ">" inside it and inside a quoted value
      `<?xml version="1.0"?><!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x.dtd" [\n <!ENTITY ns_flows "http://ns.adobe.com/Flows/1.0/">\n <!ENTITY ns_x "a>b">\n]>\n<!-- note -->\n${svg}`,
      `<?xml-stylesheet href="style.css"?>${svg}`,
      `<!-- an <svg> mention in a comment --><svg viewBox="0 0 1 1"></svg>`,
    ])
      expect(svgImage(text(source)), source).toBe(true);
  });

  it("is not anything else, nor an SVG kept inside another document", () => {
    for (const source of ["", "svg", "<svgx/>", "<svg:svg xmlns:svg='http://www.w3.org/2000/svg'/>", "<html><svg></svg></html>", "<!-- never closed <svg>", "<?xml version='1.0'", "<!DOCTYPE svg [ <!ENTITY a 'b'> <svg>", "%PDF-1.7 <svg>", `<p>${svg}</p>`])
      expect(svgImage(text(source)), source).toBe(false);
    expect(svgImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(false);
  });

  it("is told from the first SNIFF_BYTES: a root further in is a file", () => {
    expect(svgImage(text(`<!--${" ".repeat(SNIFF_BYTES - 100)}-->${svg}`))).toBe(true);
    expect(svgImage(text(`<!--${" ".repeat(SNIFF_BYTES)}-->${svg}`))).toBe(false);
  });

  it("shows as an image, as the rasters todoi serves do", () => {
    expect(showsAsImage(text(svg))).toBe(true);
    expect(showsAsImage(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe(true);
    expect(showsAsImage(text("%PDF-1.7"))).toBe(false);
  });
});

describe("a file over the limit", () => {
  it("says the limit and whose it is, without the file's name", () => {
    expect(fileLimitMessage("guest")).toBe("Larger than 2 MB, the most a file can be in a guest workspace.");
    expect(fileLimitMessage("account")).toBe("Larger than 10 MB, the most a file can be.");
    expect(fileLimitMessage()).toBe("Larger than 10 MB, the most a file can be.");
  });
});

describe("apps, installers and scripts", () => {
  it("goes by the extension, whatever its case, and as Windows reads trailing dots and spaces", () => {
    for (const name of ["setup.exe", "SETUP.EXE", "invoice.pdf.exe", "run.bat", "x.ps1", "a.vbs", "tool.msi", "App.dmg", "app.pkg", "lib.dll", "link.lnk", "a.js", "site.url", "tweak.reg", "Run.desktop", "setup.exe.", "setup.exe . ", ".exe"])
      expect(blockedName(name), name).toBe(true);
  });
  it("leaves documents, images, archives and source files alone", () => {
    for (const name of ["report.pdf", "photo.JPG", "notes.txt", "exe", "data.zip", "deploy.sh", "main.py", "index.ts", "page.html", "setup.exe.txt", "my.exe file.docx", ""])
      expect(blockedName(name), name).toBe(false);
  });

  const pe = (offset: number) => {
    const b = new Uint8Array(offset + 8);
    b.set([0x4d, 0x5a]);
    b[0x3c] = offset & 0xff;
    b[0x3d] = offset >> 8;
    b.set([0x50, 0x45, 0, 0], offset);
    return b;
  };
  it("recognizes Windows, Linux and macOS programs by their bytes", () => {
    expect(executableBytes(pe(0x80))).toBe(true);
    expect(executableBytes(pe(0x400))).toBe(true);
    expect(executableBytes(bytes(0x7f, 0x45, 0x4c, 0x46, 2, 1))).toBe(true);
    expect(executableBytes(bytes(0xcf, 0xfa, 0xed, 0xfe))).toBe(true);
    expect(executableBytes(bytes(0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 2))).toBe(true);
  });
  it("doesn't take text that starts with MZ, or an MZ header without a PE one, for a program", () => {
    expect(executableBytes(new TextEncoder().encode("MZ is how this note begins, and it goes on for a while longer than sixty-four bytes."))).toBe(false);
    const noPe = pe(0x80);
    noPe[0x80] = 0;
    expect(executableBytes(noPe)).toBe(false);
    expect(executableBytes(bytes(0x4d, 0x5a))).toBe(false);
    // A Java class shares the universal binary's signature; its version (here 0.52) tells it apart.
    expect(executableBytes(bytes(0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 52))).toBe(false);
    expect(executableBytes(new Uint8Array())).toBe(false);
  });
});
