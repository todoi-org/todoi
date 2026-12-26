// Where the app sends people for help: the guide in this repository (docs/guide/), read on GitHub.

export const REPO_URL = "https://github.com/todoi-org/todoi";
/** The guide's index (docs/guide/README.md) */
export const DOCS_URL = `${REPO_URL}/tree/main/docs/guide`;
export const docsUrl = (page: string, section?: string) => `${REPO_URL}/blob/main/docs/guide/${page}.md${section ? `#${section}` : ""}`;
