import { Coverage, coveredBrands } from "./coverage";
import { entryKey, isFloater, type Context, type EntryMap } from "./context";
import { addDays, formatDateList, formatDay, mondayOf } from "./dates";
import { countErrors, shortfall, validate } from "./validator";
import type { EntryChange, ISODate, Issue, RosterEntry } from "./types";

/**
 * Suggestions = concrete, ranked fixes for one issue.
 *
 * Every candidate is a list of cell changes. Each candidate is applied to a
 * copy of the roster and run through the full validator, so a suggestion
 * always states what it fixes AND what it would break. Nothing is applied
 * until a human clicks Apply (or auto-repair picks a fix marked `auto`).
 */

export type FixKind =
  | "USE_BACKUP"
  | "MOVE_OFF"
  | "BACKUP_MOVE_OFF"
  | "EXTRA_REST"
  | "POD_BORROW"
  | "REST_DAY_COVER"
  | "GIVE_OFF"
  | "SET_STATE"
  | "TALK_TO_EMPLOYEE";

/** Lower = less disruptive. Used after "does it fix it" and "does it break anything". */
const KIND_COST: Record<FixKind, number> = {
  USE_BACKUP: 1,
  MOVE_OFF: 2,
  GIVE_OFF: 2,
  SET_STATE: 2,
  BACKUP_MOVE_OFF: 3,
  EXTRA_REST: 3,
  POD_BORROW: 4,
  REST_DAY_COVER: 5,
  TALK_TO_EMPLOYEE: 9,
};

/** Fix kinds auto-repair may apply on its own. Borrowing untrained people or eating rest days stays a human call. */
export const AUTO_KINDS: ReadonlySet<FixKind> = new Set(["USE_BACKUP", "MOVE_OFF", "BACKUP_MOVE_OFF", "EXTRA_REST", "GIVE_OFF"]);

export interface Suggestion {
  id: string;
  kind: FixKind;
  title: string;
  detail: string;
  changes: EntryChange[];
  auto: boolean;
  resolves: boolean;
  errorDelta: number;
  /** Change in missing headcount. Negative = fewer people missing, even if the gap is not fully closed. */
  shortfallDelta: number;
  warningDelta: number;
  newIssues: Pick<Issue, "id" | "severity" | "title">[];
  resolvedCount: number;
}

export function applyChanges(
  entries: EntryMap,
  changes: EntryChange[],
  source: RosterEntry["source"] = "MANUAL",
): EntryMap {
  const next = new Map(entries);
  for (const c of changes) {
    const k = entryKey(c.employeeId, c.date);
    const prev = next.get(k);
    next.set(k, {
      employeeId: c.employeeId,
      date: c.date,
      state: c.state,
      covers: c.state === "WORKING" ? (c.covers ?? prev?.covers ?? []) : [],
      locked: c.locked ?? prev?.locked ?? false,
      source,
    });
  }
  return next;
}

interface Candidate {
  kind: FixKind;
  title: string;
  detail: string;
  changes: EntryChange[];
  key: string;
}

const get = (entries: EntryMap, id: string, d: ISODate) => entries.get(entryKey(id, d));

function weekDays(ctx: Context, date: ISODate): ISODate[] {
  const k = mondayOf(date);
  return ctx.weeks.find((w) => w.key === k)?.days ?? [];
}

function canTakeCover(ctx: Context, entry: RosterEntry | undefined, brandId: string): boolean {
  if (!entry || entry.state !== "WORKING") return false;
  const brands = coveredBrands(ctx, entry);
  return brands.includes(brandId) || brands.length < ctx.settings.maxCoverBrandsPerDay;
}

function withCover(entry: RosterEntry | undefined, procs: string[]): string[] {
  return [...new Set([...(entry?.covers ?? []), ...procs])].sort();
}

