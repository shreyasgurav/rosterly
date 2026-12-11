import { coveredBrands } from "./coverage";
import {
  baseState,
  buildContext,
  entryKey,
  requiredOffs,
  WEEKLY_REST_STATES,
  type Context,
  type EntryMap,
} from "./context";
import { weekday, type WeekSlice } from "./dates";
import { repair } from "./repair";
import { streakBefore } from "./rest";
import type { Suggestion } from "./suggestions";
import { summarize } from "./validator";
import type { ISODate, Issue, PlanningInput, RosterEntry, RosterStats } from "./types";

/**
 * Roster generator: greedy placement + repair. Deterministic: no randomness,
 * every tie breaks on a stable key, so the same input always gives the same roster.
 *
 *   1. Start every day from its base state: approved leave, holiday and
 *      closed-process days are fixed. Locked manual cells are kept as they are.
 *   2. Everyone else is a working candidate. Week by week, place weekly offs.
 *      People with the fewest alternatives choose first (most-constrained-first),
 *      e.g. a single person on a 365-day brand goes before someone on a 3-person team.
 *   3. Each candidate off day gets a penalty score:
 *        coverage: leaving a process short with no backup available  +1000
 *                  leaving it short but a backup can step in           +40
 *        preference: not the person's preferred off weekday            +10
 *                    (no preference: not Sunday)                        +3
 *        stability: a different weekday from last week's off            +2
 *        drift: each weekday earlier than the person's usual off day    +1
 *      Why drift matters: with one off a week and a 6-day cap, next week's off
 *      can never be later in the week than this week's. An early off "sticks"
 *      for the rest of the month, so we prefer the latest acceptable day.
 *      Days that would push someone past their max consecutive days are not allowed.
 *      The lowest score wins; when it needs a backup, the backup is rostered as cover.
 *   4. Repair: apply automatic fixes (use backup, move an off within the week)
 *      only when they reduce the number of errors.
 *   5. Validate. Whatever is still uncovered is reported as an ERROR with a reason.
 *      The generator never fakes coverage and never takes away rest to hide a gap.
 */

export interface GenerateOptions {
  /** Cells the manager locked. They survive regeneration untouched. */
  locked?: RosterEntry[];
}

export interface GenerateResult {
  entries: RosterEntry[];
  issues: Issue[];
  stats: RosterStats;
  repairs: Suggestion[];
}

const COST = {
  GAP_NO_BACKUP: 1000,
  GAP_WITH_BACKUP: 40,
  NOT_PREFERRED: 10,
  NOT_DEFAULT_DAY: 3,
  UNSTABLE: 2,
  DRIFT: 1,
};

