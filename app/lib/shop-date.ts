/**
 * Dates in the admin panel (menu dates, food-offered dates) are stored
 * as UTC midnight of a calendar day, e.g. 2026-11-30T00:00:00.000Z.
 * These helpers work out "today" in the shop's own time zone.
 */

export const SHOP_TIME_ZONE = "Asia/Kolkata";

/** Today's date in the shop's time zone, as "YYYY-MM-DD". */
export function getShopTodayValue() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: SHOP_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** Today's date in the shop's time zone, as stored in the database. */
export function getShopToday() {
  return new Date(`${getShopTodayValue()}T00:00:00.000Z`);
}

/** Parse "YYYY-MM-DD" into the stored form, or null if invalid. */
export function parseDateValue(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    return null;
  }

  return date;
}
