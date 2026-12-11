import { buildContext, isFloater, requiredOffs, type Context } from "./context";
import { formatDateList } from "./dates";
import type { ISODate, PlanningInput } from "./types";

/**
 * Feasibility check: runs BEFORE any roster exists.
 *
 * It answers "can this month be covered at all with the people we have?"
 * using only counting, no scheduling:
 *
 *   need   = person-days the process requires in a week (sum of minStaff on operating days)
 *   supply = person-days the assigned primaries can give that week
 *          = their available operating days - weekly offs that MUST fall on an operating day
 *
 * A weekly off can only be "free" if it lands on a day the process is closed.
 * A 365-day process has no closed day, so every weekly off of its only person
 * is a guaranteed gap. That is the key structural problem: ~80% of brands have
 * one person, and any of those running 7 days cannot be covered without a backup.
 *
 * The result is a lower bound on uncovered days, shown to the manager before
 * they generate, with a concrete recommendation.
 */

export type RiskLevel = "CRITICAL" | "WARNING" | "INFO";
export type RiskKind =
  | "NO_PRIMARY"
  | "NO_BACKUP_7_DAY"
  | "UNDERSTAFFED"
  | "LEAVE_GAP"
  | "BACKUP_STRETCHED"
  | "BACKUP_DEPENDENT";

export interface BackupCandidate {
  employeeId: string;
  name: string;
  reason: string;
}

export interface Risk {
  id: string;
  level: RiskLevel;
  kind: RiskKind;
  brandId: string;
  processIds: string[];
  employeeIds: string[];
  title: string;
  message: string;
  expectedGapDays: number;
  leaveGapDates: ISODate[];
  recommendation: string;
  candidates: BackupCandidate[];
}

export interface FeasibilityReport {
  month: string;
  risks: Risk[];
  summary: {
    brands: number;
    singleResourceBrands: number;
    sevenDaySingleResourceBrands: number;
    critical: number;
    warning: number;
    info: number;
    expectedGapDays: number;
  };
}

interface ProcessShortfall {
  processId: string;
  shortfall: number;
  forcedOffGaps: number;
  leaveGapDates: ISODate[];
  understaffedDays: number;
}

function processShortfall(ctx: Context, processId: string): ProcessShortfall {
  const primaries = ctx.primariesOf.get(processId) ?? [];
  let shortfall = 0;
  let forcedOffGaps = 0;
  let understaffedDays = 0;
  const leaveGapDates: ISODate[] = [];

  for (const week of ctx.weeks) {
    const opDays = week.days.filter((d) => ctx.req(processId, d).operates);
    if (opDays.length === 0) continue;
    const closedDays = week.days.length - opDays.length;
    let need = 0;
    let supply = 0;
    let shortByHeadcount = 0;
    for (const d of opDays) {
      const minStaff = ctx.req(processId, d).minStaff;
      need += minStaff;
      const available = primaries.filter((id) => !ctx.leaveOn(id, d)).length;
      supply += available;
      if (available < minStaff) {
        shortByHeadcount += minStaff - available;
        if (primaries.length >= minStaff) leaveGapDates.push(d);
        else understaffedDays++;
      }
    }
    let forced = 0;
    for (const id of primaries) {
      forced += Math.max(0, requiredOffs(ctx, id, week) - closedDays);
    }
    supply -= forced;
    const weekShort = Math.max(0, need - supply, shortByHeadcount);
    shortfall += weekShort;
    forcedOffGaps += Math.max(0, weekShort - shortByHeadcount);
  }
  return { processId, shortfall, forcedOffGaps, leaveGapDates, understaffedDays };
}

const joinAnd = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

function backupCandidates(ctx: Context, brandId: string, exclude: string[]): BackupCandidate[] {
  const team = new Set(exclude);
  const pods = new Set(
    exclude.map((id) => ctx.employee.get(id)?.podId).filter((x): x is string => Boolean(x)),
  );
  const backupDuties = (id: string) =>
    new Set((ctx.backupProcsOf.get(id) ?? []).map((p) => ctx.process.get(p)!.brandId)).size;
  const leads = new Set(ctx.pods.map((p) => p.leadId));
  return ctx.employees
    .filter((e) => !team.has(e.id))
    .map((e) => {
      const samePod = e.podId !== null && pods.has(e.podId);
      const floater = isFloater(ctx, e.id);
      const duties = backupDuties(e.id);
      const ownBrands = new Set((ctx.primaryProcsOf.get(e.id) ?? []).map((p) => ctx.process.get(p)!.brandId)).size;
      // Same pod first, then whoever carries the fewest backup duties, then people with spare time.
      const score = (samePod ? 0 : 10) + duties * 4 + (floater ? 0 : 2) + ownBrands;
      const bits = [
        samePod ? "same pod" : `${ctx.pod.get(e.podId ?? "")?.name ?? "other pod"}`,
        leads.has(e.id) ? "pod lead" : floater ? "floater" : `${ownBrands} brand${ownBrands === 1 ? "" : "s"} of their own`,
        `backs up ${duties} brand${duties === 1 ? "" : "s"}`,
      ];
      return { e, score, reason: bits.join(", ") };
    })
    .sort((a, b) => a.score - b.score || a.e.code.localeCompare(b.e.code))
    .slice(0, 3)
    .map(({ e, reason }) => ({ employeeId: e.id, name: e.name, reason }));
}

