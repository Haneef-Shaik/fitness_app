// The calendar arithmetic of DateField. Dates are stable local dates (YYYY-MM-DD), so they compare as text and no time zone
// is involved. Months are 1 to 12.

export const YEARS_PER_PAGE = 20;
const pad = (value: number, width: number) => String(value).padStart(width, '0');

export const isoDate = (year: number, month: number, day: number): string =>
  `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;

export const daysInMonth = (year: number, month: number): number =>
  new Date(Date.UTC(year, month, 0)).getUTCDate();

/** The page of years that holds `year`. */
export function yearPage(year: number): readonly number[] {
  const first = Math.floor(year / YEARS_PER_PAGE) * YEARS_PER_PAGE;
  return Array.from({ length: YEARS_PER_PAGE }, (_, index) => first + index);
}

/** The days of a month in whole weeks from Monday (the product week, PRD 4.2); null is a blank before the 1st or after the end. */
export function monthCells(year: number, month: number): readonly (number | null)[] {
  const before = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const days = daysInMonth(year, month);
  const cells = Math.ceil((before + days) / 7) * 7;
  return Array.from({ length: cells }, (_, index) => {
    const day = index - before + 1;
    return day >= 1 && day <= days ? day : null;
  });
}

export function shiftMonth(year: number, month: number, by: 1 | -1) {
  const index = year * 12 + (month - 1) + by;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

export const dayAllowed = (y: number, m: number, d: number, min: string, max: string): boolean =>
  isoDate(y, m, d) >= min && isoDate(y, m, d) <= max;

export const monthAllowed = (y: number, m: number, min: string, max: string): boolean =>
  isoDate(y, m, daysInMonth(y, m)) >= min && isoDate(y, m, 1) <= max;

export const yearAllowed = (y: number, min: string, max: string): boolean =>
  isoDate(y, 12, 31) >= min && isoDate(y, 1, 1) <= max;

export const yearOf = (date: string): number => Number(date.slice(0, 4));
export const monthOf = (date: string): number => Number(date.slice(5, 7));