function coverageCandidates(ctx: Context, entries: EntryMap, issue: Issue, autoOnly: boolean): Candidate[] {
  const out: Candidate[] = [];
  const date = issue.date!;
  const brandId = issue.brandId!;
  const brandName = ctx.brand.get(brandId)?.name ?? "the brand";
  const gapProcs = issue.processIds ?? [];
  const name = (id: string) => ctx.employee.get(id)?.name ?? id;
  const week = weekDays(ctx, date);

  // Designated backups for any process in the gap.
  const backupIds = [...new Set(gapProcs.flatMap((p) => ctx.backupsOf.get(p) ?? []))];
  const primaryIds = [...new Set(gapProcs.flatMap((p) => ctx.primariesOf.get(p) ?? []))];
  const backupProcsFor = (id: string) => gapProcs.filter((p) => (ctx.backupsOf.get(p) ?? []).includes(id));

  // 1. A backup who is already working that day steps in.
  for (const b of backupIds) {
    const e = get(entries, b, date);
    if (e?.locked || !canTakeCover(ctx, e, brandId)) continue;
    out.push({
      kind: "USE_BACKUP",
      key: `USE_BACKUP:${b}`,
      title: `${name(b)} covers ${brandName}`,
      detail: `${name(b)} is the designated backup and is working on ${formatDay(date)}.`,
      changes: [{ employeeId: b, date, state: "WORKING", covers: withCover(e, backupProcsFor(b)) }],
    });
  }

  // 1b. Several backups together, one per short process (e.g. A covers CS while B covers NDR).
  const combo: EntryChange[] = [];
  const used = new Set<string>();
  for (const p of gapProcs) {
    const b = (ctx.backupsOf.get(p) ?? []).find((id) => {
      const e = get(entries, id, date);
      return !e?.locked && canTakeCover(ctx, e, brandId);
    });
    if (!b) continue;
    const existing = combo.find((c) => c.employeeId === b);
    if (existing) existing.covers = [...new Set([...(existing.covers ?? []), p])].sort();
    else combo.push({ employeeId: b, date, state: "WORKING", covers: withCover(get(entries, b, date), [p]) });
    used.add(b);
  }
  if (used.size > 1) {
    out.push({
      kind: "USE_BACKUP",
      key: `USE_BACKUPS:${[...used].join("+")}`,
      title: `${[...used].map(name).join(" and ")} cover ${brandName}`,
      detail: `Each designated backup takes the process they back up on ${formatDay(date)}.`,
      changes: combo,
    });
  }

  // 2. A primary who is on weekly off moves their off to another day this week.
  for (const p of primaryIds) {
    const e = get(entries, p, date);
    if (!e || e.state !== "WEEKLY_OFF" || e.locked) continue;
    for (const d2 of week) {
      const e2 = get(entries, p, d2);
      if (d2 === date || !e2 || e2.state !== "WORKING" || e2.locked) continue;
      out.push({
        kind: "MOVE_OFF",
        key: `MOVE_OFF:${p}:${d2}`,
        title: `Move ${name(p)}'s weekly off to ${formatDay(d2)}`,
        detail: `${name(p)} works ${formatDay(date)} and takes ${formatDay(d2)} off instead.`,
        changes: [
          { employeeId: p, date, state: "WORKING", covers: [] },
          { employeeId: p, date: d2, state: "WEEKLY_OFF" },
        ],
      });
    }
  }

  // 3. A backup who is on weekly off moves it and covers.
  for (const b of backupIds) {
    const e = get(entries, b, date);
    if (!e || e.state !== "WEEKLY_OFF" || e.locked) continue;
    for (const d2 of week) {
      const e2 = get(entries, b, d2);
      if (d2 === date || !e2 || e2.state !== "WORKING" || e2.locked || e2.covers.length > 0) continue;
      out.push({
        kind: "BACKUP_MOVE_OFF",
        key: `BACKUP_MOVE_OFF:${b}:${d2}`,
        title: `${name(b)} covers, off moves to ${formatDay(d2)}`,
        detail: `Backup ${name(b)} works ${formatDay(date)} to cover ${brandName} and takes ${formatDay(d2)} off.`,
        changes: [
          { employeeId: b, date, state: "WORKING", covers: backupProcsFor(b) },
          { employeeId: b, date: d2, state: "WEEKLY_OFF" },
        ],
      });
    }
  }

  // 3b. The off cannot move later in the week on its own: with one off a week and
  // a cap on days in a row, an off can only drift earlier. So give one extra
  // rest day in the run before it, move the off later, and let backups cover
  // both days. This breaks chains like "off every Monday" that land on a holiday.
  const cov = new Coverage(ctx, entries);
  const offWithCover = (p: string, d: ISODate): EntryChange[] | null => {
    const e = get(entries, p, d);
    if (!e || e.state !== "WORKING" || e.locked || e.covers.length > 0) return null;
    const changes: EntryChange[] = [{ employeeId: p, date: d, state: "WEEKLY_OFF" }];
    for (const proc of ctx.primaryProcsOf.get(p) ?? []) {
      const pd = cov.at(proc, d);
      if (!pd.operates || pd.have - 1 >= pd.need) continue;
      const procBrand = ctx.process.get(proc)?.brandId ?? "";
      const b = (ctx.backupsOf.get(proc) ?? []).find((id) => {
        const be = get(entries, id, d);
        return !be?.locked && canTakeCover(ctx, be, procBrand);
      });
      if (!b) return null;
      const same = changes.find((c) => c.employeeId === b);
      if (same) same.covers = [...new Set([...(same.covers ?? []), proc])].sort();
      else changes.push({ employeeId: b, date: d, state: "WORKING", covers: withCover(get(entries, b, d), [proc]) });
    }
    return changes;
  };
  const inMonth = new Set(ctx.days);
  for (const p of primaryIds) {
    const e = get(entries, p, date);
    if (!e || e.state !== "WEEKLY_OFF" || e.locked) continue;
    for (const d2 of week) {
      if (d2 <= date) continue;
      const moved = offWithCover(p, d2);
      if (!moved) continue;
      for (let back = 1; back <= 6; back++) {
        const rest = addDays(date, -back);
        if (!inMonth.has(rest)) break;
        const extra = offWithCover(p, rest);
        if (!extra) continue;
        const coverers = [...new Set([...moved, ...extra].filter((c) => c.employeeId !== p).map((c) => name(c.employeeId)))];
        out.push({
          kind: "EXTRA_REST",
          key: `EXTRA_REST:${p}:${rest}:${d2}`,
          title: `Extra rest for ${name(p)} on ${formatDay(rest)}, off moves to ${formatDay(d2)}`,
          detail: `${name(p)} works ${formatDay(date)}. One extra rest day keeps their run of work days within the limit, so the weekly off can move later.${coverers.length ? ` ${coverers.join(" and ")} cover ${formatDateList([rest, d2])}.` : ""}`,
          changes: [{ employeeId: p, date, state: "WORKING", covers: [] }, ...extra, ...moved],
        });
      }
    }
  }

  if (autoOnly) return out;

  // People in the same pod(s) as the brand's team, plus floaters anywhere.
  const pods = new Set(primaryIds.map((id) => ctx.employee.get(id)?.podId).filter(Boolean));
  const helpers = ctx.employees
    .filter((e) => !primaryIds.includes(e.id) && !backupIds.includes(e.id))
    .filter((e) => pods.has(e.podId) || isFloater(ctx, e.id))
    .map((e) => e.id);

  // 4. Borrow someone who is working that day and has spare cover capacity.
  for (const h of helpers) {
    const e = get(entries, h, date);
    if (e?.locked || !canTakeCover(ctx, e, brandId)) continue;
    const lead = [...ctx.pod.values()].some((p) => p.leadId === h);
    out.push({
      kind: "POD_BORROW",
      key: `POD_BORROW:${h}`,
      title: `Borrow ${name(h)}${lead ? " (pod lead)" : ""} for ${brandName}`,
      detail: `${name(h)} is working on ${formatDay(date)} and is not a designated backup, so brief them first.`,
      changes: [{ employeeId: h, date, state: "WORKING", covers: withCover(e, gapProcs) }],
    });
  }

  // 5. Someone whose own processes are closed that day (holiday or non-operating) works it as cover and earns a comp-off.
  for (const h of [...backupIds, ...helpers]) {
    const e = get(entries, h, date);
    if (!e || e.locked || (e.state !== "PUBLIC_HOLIDAY" && e.state !== "NON_OPERATING")) continue;
    out.push({
      kind: "REST_DAY_COVER",
      key: `REST_DAY_COVER:${h}`,
      title: `${name(h)} covers on their rest day`,
      detail: `${name(h)}'s own processes are closed on ${formatDay(date)}. They cover ${brandName} and earn a comp-off.`,
      changes: [{ employeeId: h, date, state: "WORKING", covers: gapProcs }],
    });
  }
  return out;
}

