import { Coverage, coveredBrands } from "./coverage";
import {
  entryKey,
  isFloater,
  requiredOffs,
  toEntryMap,
  WEEKLY_REST_STATES,
  type Context,
  type EntryMap,
} from "./context";
import { formatDateList, formatDay, WEEKDAY_LONG, weekday } from "./dates";
import { workStreaks } from "./rest";
import type { Issue, RosterEntry, RosterStats, RuleCode, Severity } from "./types";

/**
 * The validator works on ANY roster: freshly generated, hand-edited or half
 * simulated. It is the single source of truth for "is this roster valid".
 * The generator does not mark its own homework: it calls this at the end.
 *
 * Each rule is a small function in RULES. Adding a rule means adding one entry.
 * Issues are never stored in the database; they are always recomputed from the
 * roster, so they can never go stale.
 */

export interface ValidationView {
  ctx: Context;
  entries: EntryMap;
  coverage: Coverage;
  name(employeeId: string): string;
}

export interface Rule {
  code: RuleCode;
  severity: Severity;
  kind: "HARD" | "SOFT" | "INFO";
  label: string;
  description: string;
  check(v: ValidationView): Issue[];
}

const pname = (v: ValidationView, processId: string) => {
  const p = v.ctx.process.get(processId)!;
  return p.name;
};

const STATE_WORDS: Record<string, string> = {
  WEEKLY_OFF: "on weekly off",
  LEAVE: "on leave",
  COMP_OFF: "on comp-off",
  PUBLIC_HOLIDAY: "off for the holiday",
  NON_OPERATING: "off (own processes closed)",
  WORKING: "working",
};

