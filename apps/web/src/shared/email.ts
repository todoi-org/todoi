// Email address checks both sides share: the browser's forms before the server's own.

/** Looks like a whole address ("name@company.com"): the forms' one check before the server's. */
export const validEmail = (v: string | null | undefined) => /^\S+@\S+\.\S+$/.test(String(v ?? "").trim());