/** Deterministic tie-break that changes month to month, so equal people take turns winning ties. */
function monthlyTieBreak(month: string, id: string): number {
  let h = 2166136261;
  for (const ch of `${month}:${id}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

/** Smaller = fewer alternatives = places weekly offs first. */
export function tightness(ctx: Context, employeeId: string): [number, number, number] {
  const procs = ctx.primaryProcsOf.get(employeeId) ?? [];
  const code = monthlyTieBreak(ctx.month, employeeId);
  if (procs.length === 0) return [99, 0, code];
  let slack = Infinity;
  let opDays = 0;
  for (const pid of procs) {
    const p = ctx.process.get(pid)!;
    const pool = (ctx.primariesOf.get(pid) ?? []).length + (ctx.backupsOf.get(pid) ?? []).length;
    slack = Math.min(slack, pool - p.minStaff);
    opDays = Math.max(opDays, p.operatingWeekdays.length);
  }
  return [slack, -opDays, code];
}

class Planner {
  entries: EntryMap = new Map();
  /** processId|date -> employees rostered as cover */
  private coverers = new Map<string, Set<string>>();
  private lastOffWeekday = new Map<string, number>();
  private fixed = new Set<string>();

  constructor(
    private ctx: Context,
    locked: RosterEntry[],
  ) {
    const lockedMap = new Map(locked.map((e) => [entryKey(e.employeeId, e.date), e]));
    for (const emp of ctx.employees) {
      for (const d of ctx.days) {
        const k = entryKey(emp.id, d);
        const l = lockedMap.get(k);
        if (l) {
          this.entries.set(k, { ...l, locked: true, covers: [...l.covers] });
          for (const p of l.state === "WORKING" ? l.covers : []) this.coverSet(p, d).add(emp.id);
          this.fixed.add(k);
          continue;
        }
        const base = baseState(ctx, emp.id, d);
        if (base.fixed) this.fixed.add(k);
        this.entries.set(k, { employeeId: emp.id, date: d, state: base.state, covers: [], locked: false, source: "GENERATED" });
      }
    }
  }

  private coverSet(processId: string, date: ISODate): Set<string> {
    const k = `${processId}|${date}`;
    let s = this.coverers.get(k);
    if (!s) this.coverers.set(k, (s = new Set()));
    return s;
  }

  private entry(id: string, d: ISODate): RosterEntry {
    return this.entries.get(entryKey(id, d))!;
  }

  private have(processId: string, date: ISODate): number {
    const primaries = (this.ctx.primariesOf.get(processId) ?? []).filter((id) => this.entry(id, date).state === "WORKING");
    let n = primaries.length;
    for (const c of this.coverSet(processId, date)) if (!primaries.includes(c)) n++;
    return n;
  }

  /** Processes this person is holding up on that day (own duty + cover). */
  private dutiesOn(id: string, d: ISODate): string[] {
    const own = (this.ctx.primaryProcsOf.get(id) ?? []).filter((p) => this.ctx.req(p, d).operates);
    return [...new Set([...own, ...this.entry(id, d).covers])];
  }

  private backupFor(processId: string, d: ISODate, exclude: string): string | null {
    const brandId = this.ctx.process.get(processId)!.brandId;
    const already = this.coverSet(processId, d);
    const options = (this.ctx.backupsOf.get(processId) ?? []).filter((b) => {
      if (b === exclude || already.has(b)) return false;
      const e = this.entry(b, d);
      if (e.state !== "WORKING") return false;
      const brands = coveredBrands(this.ctx, e);
      return brands.includes(brandId) || brands.length < this.ctx.settings.maxCoverBrandsPerDay;
    });
    if (options.length === 0) return null;
    // Prefer someone already covering this brand today, then whoever has covered least this month.
    const load = (b: string) => this.ctx.days.filter((x) => this.entry(b, x).covers.length > 0).length;
    options.sort((a, b) => {
      const aSame = coveredBrands(this.ctx, this.entry(a, d)).includes(brandId) ? 0 : 1;
      const bSame = coveredBrands(this.ctx, this.entry(b, d)).includes(brandId) ? 0 : 1;
      return aSame - bSame || load(a) - load(b) || a.localeCompare(b);
    });
    return options[0];
  }

  private isCandidate(id: string, d: ISODate): boolean {
    const k = entryKey(id, d);
    return !this.fixed.has(k) && this.entries.get(k)!.state === "WORKING";
  }

  cost(id: string, d: ISODate): number {
    const emp = this.ctx.employee.get(id)!;
    let c = 0;
    for (const p of this.dutiesOn(id, d)) {
      const need = this.ctx.req(p, d).minStaff;
      if (this.have(p, d) - 1 >= need) continue;
      c += this.backupFor(p, d, id) ? COST.GAP_WITH_BACKUP : COST.GAP_NO_BACKUP;
    }
    const wd = weekday(d);
    if (emp.preferredOffWeekdays.length > 0) {
      if (!emp.preferredOffWeekdays.includes(wd)) c += COST.NOT_PREFERRED;
    } else if (wd !== this.ctx.settings.defaultOffWeekday) {
      c += COST.NOT_DEFAULT_DAY;
    }
    const last = this.lastOffWeekday.get(id);
    if (last !== undefined && last !== wd) c += COST.UNSTABLE;
    const usual = emp.preferredOffWeekdays.length > 0 ? Math.max(...emp.preferredOffWeekdays) : this.ctx.settings.defaultOffWeekday;
    if (wd < usual) c += COST.DRIFT * (usual - wd);
    return c;
  }

  pick(id: string, days: ISODate[]): ISODate | null {
    const emp = this.ctx.employee.get(id)!;
    const candidates = days.filter((d) => this.isCandidate(id, d));
    if (candidates.length === 0) return null;
    const restOk = candidates.filter((d) => streakBefore(this.ctx, this.entries, id, d) <= emp.maxConsecutiveWorkDays);
    const pool = restOk.length > 0 ? restOk : candidates;
    let best: ISODate | null = null;
    let bestCost = Infinity;
    for (const d of pool) {
      const c = this.cost(id, d);
      if (c < bestCost) {
        bestCost = c;
        best = d;
      }
    }
    return best;
  }

  /** Give a weekly off and, if that leaves a process short, roster a backup as cover. */
  placeOff(id: string, d: ISODate) {
    const duties = this.dutiesOn(id, d);
    const e = this.entry(id, d);
    for (const p of e.covers) this.coverSet(p, d).delete(id);
    this.entries.set(entryKey(id, d), { ...e, state: "WEEKLY_OFF", covers: [] });
    this.lastOffWeekday.set(id, weekday(d));
    this.fillWithBackups(duties, d, id);
  }

  /** Roster backups as cover for any of these processes that are short on day d. */
  fillWithBackups(processIds: string[], d: ISODate, exclude = "") {
    for (const p of processIds) {
      while (this.have(p, d) < this.ctx.req(p, d).minStaff) {
        const b = this.backupFor(p, d, exclude);
        if (!b) break;
        const be = this.entry(b, d);
        this.entries.set(entryKey(b, d), { ...be, covers: [...new Set([...be.covers, p])].sort() });
        this.coverSet(p, d).add(b);
      }
    }
  }

  /** Before any off is placed: days already short because of leave or holidays get their backups first. */
  coverFixedGaps() {
    for (const d of this.ctx.days) {
      const short = this.ctx.processes
        .filter((p) => this.ctx.req(p.id, d).operates && this.have(p.id, d) < this.ctx.req(p.id, d).minStaff)
        .map((p) => p.id);
      this.fillWithBackups(short, d);
    }
  }

  restDaysIn(id: string, week: WeekSlice): number {
    return week.days.filter((d) => WEEKLY_REST_STATES.has(this.entry(id, d).state)).length;
  }

  planWeek(week: WeekSlice, order: string[]) {
    for (const id of order) {
      const emp = this.ctx.employee.get(id)!;
      let need = requiredOffs(this.ctx, id, week) - this.restDaysIn(id, week);
      while (need > 0) {
        const d = this.pick(id, week.days);
        if (!d) break;
        this.placeOff(id, d);
        need--;
      }
      // Rest guard: no run of working days may exceed the person's limit, even in a partial week.
      for (let guard = 0; guard < 7; guard++) {
        const breach = week.days.find(
          (d) =>
            this.entry(id, d).state === "WORKING" &&
            streakBefore(this.ctx, this.entries, id, d) >= emp.maxConsecutiveWorkDays,
        );
        if (!breach) break;
        const window = week.days.filter((d) => d <= breach);
        const d = this.pick(id, window);
        if (!d) break;
        this.placeOff(id, d);
      }
    }
  }
}

export function generateRoster(input: PlanningInput, opts: GenerateOptions = {}): GenerateResult {
  const ctx = buildContext(input);
  const planner = new Planner(ctx, opts.locked ?? []);
  const order = ctx.employees
    .map((e) => ({ id: e.id, t: tightness(ctx, e.id) }))
    .sort((a, b) => a.t[0] - b.t[0] || a.t[1] - b.t[1] || a.t[2] - b.t[2])
    .map((x) => x.id);

  planner.coverFixedGaps();
  for (const week of ctx.weeks) planner.planWeek(week, order);

  const repaired = repair(ctx, planner.entries);
  const issues = repaired.issues;
  const entries = [...repaired.entries.values()].sort(
    (a, b) => a.employeeId.localeCompare(b.employeeId) || a.date.localeCompare(b.date),
  );
  return { entries, issues, stats: summarize(ctx, repaired.entries, issues), repairs: repaired.applied };
}
