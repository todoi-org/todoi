// The app's limits on text, in one place: the API's request schemas use them, and so does the project document's
// check (projectDoc/model.ts), so a file can't put into todoi what the app itself would refuse.
export const LIMITS = {
  /** A Project's, List's or Project group's name */
  name: 120,
  /** An Item's title, after trimming */
  title: 5000,
  /** An attachment's name or caption */
  caption: 500,
  description: 100_000,
  /** A Label's name */
  label: 60,
  labelsPerItem: 50,
  comment: 20_000,
} as const;
