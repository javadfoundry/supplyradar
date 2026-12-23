/** Spreadsheet formula injection (SECURITY.md §6): such a cell is text, never a formula. */
const FORMULA = /^[=+\-@\t\r]/;

export const escapeCell = (value: string) => (FORMULA.test(value) ? `'${value}` : value);
/** Undoes `escapeCell`, so an exported file imports back unchanged. */
export const unescapeCell = (value: string) =>
  value.startsWith("'") && FORMULA.test(value.slice(1)) ? value.slice(1) : value;
