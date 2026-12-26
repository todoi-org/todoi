// LinkMark — where a linked file lives, as its service's own mark: Google Drive's and Dropbox's as their owners draw
// them (never recoloured or cropped: their brand rules), a blue cloud for OneDrive and SharePoint, a globe for any other
// address. Decorative: the row and the panel say the service in words beside it.
import type { LinkSource } from "../../../shared/attachmentLinks";
import { Icon } from "../core/Icon";

const DRIVE: ReadonlyArray<readonly [token: string, d: string]> = [
  ["blue-dark", "m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8h-27.5c0 1.55.4 3.1 1.2 4.5z"],
  ["green", "m43.65 25-13.75-23.8c-1.35.8-2.5 1.9-3.3 3.3l-25.4 44a9.06 9.06 0 0 0 -1.2 4.5h27.5z"],
  ["red", "m73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5h-27.502l5.852 11.5z"],
  ["green-dark", "m43.65 25 13.75-23.8c-1.35-.8-2.9-1.2-4.5-1.2h-18.5c-1.6 0-3.15.45-4.5 1.2z"],
  ["blue", "m59.8 53h-32.3l-13.75 23.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z"],
  ["yellow", "m73.4 26.5-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3l-13.75 23.8 16.15 28h27.45c0-1.55-.4-3.1-1.2-4.5z"],
];
const DROPBOX = "M6 1.807 0 5.629l6 3.822 6.001-3.822zM18 1.807l-6 3.822 6 3.822 6-3.822zM0 13.274l6 3.822 6.001-3.822L6 9.452zM18 9.452l-6 3.822 6 3.822 6-3.822zM6 18.371l6.001 3.822 6-3.822-6-3.822z";
const CLOUD = "M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z";

export function LinkMark({ source, size = 20 }: { source: LinkSource; size?: number }) {
  if (source === "web") return <Icon name="globe" size={size} />;
  return (
    <svg className="td-link-mark" width={size} height={size} viewBox={source === "drive" ? "0 -4.65 87.3 87.3" : "0 0 24 24"} aria-hidden focusable="false">
      {source === "drive" ? DRIVE.map(([token, d]) => <path key={token} d={d} style={{ fill: `var(--brand-drive-${token})` }} />) : <path d={source === "dropbox" ? DROPBOX : CLOUD} style={{ fill: `var(--brand-${source})` }} />}
    </svg>
  );
}
