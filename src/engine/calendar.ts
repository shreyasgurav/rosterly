import { weekday } from "./dates";
import type { DayRule, ISODate, Process } from "./types";

/**
 * Operating calendars.
 *
 * The client's three patterns are presets of two fields on Process
 * (operatingWeekdays + operatesOnHolidays). Anything else is CUSTOM, so a new
 * client pattern never needs a code change.
 */

export type CalendarPreset = "ALL_DAYS" | "NO_HOLIDAYS" | "MON_SAT" | "CUSTOM";

export const CALENDAR_PRESETS: Record<
  Exclude<CalendarPreset, "CUSTOM">,
  { label: string; short: string; operatingWeekdays: number[]; operatesOnHolidays: boolean }
> = {
  ALL_DAYS: {
    label: "All 365 days (Sundays and public holidays included)",
    short: "365 days",
    operatingWeekdays: [0, 1, 2, 3, 4, 5, 6],
    operatesOnHolidays: true,
  },
  NO_HOLIDAYS: {
    label: "Every day except public holidays",
    short: "Daily, holidays off",
    operatingWeekdays: [0, 1, 2, 3, 4, 5, 6],
    operatesOnHolidays: false,
  },
  MON_SAT: {
    label: "Sundays and public holidays off",
    short: "Mon to Sat",
    operatingWeekdays: [0, 1, 2, 3, 4, 5],
    operatesOnHolidays: false,
  },
};

export function detectPreset(p: Pick<Process, "operatingWeekdays" | "operatesOnHolidays">): CalendarPreset {
  const days = [...p.operatingWeekdays].sort().join(",");
  for (const [key, preset] of Object.entries(CALENDAR_PRESETS)) {
    if (preset.operatingWeekdays.join(",") === days && preset.operatesOnHolidays === p.operatesOnHolidays) {
      return key as CalendarPreset;
    }
  }
  return "CUSTOM";
}

export function calendarLabel(p: Pick<Process, "operatingWeekdays" | "operatesOnHolidays">): string {
  const preset = detectPreset(p);
  if (preset !== "CUSTOM") return CALENDAR_PRESETS[preset].short;
  const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const sorted = [...p.operatingWeekdays].sort();
  const contiguous = sorted.length > 2 && sorted.every((d, i) => i === 0 || d === sorted[i - 1] + 1);
  const days = contiguous ? `${names[sorted[0]]} to ${names[sorted[sorted.length - 1]]}` : sorted.map((d) => names[d]).join(", ");
  return `${days}${p.operatesOnHolidays ? " + holidays" : ", holidays off"}`;
}

export type RequirementReason = "OPERATES" | "WEEKDAY_CLOSED" | "HOLIDAY_CLOSED" | "OVERRIDE";

export interface Requirement {
  operates: boolean;
  minStaff: number;
  reason: RequirementReason;
  note?: string;
}

/**
 * What a process needs on a date. Order of precedence:
 * 1. A date-specific rule (sale day, one-off closure) wins.
 * 2. Public holiday, if the process closes on holidays.
 * 3. The weekday pattern.
 */
export function requirement(
  process: Process,
  date: ISODate,
  holidays: Map<ISODate, string>,
  rule?: DayRule,
): Requirement {
  const isHoliday = holidays.has(date);
  let operates = process.operatingWeekdays.includes(weekday(date));
  let reason: RequirementReason = operates ? "OPERATES" : "WEEKDAY_CLOSED";
  if (operates && isHoliday && !process.operatesOnHolidays) {
    operates = false;
    reason = "HOLIDAY_CLOSED";
  }
  let minStaff = process.minStaff;
  if (rule) {
    if (rule.operates !== null && rule.operates !== undefined) {
      operates = rule.operates;
      reason = "OVERRIDE";
    }
    if (rule.minStaff !== null && rule.minStaff !== undefined) {
      minStaff = rule.minStaff;
      if (rule.operates === null || rule.operates === undefined) {
        // A staffing override on a day the process would otherwise be closed reopens it.
        operates = true;
        reason = "OVERRIDE";
      }
    }
  }
  return { operates, minStaff: operates ? minStaff : 0, reason, note: rule?.note ?? undefined };
}
