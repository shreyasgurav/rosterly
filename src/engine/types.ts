/**
 * Shared types for the scheduling engine.
 *
 * The engine is pure TypeScript: plain data in, plain data out. It never imports
 * the database, React or Next.js, so the same code runs in unit tests, on the
 * server (generation, publishing) and in the browser (instant validation).
 *
 * Dates are calendar dates written as "YYYY-MM-DD" strings. There are no times
 * and no time zones anywhere in the engine, so a date can never shift by a day
 * between IST and UTC.
 */

export type ISODate = string; // "2027-01-26"
export type Month = string; // "2027-01"

/** 0 = Monday ... 6 = Sunday (ISO order). */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type DayState =
  | "WORKING"
  | "WEEKLY_OFF"
  | "PUBLIC_HOLIDAY"
  | "LEAVE"
  | "COMP_OFF"
  | "NON_OPERATING";

export type AssignmentRole = "PRIMARY" | "BACKUP";
export type LeaveType = "PLANNED" | "SICK" | "COMP_OFF";
export type LeaveStatus = "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
export type EntrySource = "GENERATED" | "MANUAL" | "REPAIR";

export interface Pod {
  id: string;
  name: string;
  leadId: string | null;
}

export interface Employee {
  id: string;
  code: string;
  name: string;
  podId: string | null;
  weeklyOffsPerWeek: number;
  maxConsecutiveWorkDays: number;
  /** Soft preference. Weekdays 0 (Mon) to 6 (Sun). */
  preferredOffWeekdays: number[];
  active: boolean;
}

export interface Brand {
  id: string;
  name: string;
  active: boolean;
}

/**
 * A process has an OPERATING CALENDAR: the days the client needs it covered.
 * This is separate from any person's WORKING SCHEDULE. The roster is the bridge.
 */
export interface Process {
  id: string;
  brandId: string;
  name: string;
  operatingWeekdays: number[];
  operatesOnHolidays: boolean;
  minStaff: number;
  active: boolean;
}

/** Date-specific override for one process, e.g. a sale day that needs 2 people. */
export interface DayRule {
  processId: string;
  date: ISODate;
  operates: boolean | null;
  minStaff: number | null;
  note: string | null;
}

export interface Assignment {
  employeeId: string;
  processId: string;
  /** PRIMARY counts whenever the person works. BACKUP counts only when rostered as cover. */
  role: AssignmentRole;
}

export interface Holiday {
  date: ISODate;
  name: string;
}

export interface Leave {
  id: string;
  employeeId: string;
  startDate: ISODate;
  endDate: ISODate;
  type: LeaveType;
  status: LeaveStatus;
}

export interface RosterEntry {
  employeeId: string;
  date: ISODate;
  state: DayState;
  /** Extra processes this person covers today (as a backup or borrowed cover). */
  covers: string[];
  /** Locked entries are never changed by the generator or auto-repair. */
  locked: boolean;
  source: EntrySource;
}

export interface Settings {
  /** How many extra brands one person may cover on a single day. */
  maxCoverBrandsPerDay: number;
  /** Above this many cover days in a month, a backup is flagged as overused. */
  backupOveruseThreshold: number;
  /** Weekday used as the anchor for people with no stated preference (6 = Sunday). */
  defaultOffWeekday: Weekday;
}

export const DEFAULT_SETTINGS: Settings = {
  maxCoverBrandsPerDay: 1,
  backupOveruseThreshold: 6,
  defaultOffWeekday: 6,
};

/** Everything the engine needs to plan one month. */
export interface PlanningInput {
  month: Month;
  pods: Pod[];
  employees: Employee[];
  brands: Brand[];
  processes: Process[];
  assignments: Assignment[];
  holidays: Holiday[];
  leaves: Leave[];
  dayRules: DayRule[];
  /**
   * Rest-day context from the previous month's roster, if one exists.
   * streak: working days in a row up to the last day of the previous month.
   * offsInWeek: rest days already taken in the week that crosses into this month.
   */
  carryIn?: Record<string, { streak: number; offsInWeek: number }>;
  settings?: Partial<Settings>;
}

export type Severity = "ERROR" | "WARNING" | "INFO";

export type RuleCode =
  | "COVERAGE_GAP"
  | "WORKING_ON_LEAVE"
  | "IDLE_WORKDAY"
  | "MAX_CONSECUTIVE"
  | "WEEKLY_OFF_MISSING"
  | "COVER_OVERLOAD"
  | "COVER_WHILE_OFF"
  | "PREFERENCE_MISSED"
  | "SUNDAY_FAIRNESS"
  | "BACKUP_OVERUSE"
  | "BORROWED_COVER"
  | "COMP_OFF_EARNED";

export interface Issue {
  /** Stable id built from the rule and its subject, so issue lists can be diffed. */
  id: string;
  rule: RuleCode;
  severity: Severity;
  title: string;
  message: string;
  date?: ISODate;
  dates?: ISODate[];
  brandId?: string;
  processIds?: string[];
  employeeIds: string[];
  data?: Record<string, unknown>;
}

export interface EntryChange {
  employeeId: string;
  date: ISODate;
  state: DayState;
  covers?: string[];
  locked?: boolean;
}

export interface RosterStats {
  requiredProcessDays: number;
  coveredProcessDays: number;
  coveragePct: number;
  gapDays: number;
  errors: number;
  warnings: number;
  preferenceHonouredPct: number;
  backupCoverDays: number;
  compOffsEarned: number;
}
