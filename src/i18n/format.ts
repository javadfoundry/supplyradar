import { t } from "./index";

/** Dates are stored in UTC and shown in Jalali, Tehran time. Weeks start on Saturday. */
export const DISPLAY_TIME_ZONE = "Asia/Tehran";
/** 0 = Sunday … 6 = Saturday. */
export const WEEK_START_DAY = 6;

const numberFmt = new Intl.NumberFormat("fa-IR");
const dateFmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: DISPLAY_TIME_ZONE,
});
const dateTimeFmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: DISPLAY_TIME_ZONE,
});
const longDateFmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
  dateStyle: "full",
  timeZone: DISPLAY_TIME_ZONE,
});

export function formatNumber(n: number): string {
  return numberFmt.format(n);
}

export function formatDate(d: Date | string | number): string {
  return dateFmt.format(new Date(d));
}

export function formatDateTime(d: Date | string | number): string {
  return dateTimeFmt.format(new Date(d));
}

export function formatDateLong(d: Date | string | number): string {
  return longDateFmt.format(new Date(d));
}

export type MoneyDisplay = "rial" | "toman";

/**
 * Money is stored as integer Rial (ADR 010). Toman = Rial / 10 and is display-only.
 * Always labelled with the unit so the two are never ambiguous.
 */
export function formatMoney(rial: number | bigint, display: MoneyDisplay = "rial"): string {
  if (display === "toman") {
    const toman = typeof rial === "bigint" ? rial / 10n : Math.trunc(rial / 10);
    return `${numberFmt.format(toman)} ${t("money.toman")}`;
  }
  return `${numberFmt.format(rial)} ${t("money.rial")}`;
}