function otherCandidates(ctx: Context, entries: EntryMap, issue: Issue): Candidate[] {
  const out: Candidate[] = [];
  const id = issue.employeeIds[0];
  const name = ctx.employee.get(id)?.name ?? id;
  const giveOffOn = (days: ISODate[], why: string) => {
    for (const d of days) {
      const e = get(entries, id, d);
      if (!e || e.state !== "WORKING" || e.locked) continue;
      out.push({
        kind: "GIVE_OFF",
        key: `GIVE_OFF:${d}`,
        title: `Give ${name} ${formatDay(d)} off`,
        detail: why,
        changes: [{ employeeId: id, date: d, state: "WEEKLY_OFF" }],
      });
    }
  };
  switch (issue.rule) {
    case "MAX_CONSECUTIVE": {
      const { start, end } = issue.data as { start: ISODate; end: ISODate };
      giveOffOn(ctx.days.filter((d) => d >= start && d <= end), "Breaks the long working streak.");
      break;
    }
    case "WEEKLY_OFF_MISSING":
      giveOffOn(issue.dates ?? [], "Restores the weekly off for that week.");
      break;
    case "PREFERENCE_MISSED": {
      const { offDate } = issue.data as { offDate: ISODate };
      out.push({
        kind: "MOVE_OFF",
        key: `PREF_SWAP:${issue.date}`,
        title: `Swap ${name}'s off to ${formatDay(issue.date!)}`,
        detail: `Works ${formatDay(offDate)} and takes the preferred day off instead.`,
        changes: [
          { employeeId: id, date: issue.date!, state: "WEEKLY_OFF" },
          { employeeId: id, date: offDate, state: "WORKING", covers: [] },
        ],
      });
      break;
    }
    case "WORKING_ON_LEAVE":
      out.push({
        kind: "SET_STATE",
        key: "SET_LEAVE",
        title: `Mark ${name} on leave`,
        detail: "Matches the roster to the approved leave.",
        changes: [{ employeeId: id, date: issue.date!, state: "LEAVE" }],
      });
      break;
    case "IDLE_WORKDAY": {
      const state = ctx.holidays.has(issue.date!) ? "PUBLIC_HOLIDAY" : "NON_OPERATING";
      out.push({
        kind: "SET_STATE",
        key: "SET_REST",
        title: `Give ${name} the day off`,
        detail: "None of their processes run that day.",
        changes: [{ employeeId: id, date: issue.date!, state }],
      });
      break;
    }
    case "COVER_OVERLOAD":
    case "COVER_WHILE_OFF": {
      const e = get(entries, id, issue.date!);
      if (!e) break;
      for (const p of e.covers) {
        const proc = ctx.process.get(p);
        out.push({
          kind: "SET_STATE",
          key: `DROP_COVER:${p}`,
          title: `Drop ${proc ? ctx.brand.get(proc.brandId)?.name + " " + proc.name : "cover"}`,
          detail: "Removes one cover duty from this person.",
          changes: [{ employeeId: id, date: issue.date!, state: e.state, covers: e.covers.filter((c) => c !== p) }],
        });
      }
      break;
    }
  }
  return out;
}