export function checkFeasibility(input: PlanningInput): FeasibilityReport {
  const ctx = buildContext(input);
  const risks: Risk[] = [];
  let singleResourceBrands = 0;
  let sevenDaySingle = 0;

  // How many brands each backup is already expected to carry this month.
  const backupDemand = new Map<string, number>();
  const shortByProcess = new Map<string, ProcessShortfall>();
  for (const p of ctx.processes) shortByProcess.set(p.id, processShortfall(ctx, p.id));
  for (const p of ctx.processes) {
    if (shortByProcess.get(p.id)!.shortfall === 0) continue;
    for (const b of ctx.backupsOf.get(p.id) ?? []) backupDemand.set(b, (backupDemand.get(b) ?? 0) + 1);
  }

  for (const brand of ctx.brands) {
    const procs = ctx.processesOfBrand.get(brand.id) ?? [];
    if (procs.length === 0) continue;
    const team = [...new Set(procs.flatMap((p) => ctx.primariesOf.get(p.id) ?? []))];
    const single = team.length === 1;
    const sevenDay = procs.some((p) => p.operatingWeekdays.length === 7);
    if (single) singleResourceBrands++;
    if (single && sevenDay) sevenDaySingle++;
    const names = team.map((id) => ctx.employee.get(id)!.name);

    const unstaffed = procs.filter((p) => (ctx.primariesOf.get(p.id) ?? []).length === 0);
    if (unstaffed.length > 0) {
      risks.push({
        id: `NO_PRIMARY:${brand.id}`,
        level: "CRITICAL",
        kind: "NO_PRIMARY",
        brandId: brand.id,
        processIds: unstaffed.map((p) => p.id),
        employeeIds: [],
        title: `${brand.name}: ${unstaffed.map((p) => p.name).join(", ")} has nobody assigned`,
        message: `No primary is assigned, so every operating day will be uncovered.`,
        expectedGapDays: Math.max(...unstaffed.map((p) => ctx.days.filter((d) => ctx.req(p.id, d).operates).length)),
        leaveGapDates: [],
        recommendation: "Assign a primary in Setup > Assignments.",
        candidates: backupCandidates(ctx, brand.id, []),
      });
    }

    const short = procs.map((p) => shortByProcess.get(p.id)!).filter((s) => s.shortfall > 0 && !unstaffed.some((u) => u.id === s.processId));
    if (short.length === 0) continue;

    const gapDays = Math.max(...short.map((s) => s.shortfall));
    const leaveGapDates = [...new Set(short.flatMap((s) => s.leaveGapDates))].sort();
    const forcedGaps = Math.max(...short.map((s) => s.forcedOffGaps));
    const understaffed = short.some((s) => s.understaffedDays > 0);
    const backups = [...new Set(short.flatMap((s) => ctx.backupsOf.get(s.processId) ?? []))];
    const shortList = short.map((s) => ctx.process.get(s.processId)!.name);
    const shortNames = joinAnd(shortList);
    const many = shortList.length > 1;
    const base = {
      brandId: brand.id,
      processIds: short.map((s) => s.processId),
      employeeIds: team,
      expectedGapDays: gapDays,
      leaveGapDates,
    };

    if (backups.length > 0) {
      // Rough capacity: each backup can give one cover a day on days they work, shared across the brands they back up.
      const capacity = backups.reduce((sum, b) => {
        const workable = ctx.days.filter((d) => !ctx.leaveOn(b, d) && !ctx.holidays.has(d)).length;
        const offs = ctx.weeks.reduce((n, w) => n + requiredOffs(ctx, b, w), 0);
        return sum + (workable - offs) / Math.max(1, backupDemand.get(b) ?? 1);
      }, 0);
      const backupNames = backups.map((b) => ctx.employee.get(b)!.name).join(", ");
      if (capacity < gapDays) {
        risks.push({
          ...base,
          id: `BACKUP_STRETCHED:${brand.id}`,
          level: "CRITICAL",
          kind: "BACKUP_STRETCHED",
          title: `${brand.name}: backup cannot absorb ${gapDays} days`,
          message: `${shortNames} will be short on about ${gapDays} days. Backup ${backupNames} is shared across several brands and can realistically cover about ${Math.floor(capacity)}.`,
          recommendation: "Add a second backup or a second primary.",
          candidates: backupCandidates(ctx, brand.id, [...team, ...backups]),
        });
      } else {
        risks.push({
          ...base,
          id: `BACKUP_DEPENDENT:${brand.id}`,
          level: gapDays > ctx.settings.backupOveruseThreshold ? "WARNING" : "INFO",
          kind: "BACKUP_DEPENDENT",
          title: `${brand.name}: relies on ${backupNames} for ~${gapDays} days`,
          message: single
            ? `${names[0]} is the only person on ${shortNames}${sevenDay ? ", which runs 7 days a week" : ""}. ${backupNames} will be rostered as cover on ${names[0]}'s offs${leaveGapDates.length ? " and leave" : ""}.`
            : `The team cannot meet the headcount on about ${gapDays} days without ${backupNames}.`,
          recommendation:
            gapDays > ctx.settings.backupOveruseThreshold
              ? "Covered, but the backup is used a lot. Consider a second primary."
              : "Covered by the backup plan. No action needed.",
          candidates: [],
        });
      }
      continue;
    }

    if (single && forcedGaps > 0) {
      risks.push({
        ...base,
        id: `NO_BACKUP_7_DAY:${brand.id}`,
        level: "CRITICAL",
        kind: "NO_BACKUP_7_DAY",
        title: `${brand.name}: one person, 7-day process, no backup`,
        message: `${shortNames} ${many ? "run" : "runs"} every day but only ${names[0]} is assigned. ${names[0]} must get a weekly off, so at least ${gapDays} day${gapDays === 1 ? "" : "s"} this month will have nobody${leaveGapDates.length ? ` (including leave on ${formatDateList(leaveGapDates)})` : ""}.`,
        recommendation: `Add a backup for ${brand.name}. The roster will then line up ${names[0]}'s offs with days the backup is working.`,
        candidates: backupCandidates(ctx, brand.id, team),
      });
    } else if (leaveGapDates.length > 0 && !understaffed && forcedGaps === 0) {
      risks.push({
        ...base,
        id: `LEAVE_GAP:${brand.id}`,
        level: "CRITICAL",
        kind: "LEAVE_GAP",
        title: `${brand.name}: approved leave leaves ${leaveGapDates.length} day${leaveGapDates.length === 1 ? "" : "s"} uncovered`,
        message: `${joinAnd(names)} ${team.length === 1 ? "is" : "are"} away (approved leave or comp-off) on ${formatDateList(leaveGapDates)} and ${shortNames} ${many ? "have" : "has"} no backup.`,
        recommendation: "Add a backup, or plan a borrowed cover for those dates after generating.",
        candidates: backupCandidates(ctx, brand.id, team),
      });
    } else {
      risks.push({
        ...base,
        id: `UNDERSTAFFED:${brand.id}`,
        level: "CRITICAL",
        kind: "UNDERSTAFFED",
        title: `${brand.name}: not enough people for ${shortNames}`,
        message: `${shortNames} ${many ? "need" : "needs"} more people than are assigned once weekly offs${leaveGapDates.length ? " and leave" : ""} are counted. About ${gapDays} person-day${gapDays === 1 ? "" : "s"} will be short.`,
        recommendation: "Add a backup or another primary, or lower the minimum headcount if the client agrees.",
        candidates: backupCandidates(ctx, brand.id, team),
      });
    }
  }

  const order: Record<RiskLevel, number> = { CRITICAL: 0, WARNING: 1, INFO: 2 };
  risks.sort((a, b) => order[a.level] - order[b.level] || b.expectedGapDays - a.expectedGapDays || a.id.localeCompare(b.id));
  return {
    month: input.month,
    risks,
    summary: {
      brands: ctx.brands.length,
      singleResourceBrands,
      sevenDaySingleResourceBrands: sevenDaySingle,
      critical: risks.filter((r) => r.level === "CRITICAL").length,
      warning: risks.filter((r) => r.level === "WARNING").length,
      info: risks.filter((r) => r.level === "INFO").length,
      expectedGapDays: risks.filter((r) => r.level === "CRITICAL").reduce((n, r) => n + r.expectedGapDays, 0),
    },
  };
}
