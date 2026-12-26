import { describe, expect, it } from "vitest";

import { fromJson } from "./json";
import { decodeUtf8 } from "./strict";

// JSONTestSuite at 1ef36fa01286573e846ac449e8683f8833c5b26a:
// https://github.com/nst/JSONTestSuite/tree/1ef36fa01286573e846ac449e8683f8833c5b26a/test_parsing
describe("strict JSONTestSuite cases", () => {
  it("reports y_object_duplicated_key even though native JSON accepts it", () => {
    expect(() => fromJson('{"a":"b","a":"c"}')).toThrow(/“a” appears twice/);
  });
  it("refuses n_object_with_trailing_garbage", () => {
    expect(() => fromJson('{"a":"b"}#')).toThrow(/Not valid JSON/);
  });
  it("refuses n_string_invalid_utf8_after_escape as JSON", () => {
    const bytes = Buffer.from("WyJc77+9Il0=", "base64"); // U+FFFD after backslash; the UTF-8 itself is well formed.
    expect(() => fromJson(decodeUtf8(bytes))).toThrow(/Not valid JSON/);
  });
  it("refuses a raw invalid UTF-8 byte in an array before parsing", () => {
    expect(() => decodeUtf8(Uint8Array.of(0x5b, 0xff, 0x5d))).toThrow(/isn't UTF-8/);
  });
  it("refuses the unpaired surrogate in i_object_key_lone_2nd_surrogate as a custom field name", () => {
    const source = '{"format":"todoi.project","version":1,"lists":[{"name":"L","items":[{"title":"A","fields":{"\\uDFAA":"0"}}]}]}';
    expect(() => fromJson(source)).toThrow(/half of a character/);
  });
  it("refuses n_structure_100000_opening_arrays and a balanced version of it", () => {
    const open = "[".repeat(100_000);
    expect(() => fromJson(open)).toThrow(/Not valid JSON/);
    expect(() => fromJson(`${open}${"]".repeat(100_000)}`)).toThrow(/nests more than 32 levels deep/);
  });
});
