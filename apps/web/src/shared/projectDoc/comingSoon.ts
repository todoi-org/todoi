// The todoi project file's formats that aren't offered yet. JSON is on; YAML's codec, schema and screens exist too, but
// wait for their own test by hand. Export and Import leave a format on this list out. Embridge Markdown is always
// active. Each format switches on alone: remove it from this list. Import's source, extensions, sample and reader, and
// the Settings help, follow TODOI_FILE_FORMATS.
const COMING_SOON_FORMATS: readonly string[] = ["yaml"];

/** Whether a file format ("embridge" | "json" | "yaml") is still unavailable. */
export const isComingSoon = (format: string | null | undefined): boolean => !!format && COMING_SOON_FORMATS.includes(format);

/** The todoi project file's formats that are switched on, JSON first. */
export const TODOI_FILE_FORMATS: ReadonlyArray<"json" | "yaml"> = (["json", "yaml"] as const).filter((f) => !isComingSoon(f));

/** Words joined as the app's copy does: "a", "a or b", "a, b or c" (no comma before the last word). */
export const orList = (words: readonly string[], last: "or" | "and" = "or"): string => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} ${last} ${words.at(-1)}`);