export const RULES: Rule[] = [
  {
    code: "COVERAGE_GAP",
    severity: "ERROR",
    kind: "HARD",
    label: "Coverage",
    description: "Every process has at least its required headcount on every day it operates.",
    check(v) {
      const out: Issue[] = [];
      for (const brand of v.ctx.brands) {
        const procs = v.ctx.processesOfBrand.get(brand.id) ?? [];
        for (const date of v.ctx.days) {
          const gaps = procs.map((p) => v.coverage.at(p.id, date)).filter((pd) => pd.operates && pd.have < pd.need);
          if (gaps.length === 0) continue;
          const people = [...new Set(gaps.flatMap((g) => v.ctx.primariesOf.get(g.processId) ?? []))];
          const absent = people
            .map((id) => ({ employeeId: id, state: v.entries.get(entryKey(id, date))?.state ?? "WORKING" }))
            .filter((a) => a.state !== "WORKING");
          const procText = gaps.map((g) => `${pname(v, g.processId)} ${g.have}/${g.need}`).join(", ");
          const why =
            people.length === 0
              ? "No one is assigned as primary."
              : absent.length > 0
                ? absent.map((a) => `${v.name(a.employeeId)} is ${STATE_WORDS[a.state] ?? a.state}`).join("; ") + "."
                : "Everyone assigned is working but the requirement is higher than the team size.";
          out.push({
            id: `COVERAGE_GAP:${brand.id}:${date}`,
            rule: "COVERAGE_GAP",
            severity: "ERROR",
            title: `${brand.name} short on ${formatDay(date)}`,
            message: `${procText}. ${why}`,
            date,
            brandId: brand.id,
            processIds: gaps.map((g) => g.processId),
            employeeIds: people,
            data: {
              processes: gaps.map((g) => ({ processId: g.processId, name: pname(v, g.processId), have: g.have, need: g.need })),
              absent,
              singleResource: people.length === 1,
            },
          });
        }
      }
      return out;
    },
  },
  {
    code: "WORKING_ON_LEAVE",
    severity: "ERROR",
    kind: "HARD",
    label: "Availability",
    description: "Nobody is rostered to work on approved leave or a comp-off day.",
    check(v) {
      const out: Issue[] = [];
      for (const e of v.ctx.employees) {
        for (const date of v.ctx.days) {
          const leave = v.ctx.leaveOn(e.id, date);
          if (!leave || v.entries.get(entryKey(e.id, date))?.state !== "WORKING") continue;
          out.push({
            id: `WORKING_ON_LEAVE:${e.id}:${date}`,
            rule: "WORKING_ON_LEAVE",
            severity: "ERROR",
            title: `${e.name} rostered during approved ${leave.type === "COMP_OFF" ? "comp-off" : "leave"}`,
            message: `${e.name} has approved ${leave.type.toLowerCase().replace("_", "-")} on ${formatDay(date)} but is marked working.`,
            date,
            employeeIds: [e.id],
          });
        }
      }
      return out;
    },
  },
  {
    code: "MAX_CONSECUTIVE",
    severity: "ERROR",
    kind: "HARD",
    label: "Rest",
    description: "Nobody works more than their maximum consecutive days (default 6).",
    check(v) {
      const out: Issue[] = [];
      for (const e of v.ctx.employees) {
        for (const s of workStreaks(v.ctx, v.entries, e.id)) {
          if (s.length <= e.maxConsecutiveWorkDays) continue;
          out.push({
            id: `MAX_CONSECUTIVE:${e.id}:${s.start}`,
            rule: "MAX_CONSECUTIVE",
            severity: "ERROR",
            title: `${e.name} works ${s.length} days in a row`,
            message: `${e.name} works ${s.length} days in a row (${formatDay(s.start)} to ${formatDay(s.end)}). The limit is ${e.maxConsecutiveWorkDays}.`,
            date: s.end,
            employeeIds: [e.id],
            data: { start: s.start, end: s.end, length: s.length, limit: e.maxConsecutiveWorkDays },
          });
        }
      }
      return out;
    },
  },
  {
    code: "WEEKLY_OFF_MISSING",
    severity: "ERROR",
    kind: "HARD",
    label: "Weekly off",
    description: "Everyone gets their weekly off(s) in every week.",
    check(v) {
      const out: Issue[] = [];
      for (const e of v.ctx.employees) {
        for (const w of v.ctx.weeks) {
          const need = requiredOffs(v.ctx, e.id, w);
          if (need === 0) continue;
          const got = w.days.filter((d) => WEEKLY_REST_STATES.has(v.entries.get(entryKey(e.id, d))?.state ?? "WORKING")).length;
          if (got >= need) continue;
          out.push({
            id: `WEEKLY_OFF_MISSING:${e.id}:${w.key}`,
            rule: "WEEKLY_OFF_MISSING",
            severity: "ERROR",
            title: `${e.name} has no weekly off`,
            message: `${e.name} gets ${got} of ${need} weekly off(s) in the week of ${formatDay(w.days[0])}.`,
            date: w.days[0],
            dates: w.days,
            employeeIds: [e.id],
            data: { weekStart: w.key, got, need },
          });
        }
      }
      return out;
    },
  },
  {
    code: "COVER_OVERLOAD",
    severity: "ERROR",
    kind: "HARD",
    label: "Load",
    description: "Nobody covers more extra brands in one day than the configured cap.",
    check(v) {
      const out: Issue[] = [];
      const cap = v.ctx.settings.maxCoverBrandsPerDay;
      for (const entry of v.entries.values()) {
        if (entry.state !== "WORKING") continue;
        const brands = coveredBrands(v.ctx, entry);
        if (brands.length <= cap) continue;
        out.push({
          id: `COVER_OVERLOAD:${entry.employeeId}:${entry.date}`,
          rule: "COVER_OVERLOAD",
          severity: "ERROR",
          title: `${v.name(entry.employeeId)} covers ${brands.length} extra brands`,
          message: `${v.name(entry.employeeId)} is covering ${brands.map((b) => v.ctx.brand.get(b)?.name).join(", ")} on ${formatDay(entry.date)} on top of their own work. The cap is ${cap}.`,
          date: entry.date,
          employeeIds: [entry.employeeId],
        });
      }
      return out;
    },
  },
  {
    code: "COVER_WHILE_OFF",
    severity: "ERROR",
    kind: "HARD",
    label: "Load",
    description: "Cover duty is only valid on a day the person is working.",
    check(v) {
      const out: Issue[] = [];
      for (const entry of v.entries.values()) {
        if (entry.state === "WORKING" || entry.covers.length === 0) continue;
        out.push({
          id: `COVER_WHILE_OFF:${entry.employeeId}:${entry.date}`,
          rule: "COVER_WHILE_OFF",
          severity: "ERROR",
          title: `${v.name(entry.employeeId)} has cover duty on a day off`,
          message: `${v.name(entry.employeeId)} is not working on ${formatDay(entry.date)} but is listed as cover.`,
          date: entry.date,
          employeeIds: [entry.employeeId],
        });
      }
      return out;
    },
  },
  {
    code: "IDLE_WORKDAY",
    severity: "WARNING",
    kind: "SOFT",
    label: "Idle day",
    description: "A person is rostered to work on a day none of their processes run and they cover nothing.",
    check(v) {
      const out: Issue[] = [];
      for (const entry of v.entries.values()) {
        if (entry.state !== "WORKING" || entry.covers.length > 0) continue;
        if (isFloater(v.ctx, entry.employeeId) || v.ctx.hasDuty(entry.employeeId, entry.date)) continue;
        out.push({
          id: `IDLE_WORKDAY:${entry.employeeId}:${entry.date}`,
          rule: "IDLE_WORKDAY",
          severity: "WARNING",
          title: `${v.name(entry.employeeId)} working with nothing to cover`,
          message: `None of ${v.name(entry.employeeId)}'s processes run on ${formatDay(entry.date)}${v.ctx.holidays.has(entry.date) ? ` (${v.ctx.holidays.get(entry.date)})` : ""} and they have no cover duty.`,
          date: entry.date,
          employeeIds: [entry.employeeId],
        });
      }
      return out;
    },
  },
  {
    code: "PREFERENCE_MISSED",
    severity: "WARNING",
    kind: "SOFT",
    label: "Preference",
    description: "Preferred off weekday is honoured when coverage allows.",
    check(v) {
      const out: Issue[] = [];
      for (const e of v.ctx.employees) {
        if (e.preferredOffWeekdays.length === 0) continue;
        for (const w of v.ctx.weeks) {
          if (requiredOffs(v.ctx, e.id, w) === 0) continue;
          const prefDays = w.days.filter((d) => e.preferredOffWeekdays.includes(weekday(d)));
          if (prefDays.length === 0) continue;
          const offs = w.days.filter((d) => WEEKLY_REST_STATES.has(v.entries.get(entryKey(e.id, d))?.state ?? "WORKING"));
          if (offs.length === 0) continue; // the hard rule already reports this week
          if (offs.some((d) => e.preferredOffWeekdays.includes(weekday(d)))) continue;
          const prefState = v.entries.get(entryKey(e.id, prefDays[0]))?.state;
          if (prefState !== "WORKING") continue; // preferred day lost to leave or holiday, not to the planner
          out.push({
            id: `PREFERENCE_MISSED:${e.id}:${w.key}`,
            rule: "PREFERENCE_MISSED",
            severity: "WARNING",
            title: `${e.name} off on ${formatDay(offs[0]).slice(0, 3)} instead of ${WEEKDAY_LONG[weekday(prefDays[0])]}`,
            message: `${e.name} prefers ${e.preferredOffWeekdays.map((d) => WEEKDAY_LONG[d]).join("/")} off but is working ${formatDay(prefDays[0])}; weekly off is ${formatDay(offs[0])}.`,
            date: prefDays[0],
            employeeIds: [e.id],
            data: { weekStart: w.key, offDate: offs[0] },
          });
        }
      }
      return out;
    },
  },
  {
    code: "SUNDAY_FAIRNESS",
    severity: "WARNING",
    kind: "SOFT",
    label: "Fairness",
    description: "People sharing a process split Sunday work evenly (difference of at most 1).",
    check(v) {
      const out: Issue[] = [];
      const sundays = v.ctx.days.filter((d) => weekday(d) === 6);
      for (const p of v.ctx.processes) {
        const team = v.ctx.primariesOf.get(p.id) ?? [];
        if (team.length < 2 || !sundays.some((d) => v.ctx.req(p.id, d).operates)) continue;
        const counts = team.map((id) => ({
          id,
          n: sundays.filter((d) => v.entries.get(entryKey(id, d))?.state === "WORKING").length,
        }));
        const max = Math.max(...counts.map((c) => c.n));
        const min = Math.min(...counts.map((c) => c.n));
        if (max - min <= 1) continue;
        const brand = v.ctx.brand.get(p.brandId)!;
        const mostOff = counts.reduce((a, b) => (b.n < a.n ? b : a));
        out.push({
          id: `SUNDAY_FAIRNESS:${p.id}`,
          rule: "SUNDAY_FAIRNESS",
          severity: "WARNING",
          title: `Uneven Sunday work on ${brand.name} ${p.name}`,
          message: `Sundays worked: ${counts.map((c) => `${v.name(c.id)} ${c.n}`).join(", ")}. With one weekly off and a 6-day limit an off day can only move earlier in the week, so Sundays are best rotated month to month; ${v.name(mostOff.id)} should work more Sundays next month.`,
          brandId: brand.id,
          processIds: [p.id],
          employeeIds: team,
        });
      }
      return out;
    },
  },
  {
    code: "BACKUP_OVERUSE",
    severity: "WARNING",
    kind: "SOFT",
    label: "Backup load",
    description: "A backup covering many days a month is a sign the brand needs a second primary.",
    check(v) {
      const out: Issue[] = [];
      const counts = new Map<string, string[]>();
      for (const entry of v.entries.values()) {
        if (entry.state !== "WORKING" || coveredBrands(v.ctx, entry).length === 0) continue;
        if (!counts.has(entry.employeeId)) counts.set(entry.employeeId, []);
        counts.get(entry.employeeId)!.push(entry.date);
      }
      for (const [id, dates] of counts) {
        if (dates.length <= v.ctx.settings.backupOveruseThreshold) continue;
        out.push({
          id: `BACKUP_OVERUSE:${id}`,
          rule: "BACKUP_OVERUSE",
          severity: "WARNING",
          title: `${v.name(id)} covers ${dates.length} days this month`,
          message: `${v.name(id)} is rostered as cover on ${dates.length} days. Above ${v.ctx.settings.backupOveruseThreshold}, consider a second primary or spreading backups.`,
          employeeIds: [id],
          dates: dates.sort(),
        });
      }
      return out;
    },
  },
  {
    code: "BORROWED_COVER",
    severity: "WARNING",
    kind: "SOFT",
    label: "Borrowed cover",
    description: "Cover given by someone who is not a designated backup for that process.",
    check(v) {
      const out: Issue[] = [];
      for (const entry of v.entries.values()) {
        if (entry.state !== "WORKING") continue;
        const own = new Set([
          ...(v.ctx.primaryProcsOf.get(entry.employeeId) ?? []),
          ...(v.ctx.backupProcsOf.get(entry.employeeId) ?? []),
        ]);
        const borrowed = entry.covers.filter((p) => !own.has(p) && v.ctx.process.has(p));
        if (borrowed.length === 0) continue;
        const brandNames = [...new Set(borrowed.map((p) => v.ctx.brand.get(v.ctx.process.get(p)!.brandId)!.name))];
        out.push({
          id: `BORROWED_COVER:${entry.employeeId}:${entry.date}`,
          rule: "BORROWED_COVER",
          severity: "WARNING",
          title: `${v.name(entry.employeeId)} borrowed for ${brandNames.join(", ")}`,
          message: `${v.name(entry.employeeId)} covers ${brandNames.join(", ")} on ${formatDay(entry.date)} without being a designated backup. Make sure they know about it.`,
          date: entry.date,
          employeeIds: [entry.employeeId],
        });
      }
      return out;
    },
  },
  {
    code: "COMP_OFF_EARNED",
    severity: "INFO",
    kind: "INFO",
    label: "Comp-off",
    description: "Working a public holiday, or giving up a rest day to cover, earns a comp-off.",
    check(v) {
      const out: Issue[] = [];
      for (const e of v.ctx.employees) {
        const dates = v.ctx.days.filter((d) => {
          const entry = v.entries.get(entryKey(e.id, d));
          if (entry?.state !== "WORKING") return false;
          if (v.ctx.holidays.has(d)) return true;
          return !isFloater(v.ctx, e.id) && !v.ctx.hasDuty(e.id, d) && entry.covers.length > 0;
        });
        if (dates.length === 0) continue;
        out.push({
          id: `COMP_OFF_EARNED:${e.id}`,
          rule: "COMP_OFF_EARNED",
          severity: "INFO",
          title: `${e.name} earns ${dates.length} comp-off${dates.length > 1 ? "s" : ""}`,
          message: `Worked on ${formatDateList(dates)} (holiday or rest-day cover).`,
          employeeIds: [e.id],
          dates,
        });
      }
      return out;
    },
  },
];

