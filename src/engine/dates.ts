import type { ISODate, Month, Weekday } from "./types";

/**
 * Calendar-date helpers. All maths is done in UTC on midnight timestamps and
 * converted straight back to "YYYY-MM-DD", so local time zones never matter.
 */

const DAY_MS = 86_400_000;

export const WEEKDAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export const WEEKDAY_LONG = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function toUTC(date: ISODate): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

export function fromUTC(ms: number): ISODate {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(date: ISODate, n: number): ISODate {
  return fromUTC(toUTC(date) + n * DAY_MS);
}

export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((toUTC(a) - toUTC(b)) / DAY_MS);
}

/** 0 = Monday ... 6 = Sunday. */
export function weekday(date: ISODate): Weekday {
  return ((new Date(toUTC(date)).getUTCDay() + 6) % 7) as Weekday;
}

export function monthOf(date: ISODate): Month {
  return date.slice(0, 7);
}

export function isValidMonth(month: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
}

export function daysOfMonth(month: Month): ISODate[] {
  const [y, m] = month.split("-").map(Number);
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const out: ISODate[] = [];
  for (let d = 1; d <= count; d++) out.push(`${month}-${String(d).padStart(2, "0")}`);
  return out;
}

export function shiftMonth(month: Month, delta: number): Month {
  const [y, m] = month.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return dt.toISOString().slice(0, 7);
}

export function dateRange(start: ISODate, end: ISODate): ISODate[] {
  const out: ISODate[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

export function mondayOf(date: ISODate): ISODate {
  return addDays(date, -weekday(date));
}

export interface WeekSlice {
  /** Monday of the calendar week. */
  key: ISODate;
  /** The days of this week that fall inside the month. */
  days: ISODate[];
  /** True when the whole Mon to Sun week is inside the month. */
  full: boolean;
}

/** Calendar weeks (Mon to Sun) that touch the month, clipped to the month. */
export function weeksOfMonth(month: Month): WeekSlice[] {
  const days = daysOfMonth(month);
  const map = new Map<ISODate, ISODate[]>();
  for (const d of days) {
    const k = mondayOf(d);
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(d);
  }
  return [...map.entries()].map(([key, ds]) => ({ key, days: ds, full: ds.length === 7 }));
}

export function formatDay(date: ISODate): string {
  const [, m, d] = date.split("-").map(Number);
  return `${WEEKDAY_SHORT[weekday(date)]} ${d} ${MONTH_SHORT[m - 1]}`;
}

export function formatMonth(month: Month): string {
  const [y, m] = month.split("-").map(Number);
  return `${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][m - 1]} ${y}`;
}

/** "12 Jan" or "12 to 14 Jan" for a sorted list of dates. */
export function formatDateList(dates: ISODate[]): string {
  if (dates.length === 0) return "";
  const parts: string[] = [];
  let start = dates[0];
  let prev = dates[0];
  const flush = () => {
    const [, sm, sd] = start.split("-").map(Number);
    const [, , pd] = prev.split("-").map(Number);
    parts.push(start === prev ? `${sd} ${MONTH_SHORT[sm - 1]}` : `${sd} to ${pd} ${MONTH_SHORT[sm - 1]}`);
  };
  for (const d of dates.slice(1)) {
    if (diffDays(d, prev) === 1 && monthOf(d) === monthOf(prev)) {
      prev = d;
      continue;
    }
    flush();
    start = d;
    prev = d;
  }
  flush();
  return parts.join(", ");
}