export interface SuggestOptions {
  limit?: number;
  autoOnly?: boolean;
  baseIssues?: Issue[];
}

export function suggestFixes(ctx: Context, entries: EntryMap, issue: Issue, opts: SuggestOptions = {}): Suggestion[] {
  const base = opts.baseIssues ?? validate(ctx, entries);
  const baseErrors = countErrors(base);
  const baseShort = shortfall(base);
  const baseWarnings = base.filter((i) => i.severity === "WARNING").length;
  const baseIds = new Set(base.map((i) => i.id));

  const candidates =
    issue.rule === "COVERAGE_GAP"
      ? coverageCandidates(ctx, entries, issue, opts.autoOnly ?? false)
      : otherCandidates(ctx, entries, issue);

  const scored = candidates.map((c) => {
    const after = validate(ctx, applyChanges(entries, c.changes, "MANUAL"));
    const afterIds = new Set(after.map((i) => i.id));
    const s: Suggestion = {
      id: `${issue.id}>${c.key}`,
      kind: c.kind,
      title: c.title,
      detail: c.detail,
      changes: c.changes,
      auto: AUTO_KINDS.has(c.kind),
      resolves: !afterIds.has(issue.id),
      errorDelta: countErrors(after) - baseErrors,
      shortfallDelta: shortfall(after) - baseShort,
      warningDelta: after.filter((i) => i.severity === "WARNING").length - baseWarnings,
      newIssues: after
        .filter((i) => !baseIds.has(i.id) && i.severity !== "INFO")
        .slice(0, 4)
        .map(({ id, severity, title }) => ({ id, severity, title })),
      resolvedCount: base.filter((i) => i.severity !== "INFO" && !afterIds.has(i.id)).length,
    };
    return s;
  });

  scored.sort(
    (a, b) =>
      Number(b.resolves) - Number(a.resolves) ||
      a.errorDelta - b.errorDelta ||
      a.shortfallDelta - b.shortfallDelta ||
      KIND_COST[a.kind] - KIND_COST[b.kind] ||
      a.warningDelta - b.warningDelta ||
      a.id.localeCompare(b.id),
  );

  const result = scored
    .filter((s) => s.resolves || s.errorDelta < 0 || (s.errorDelta === 0 && s.shortfallDelta < 0))
    .slice(0, opts.limit ?? 5);

  // Leave is the employee's right: the tool never cancels it, it only suggests a conversation.
  if (issue.rule === "COVERAGE_GAP" && !opts.autoOnly) {
    const onLeave = ((issue.data?.absent ?? []) as { employeeId: string; state: string }[]).filter(
      (a) => a.state === "LEAVE",
    );
    for (const a of onLeave) {
      const n = ctx.employee.get(a.employeeId)?.name ?? a.employeeId;
      result.push({
        id: `${issue.id}>TALK:${a.employeeId}`,
        kind: "TALK_TO_EMPLOYEE",
        title: `Ask ${n} if the leave can move`,
        detail: "Only if no cover works. Leave is never cancelled by the tool.",
        changes: [],
        auto: false,
        resolves: false,
        errorDelta: 0,
        shortfallDelta: 0,
        warningDelta: 0,
        newIssues: [],
        resolvedCount: 0,
      });
    }
  }
  return result;
}
