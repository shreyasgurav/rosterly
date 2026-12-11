import { addDays } from "./dates";
import { entryKey, type Context, type EntryMap } from "./context";
import type { ISODate } from "./types";

/**
 * Working days in a row immediately before `date`. Walks backwards through the
 * month and, at the month start, adds the streak carried in from the previous
 * month's roster (0 when there is no previous roster).
 */
export function streakBefore(ctx: Context, entries: EntryMap, employeeId: string, date: ISODate): number {
  let n = 0;
  let d = addDays(date, -1);
  while (ctx.daySet.has(d)) {
    if (entries.get(entryKey(employeeId, d))?.state !== "WORKING") return n;
    n++;
    d = addDays(d, -1);
  }
  return n + ctx.carryStreak(employeeId);
}

/** Working days in a row starting the day after `date`, inside the month. */
export function streakAfter(ctx: Context, entries: EntryMap, employeeId: string, date: ISODate): number {
  let n = 0;
  let d = addDays(date, 1);
  while (ctx.daySet.has(d)) {
    if (entries.get(entryKey(employeeId, d))?.state !== "WORKING") return n;
    n++;
    d = addDays(d, 1);
  }
  return n;
}

export interface Streak {
  start: ISODate;
  end: ISODate;
  length: number;
}

/** All runs of consecutive working days for a person in the month (carry-in included). */
export function workStreaks(ctx: Context, entries: EntryMap, employeeId: string): Streak[] {
  const out: Streak[] = [];
  let start: ISODate | null = null;
  let len = 0;
  for (const d of ctx.days) {
    const working = entries.get(entryKey(employeeId, d))?.state === "WORKING";
    if (working) {
      if (start === null) {
        start = d;
        len = d === ctx.days[0] ? ctx.carryStreak(employeeId) : 0;
      }
      len++;
    } else if (start !== null) {
      out.push({ start, end: addDays(d, -1), length: len });
      start = null;
    }
  }
  if (start !== null) out.push({ start, end: ctx.days[ctx.days.length - 1], length: len });
  return out;
}
