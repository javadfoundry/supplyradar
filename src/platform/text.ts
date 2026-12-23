/** Persian text keys (DATABASE.md §6). Originals are never altered; `*_norm` columns hold these. */

/** Persian (U+06F0) and Arabic-Indic (U+0660) digits to ASCII. */
export function toAsciiDigits(value: string): string {
  return value.replace(/[۰-۹٠-٩]/g, (d) => String(d.charCodeAt(0) & 0xf));
}

export function normalizeName(value: string): string {
  return toAsciiDigits(value.normalize("NFKC"))
    .replace(/ي|ى/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "") // diacritics, tatweel
    .replace(/\u200C/g, " ") // ZWNJ
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}
