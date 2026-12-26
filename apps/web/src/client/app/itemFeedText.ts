// An Activity line as the Item's own feed shows it. The server writes each line once, for the Project's
// Log, where it must say which Item it was about: "attached “sunset.jpg” to “Plan the photo shoot”". Inside that Item
// the title is the heading above, so the feed drops it: "attached “sunset.jpg”", "edited the description",
// "completed this Item". A rename names both titles on purpose and stays whole; a line naming an earlier title (written
// before a rename) is left as it was, since that title is news here.
import { quote } from "../design/core/text";

export function itemFeedText(text: string, title: string): string {
  const own = quote(title);
  if (text.startsWith("renamed ")) return text;
  if (text.startsWith("attached ")) return text.replace(` to ${own}`, "");
  if (/^(edited|removed) the description of /.test(text)) return text.replace(` of ${own}`, "");
  // "set the priority to High", "cleared the due date", "unassigned Robin"
  if (/^(set|cleared) the (priority|due date|Status) of /.test(text)) return text.replace(` of ${own}`, "");
  if (/^removed (the link “|\d+ links )/.test(text)) return text.replace(` from ${own}`, "");
  if (text.startsWith("unassigned ")) return text.replace(` from ${own}`, "");
  return text.replace(own, "this Item");
}