const SEVERITY_ORDER: Record<Severity, number> = { ERROR: 0, WARNING: 1, INFO: 2 };

export function makeView(ctx: Context, entries: EntryMap): ValidationView {
  return {
    ctx,
    entries,
    coverage: new Coverage(ctx, entries),
    name: (id) => ctx.employee.get(id)?.name ?? id,
  };
}

export function validate(ctx: Context, entries: EntryMap | RosterEntry[]): Issue[] {
  const map = Array.isArray(entries) ? toEntryMap(entries) : entries;
  const view = makeView(ctx, map);
  const issues = RULES.flatMap((r) => r.check(view));
  return issues.sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      (a.date ?? "").localeCompare(b.date ?? "") ||
      a.id.localeCompare(b.id),
  );
}

export function countErrors(issues: Issue[]): number {
  return issues.filter((i) => i.severity === "ERROR").length;
}

/** Total missing headcount across all coverage gaps (person-days). Finer than counting gap issues. */
export function shortfall(issues: Issue[]): number {
  let n = 0;
  for (const i of issues) {
    if (i.rule !== "COVERAGE_GAP") continue;
    for (const p of (i.data?.processes ?? []) as { have: number; need: number }[]) n += p.need - p.have;
  }
  return n;
}

export function summarize(ctx: Context, entries: EntryMap, issues: Issue[]): RosterStats {
  const cov = new Coverage(ctx, entries);
  let required = 0;
  let covered = 0;
  for (const p of ctx.processes) {
    for (const d of ctx.days) {
      const pd = cov.at(p.id, d);
      if (!pd.operates) continue;
      required++;
      if (pd.have >= pd.need) covered++;
    }
  }
  let prefWeeks = 0;
  let prefMissed = 0;
  for (const e of ctx.employees) {
    if (e.preferredOffWeekdays.length === 0) continue;
    for (const w of ctx.weeks) {
      if (requiredOffs(ctx, e.id, w) > 0 && w.days.some((d) => e.preferredOffWeekdays.includes(weekday(d)))) prefWeeks++;
    }
  }
  prefMissed = issues.filter((i) => i.rule === "PREFERENCE_MISSED").length;
  let backupCoverDays = 0;
  for (const entry of entries.values()) {
    if (entry.state === "WORKING" && coveredBrands(ctx, entry).length > 0) backupCoverDays++;
  }
  return {
    requiredProcessDays: required,
    coveredProcessDays: covered,
    coveragePct: required === 0 ? 100 : Math.round((covered / required) * 1000) / 10,
    gapDays: issues.filter((i) => i.rule === "COVERAGE_GAP").length,
    errors: issues.filter((i) => i.severity === "ERROR").length,
    warnings: issues.filter((i) => i.severity === "WARNING").length,
    preferenceHonouredPct: prefWeeks === 0 ? 100 : Math.round(((prefWeeks - prefMissed) / prefWeeks) * 100),
    backupCoverDays,
    compOffsEarned: issues
      .filter((i) => i.rule === "COMP_OFF_EARNED")
      .reduce((n, i) => n + (i.dates?.length ?? 0), 0),
  };
}
