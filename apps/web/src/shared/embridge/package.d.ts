// The reference parser ships as CommonJS without types; this is the part of its public surface (src/index.js) todoi uses.
declare module "embridge" {
  export function parseEmbridge(markdown: string, options?: { mode?: "marker" | "blank-lines" }): import("./types").EmbridgeDocument;
}
// The v0.2.2 reference parser (npm `embridge@0.2.2`), for files that declare an older version (versions.ts). Its tree
// has no `attachment` on items; versions.ts adds it.
declare module "embridge-v0.2.2" {
  export function parseEmbridge(markdown: string, options?: { mode?: "marker" | "blank-lines" }): import("./types").EmbridgeDocumentV022;
}
