"use server";

import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  baseState,
  buildContext,
  completeEntries,
  countErrors,
  dateRange,
  generateRoster,
  isValidMonth,
  mondayOf,
  monthOf,
  repair,
  toEntryMap,
  validate,
} from "@/engine";
import { diffEntries } from "@/engine/impact";
import { applyChanges } from "@/engine/suggestions";
import type { EntryChange, PlanningInput } from "@/engine/types";
import { fromDbDate, prisma, toDbDate } from "@/lib/db";
import { entryRow, loadPlanningInput, loadRoster } from "@/lib/repo";
import { seedDemo } from "@/lib/seed";

/**
 * Server actions: the only write path. Every roster write is
 *  - validated with zod,
 *  - checked against the roster revision the client saw (optimistic locking, so
 *    two managers cannot silently overwrite each other),
 *  - re-validated by the engine on the server (the client's view is never trusted),
 *  - written in one transaction together with a change-log row.
 */

export type ActionResult<T = unknown> = { ok: true; data?: T } | { ok: false; error: string; conflict?: boolean };

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a valid date");
const monthSchema = z.string().refine(isValidMonth, "Invalid month");
const stateSchema = z.enum(["WORKING", "WEEKLY_OFF", "PUBLIC_HOLIDAY", "LEAVE", "COMP_OFF", "NON_OPERATING"]);
const changeSchema = z.object({
  employeeId: z.string().min(1),
  date: isoDate,
  state: stateSchema,
  covers: z.array(z.string()).optional(),
  locked: z.boolean().optional(),
});

function fail(e: unknown): ActionResult<never> {
  if (e instanceof z.ZodError) return { ok: false, error: e.issues.map((i) => i.message).join("; ") };
  const msg = e instanceof Error ? e.message : String(e);
  if (msg.includes("Unique constraint")) return { ok: false, error: "That name or date already exists." };
  return { ok: false, error: msg };
}

function done<T>(data?: T): ActionResult<T> {
  revalidatePath("/", "layout");
  return { ok: true, data };
}

// ---------------------------------------------------------------- roster

const CONFLICT_MESSAGE = "Someone else changed this roster. Reloaded the latest version.";

export async function generateRosterAction(
  month: string,
  expectedRevision?: number,
): Promise<ActionResult<{ errors: number; coveragePct: number }>> {
  try {
    monthSchema.parse(month);
    const input = await loadPlanningInput(month);
    const existing = await loadRoster(month);
    if (existing && expectedRevision !== undefined && existing.revision !== expectedRevision) {
      return { ok: false, conflict: true, error: CONFLICT_MESSAGE };
    }
    const locked = existing?.entries.filter((e) => e.locked) ?? [];
    const result = generateRoster(input, { locked });
    const errors = countErrors(result.issues);

    await prisma.$transaction(
      async (tx) => {
        if (existing) {
          // Same optimistic lock as manual edits: regenerate only the version that was loaded.
          const bumped = await tx.roster.updateMany({ where: { id: existing.id, revision: existing.revision }, data: { revision: { increment: 1 } } });
          if (bumped.count === 0) throw new Error("CONFLICT");
        }
        const roster = existing
          ? await tx.roster.update({
              where: { id: existing.id },
              data: {
                generatedAt: new Date(),
                hasUnpublishedChanges: existing.status === "PUBLISHED",
              },
            })
          : await tx.roster.create({ data: { month } });
        await tx.rosterEntry.deleteMany({ where: { rosterId: roster.id } });
        await tx.rosterEntry.createMany({ data: result.entries.map((e) => entryRow(roster.id, e)) });
        await tx.changeLog.create({
          data: {
            rosterId: roster.id,
            revision: roster.revision,
            kind: existing ? "REGENERATE" : "GENERATE",
            summary: `${existing ? "Regenerated" : "Generated"} roster: ${result.stats.coveragePct}% coverage, ${errors} error${errors === 1 ? "" : "s"}${locked.length ? `, ${locked.length} locked cells kept` : ""}${result.repairs.length ? `, ${result.repairs.length} auto-repair${result.repairs.length === 1 ? "" : "s"}` : ""}.`,
            detail: { stats: result.stats, repairs: result.repairs.map((r) => r.title) } as object,
            errorsAfter: errors,
          },
        });
      },
      { timeout: 30_000 },
    );
    return done({ errors, coveragePct: result.stats.coveragePct });
  } catch (e) {
    if (e instanceof Error && e.message === "CONFLICT") return { ok: false, conflict: true, error: CONFLICT_MESSAGE };
    return fail(e);
  }
}

const applySchema = z.object({
  month: monthSchema,
  revision: z.number().int(),
  changes: z.array(changeSchema).min(1).max(500),
  kind: z.string().max(40),
  summary: z.string().max(500),
});

async function writeChanges(
  input: PlanningInput,
  roster: NonNullable<Awaited<ReturnType<typeof loadRoster>>>,
  changes: EntryChange[],
  kind: string,
  summary: string,
  extra?: (tx: Prisma.TransactionClient) => Promise<void>,
  beforeInput?: PlanningInput,
) {
  const ctxBefore = buildContext(beforeInput ?? input);
  const ctx = buildContext(input);
  const current = completeEntries(ctxBefore, roster.entries).entries;
  const errorsBefore = countErrors(validate(ctxBefore, current));
  const next = applyChanges(toEntryMap(current), changes, "MANUAL");
  const errorsAfter = countErrors(validate(ctx, next));

  await prisma.$transaction(async (tx) => {
    const bumped = await tx.roster.updateMany({
      where: { id: roster.id, revision: roster.revision },
      data: { revision: { increment: 1 }, hasUnpublishedChanges: roster.status === "PUBLISHED" },
    });
    if (bumped.count === 0) throw new Error("CONFLICT");
    if (extra) await extra(tx);
    for (const c of changes) {
      // Store exactly what the engine validated (e.g. covers are dropped on rest days).
      const applied = next.get(`${c.employeeId}|${c.date}`);
      const row = entryRow(roster.id, { ...c, state: applied?.state ?? c.state, covers: applied?.covers ?? [], source: "MANUAL" });
      await tx.rosterEntry.upsert({
        where: { rosterId_employeeId_date: { rosterId: roster.id, employeeId: c.employeeId, date: row.date } },
        create: row,
        update: { state: row.state, covers: row.covers, locked: c.locked ?? undefined, source: "MANUAL" },
      });
    }
    await tx.changeLog.create({
      data: {
        rosterId: roster.id,
        revision: roster.revision + 1,
        kind,
        summary,
        detail: { changes } as object,
        errorsBefore,
        errorsAfter,
      },
    });
  });
  return { revision: roster.revision + 1, errorsBefore, errorsAfter };
}

export async function applyChangesAction(
  raw: z.input<typeof applySchema>,
): Promise<ActionResult<{ revision: number; errorsBefore: number; errorsAfter: number }>> {
  try {
    const p = applySchema.parse(raw);
    for (const c of p.changes) if (monthOf(c.date) !== p.month) throw new Error("Change outside this month.");
    const [input, roster] = await Promise.all([loadPlanningInput(p.month), loadRoster(p.month)]);
    if (!roster) return { ok: false, error: "Generate the roster first." };
    if (roster.revision !== p.revision) {
      return { ok: false, conflict: true, error: CONFLICT_MESSAGE };
    }
    return done(await writeChanges(input, roster, p.changes, p.kind, p.summary));
  } catch (e) {
    if (e instanceof Error && e.message === "CONFLICT") {
      return { ok: false, conflict: true, error: CONFLICT_MESSAGE };
    }
    return fail(e);
  }
}

const leaveDecisionSchema = z.object({
  month: monthSchema,
  revision: z.number().int().nullable(),
  leave: z.object({
    id: z.string().optional(),
    employeeId: z.string().min(1),
    startDate: isoDate,
    endDate: isoDate,
    type: z.enum(["PLANNED", "SICK", "COMP_OFF"]),
    note: z.string().max(300).optional(),
  }),
  /** Extra roster changes the manager chose with the approval (auto-repair or a picked fix). */
  extraChanges: z.array(changeSchema).max(500).default([]),
  summary: z.string().max(500),
});

/** Approve a leave (new or pending) and, if a roster exists, apply it plus any chosen fixes in one step. */
export async function approveLeaveAction(raw: z.input<typeof leaveDecisionSchema>): Promise<ActionResult> {
  try {
    const p = leaveDecisionSchema.parse(raw);
    if (p.leave.endDate < p.leave.startDate) throw new Error("End date is before start date.");
    const roster = await loadRoster(p.month);
    const upsertLeave = async (tx: Prisma.TransactionClient) => {
      const data = {
        employeeId: p.leave.employeeId,
        startDate: toDbDate(p.leave.startDate),
        endDate: toDbDate(p.leave.endDate),
        type: p.leave.type,
        status: "APPROVED" as const,
        note: p.leave.note,
        decidedAt: new Date(),
      };
      if (p.leave.id) await tx.leave.update({ where: { id: p.leave.id }, data });
      else await tx.leave.create({ data });
    };

    if (!roster) {
      await prisma.$transaction(async (tx) => upsertLeave(tx));
      return done();
    }
    if (p.revision !== null && roster.revision !== p.revision) {
      return { ok: false, conflict: true, error: CONFLICT_MESSAGE };
    }
    const beforeInput = await loadPlanningInput(p.month);
    const input: PlanningInput = {
      ...beforeInput,
      leaves: [
        ...beforeInput.leaves.filter((l) => l.id !== p.leave.id),
        { id: p.leave.id ?? "new", employeeId: p.leave.employeeId, startDate: p.leave.startDate, endDate: p.leave.endDate, type: p.leave.type, status: "APPROVED" },
      ],
    };
    const state = p.leave.type === "COMP_OFF" ? "COMP_OFF" : "LEAVE";
    const leaveChanges: EntryChange[] = dateRange(p.leave.startDate, p.leave.endDate)
      .filter((d) => monthOf(d) === p.month)
      .map((date) => ({ employeeId: p.leave.employeeId, date, state, covers: [], locked: false }));
    const changes = [...leaveChanges, ...p.extraChanges.filter((c) => monthOf(c.date) === p.month)];
    const res = await writeChanges(input, roster, changes, "LEAVE_APPROVED", p.summary, upsertLeave, beforeInput);
    return done(res);
  } catch (e) {
    if (e instanceof Error && e.message === "CONFLICT") {
      return { ok: false, conflict: true, error: CONFLICT_MESSAGE };
    }
    return fail(e);
  }
}

const publishSchema = z.object({
  month: monthSchema,
  revision: z.number().int(),
  note: z.string().max(500).optional(),
  acceptKnownGaps: z.boolean().default(false),
});

/** Publishing is blocked while hard errors exist, unless the manager accepts them with a written note. */
export async function publishRosterAction(raw: z.input<typeof publishSchema>): Promise<ActionResult<{ version: number }>> {
  try {
    const p = publishSchema.parse(raw);
    const [input, roster] = await Promise.all([loadPlanningInput(p.month), loadRoster(p.month)]);
    if (!roster) return { ok: false, error: "Generate the roster first." };
    if (roster.revision !== p.revision) return { ok: false, conflict: true, error: "The roster changed. Reloaded the latest version." };
    const ctx = buildContext(input);
    const errors = countErrors(validate(ctx, completeEntries(ctx, roster.entries).entries));
    if (errors > 0 && (!p.acceptKnownGaps || !p.note?.trim())) {
      return { ok: false, error: `${errors} unresolved error(s). Fix them, or accept them with a note.` };
    }
    const version = roster.publishedVersion + 1;
    await prisma.$transaction(async (tx) => {
      const published = await tx.roster.updateMany({
        where: { id: roster.id, revision: roster.revision },
        data: {
          status: "PUBLISHED",
          publishedVersion: version,
          publishedAt: new Date(),
          publishNote: p.note?.trim() || null,
          hasUnpublishedChanges: false,
          revision: { increment: 1 },
        },
      });
      if (published.count === 0) throw new Error("CONFLICT");
      await tx.changeLog.create({
        data: {
          rosterId: roster.id,
          revision: roster.revision + 1,
          kind: "PUBLISH",
          summary: errors
            ? `Published v${version} with ${errors} accepted error${errors === 1 ? "" : "s"}. Note: ${p.note?.trim()}`
            : `Published v${version} with no errors.${p.note?.trim() ? ` Note: ${p.note.trim()}` : ""}`,
          errorsBefore: errors,
          errorsAfter: errors,
        },
      });
    });
    return done({ version });
  } catch (e) {
    if (e instanceof Error && e.message === "CONFLICT") return { ok: false, conflict: true, error: CONFLICT_MESSAGE };
    return fail(e);
  }
}

// ---------------------------------------------------------------- leaves

export async function createLeaveAction(raw: {
  employeeId: string;
  startDate: string;
  endDate: string;
  type: "PLANNED" | "SICK" | "COMP_OFF";
  note?: string;
}): Promise<ActionResult> {
  try {
    const p = z
      .object({ employeeId: z.string().min(1), startDate: isoDate, endDate: isoDate, type: z.enum(["PLANNED", "SICK", "COMP_OFF"]), note: z.string().max(300).optional() })
      .parse(raw);
    if (p.endDate < p.startDate) throw new Error("End date is before start date.");
    await prisma.leave.create({ data: { ...p, startDate: toDbDate(p.startDate), endDate: toDbDate(p.endDate), status: "PENDING" } });
    return done();
  } catch (e) {
    return fail(e);
  }
}

export async function rejectLeaveAction(id: string): Promise<ActionResult> {
  try {
    const rejected = await prisma.leave.updateMany({ where: { id, status: "PENDING" }, data: { status: "REJECTED", decidedAt: new Date() } });
    if (rejected.count === 0) throw new Error("Only a pending request can be rejected. Cancel approved leave instead.");
    return done();
  } catch (e) {
    return fail(e);
  }
}

/**
 * Cancel leave that is already approved (the person is coming in after all).
 * Every month that has a roster gets the leave days set back to the person's
 * normal state, then a repair pass limited to the affected weeks fixes any rest
 * rule that coming back to work breaks. Each month is one logged change.
 */
export async function cancelLeaveAction(id: string): Promise<ActionResult<{ daysRestored: number; errorsAfter: number | null }>> {
  try {
    const leave = await prisma.leave.findUniqueOrThrow({ where: { id }, include: { employee: { select: { name: true } } } });
    if (leave.status !== "APPROVED") throw new Error("Only approved leave can be cancelled.");
    const start = fromDbDate(leave.startDate);
    const end = fromDbDate(leave.endDate);
    const months = [...new Set(dateRange(start, end).map(monthOf))];
    const markCancelled = async (tx: Prisma.TransactionClient) => {
      const updated = await tx.leave.updateMany({ where: { id, status: "APPROVED" }, data: { status: "CANCELLED", decidedAt: new Date() } });
      if (updated.count === 0) throw new Error("CONFLICT");
    };

    let marked = false;
    let daysRestored = 0;
    let errorsAfter: number | null = null;
    for (const month of months) {
      const roster = await loadRoster(month);
      if (!roster) continue;
      const beforeInput = await loadPlanningInput(month);
      const input: PlanningInput = { ...beforeInput, leaves: beforeInput.leaves.filter((l) => l.id !== id) };
      const ctx = buildContext(input);
      const current = toEntryMap(completeEntries(ctx, roster.entries).entries);
      const restored: EntryChange[] = dateRange(start, end)
        .filter((d) => monthOf(d) === month)
        .filter((d) => {
          const s = current.get(`${leave.employeeId}|${d}`)?.state;
          return s === "LEAVE" || s === "COMP_OFF";
        })
        .map((date) => ({ employeeId: leave.employeeId, date, state: baseState(ctx, leave.employeeId, date).state, covers: [], locked: false }));
      if (restored.length === 0) continue;

      const next = applyChanges(current, restored, "MANUAL");
      const touched = new Set(restored.map((c) => mondayOf(c.date)));
      const scope = new Set(ctx.weeks.filter((w) => touched.has(w.key)).flatMap((w) => w.days));
      const repairChanges = diffEntries(next, repair(ctx, next, { scope }).entries);
      const changes = [...restored, ...repairChanges];
      const summary = `Cancelled ${leave.employee.name}'s leave: ${restored.length} day${restored.length === 1 ? "" : "s"} back on the roster${repairChanges.length ? `, ${repairChanges.length} cell${repairChanges.length === 1 ? "" : "s"} adjusted by auto-repair` : ""}.`;
      const res = await writeChanges(input, roster, changes, "LEAVE_CANCELLED", summary, marked ? undefined : markCancelled, beforeInput);
      marked = true;
      daysRestored += restored.length;
      errorsAfter = res.errorsAfter;
    }
    if (!marked) await prisma.$transaction(async (tx) => markCancelled(tx));
    return done({ daysRestored, errorsAfter });
  } catch (e) {
    if (e instanceof Error && e.message === "CONFLICT") return { ok: false, conflict: true, error: "This leave or roster changed meanwhile. Reload and try again." };
    return fail(e);
  }
}

export async function deleteLeaveAction(id: string): Promise<ActionResult> {
  try {
    const leave = await prisma.leave.findUniqueOrThrow({ where: { id } });
    if (leave.status === "APPROVED") throw new Error("Approved leave is already on the roster. Reject or edit the roster cells instead.");
    await prisma.leave.delete({ where: { id } });
    return done();
  } catch (e) {
    return fail(e);
  }
}

// ---------------------------------------------------------------- setup

const weekdays = z.array(z.number().int().min(0).max(6));

const employeeSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(2, "Name is too short").max(80),
  podId: z.string().nullable(),
  weeklyOffsPerWeek: z.number().int().min(0).max(3),
  maxConsecutiveWorkDays: z.number().int().min(1).max(13),
  preferredOffWeekdays: weekdays,
  active: z.boolean(),
});

export async function saveEmployeeAction(raw: z.input<typeof employeeSchema>): Promise<ActionResult> {
  try {
    const { id, ...data } = employeeSchema.parse(raw);
    if (id) {
      await prisma.employee.update({ where: { id }, data });
    } else {
      const count = await prisma.employee.count();
      let n = count + 1;
      while (await prisma.employee.findUnique({ where: { code: `EMP-${String(n).padStart(3, "0")}` } })) n++;
      await prisma.employee.create({ data: { ...data, code: `EMP-${String(n).padStart(3, "0")}` } });
    }
    return done();
  } catch (e) {
    return fail(e);
  }
}

export async function deleteEmployeeAction(id: string): Promise<ActionResult> {
  try {
    await prisma.employee.delete({ where: { id } });
    return done();
  } catch (e) {
    return fail(e);
  }
}

export async function savePodAction(raw: { id?: string; name: string; leadId: string | null }): Promise<ActionResult> {
  try {
    const p = z.object({ id: z.string().optional(), name: z.string().trim().min(2, "Pod name is too short").max(60), leadId: z.string().nullable() }).parse(raw);
    await prisma.$transaction(async (tx) => {
      if (p.leadId) await tx.pod.updateMany({ where: { leadId: p.leadId, NOT: { id: p.id ?? "" } }, data: { leadId: null } });
      const pod = p.id
        ? await tx.pod.update({ where: { id: p.id }, data: { name: p.name, leadId: p.leadId } })
        : await tx.pod.create({ data: { name: p.name, leadId: p.leadId } });
      if (p.leadId) await tx.employee.update({ where: { id: p.leadId }, data: { podId: pod.id } });
    });
    return done();
  } catch (e) {
    return fail(e);
  }
}

export async function deletePodAction(id: string): Promise<ActionResult> {
  try {
    await prisma.pod.delete({ where: { id } });
    return done();
  } catch (e) {
    return fail(e);
  }
}

export async function saveBrandAction(raw: { id?: string; name: string; active: boolean }): Promise<ActionResult<{ id: string }>> {
  try {
    const p = z.object({ id: z.string().optional(), name: z.string().trim().min(2, "Brand name is too short").max(60), active: z.boolean() }).parse(raw);
    const b = p.id
      ? await prisma.brand.update({ where: { id: p.id }, data: { name: p.name, active: p.active } })
      : await prisma.brand.create({ data: { name: p.name, active: p.active } });
    return done({ id: b.id });
  } catch (e) {
    return fail(e);
  }
}

export async function deleteBrandAction(id: string): Promise<ActionResult> {
  try {
    await prisma.brand.delete({ where: { id } });
    return done();
  } catch (e) {
    return fail(e);
  }
}

const processSchema = z.object({
  id: z.string().optional(),
  brandId: z.string().min(1),
  name: z.string().trim().min(2, "Process name is too short").max(40),
  operatingWeekdays: weekdays.min(1, "Pick at least one operating day"),
  operatesOnHolidays: z.boolean(),
  minStaff: z.number().int().min(1, "At least 1 person is needed").max(10, "At most 10 people"),
  active: z.boolean(),
  primaries: z.array(z.string()),
  backups: z.array(z.string()),
});

/** Saves a process and its team in one go. A person cannot be both primary and backup on one process. */
export async function saveProcessAction(raw: z.input<typeof processSchema>): Promise<ActionResult> {
  try {
    const { id, primaries, backups, ...data } = processSchema.parse(raw);
    const backupOnly = backups.filter((b) => !primaries.includes(b));
    await prisma.$transaction(async (tx) => {
      const proc = id ? await tx.process.update({ where: { id }, data }) : await tx.process.create({ data });
      await tx.assignment.deleteMany({ where: { processId: proc.id } });
      await tx.assignment.createMany({
        data: [
          ...primaries.map((employeeId) => ({ employeeId, processId: proc.id, role: "PRIMARY" as const })),
          ...backupOnly.map((employeeId) => ({ employeeId, processId: proc.id, role: "BACKUP" as const })),
        ],
      });
    });
    return done();
  } catch (e) {
    return fail(e);
  }
}

export async function deleteProcessAction(id: string): Promise<ActionResult> {
  try {
    await prisma.process.delete({ where: { id } });
    return done();
  } catch (e) {
    return fail(e);
  }
}

/** One-click fix for a structural risk: make someone the backup on every process of a brand. */
export async function addBrandBackupAction(brandId: string, employeeId: string): Promise<ActionResult> {
  try {
    const procs = await prisma.process.findMany({ where: { brandId } });
    await prisma.$transaction(
      procs.map((p) =>
        prisma.assignment.upsert({
          where: { employeeId_processId: { employeeId, processId: p.id } },
          create: { employeeId, processId: p.id, role: "BACKUP" },
          update: {},
        }),
      ),
    );
    return done();
  } catch (e) {
    return fail(e);
  }
}

export async function saveHolidayAction(raw: { date: string; name: string }): Promise<ActionResult> {
  try {
    const p = z.object({ date: isoDate, name: z.string().trim().min(2, "Holiday name is too short").max(60) }).parse(raw);
    await prisma.holiday.upsert({ where: { date: toDbDate(p.date) }, create: { date: toDbDate(p.date), name: p.name }, update: { name: p.name } });
    return done();
  } catch (e) {
    return fail(e);
  }
}

export async function deleteHolidayAction(id: string): Promise<ActionResult> {
  try {
    await prisma.holiday.delete({ where: { id } });
    return done();
  } catch (e) {
    return fail(e);
  }
}

export async function saveDayRuleAction(raw: {
  processId: string;
  date: string;
  operates: boolean | null;
  minStaff: number | null;
  note: string;
}): Promise<ActionResult> {
  try {
    const p = z
      .object({ processId: z.string().min(1), date: isoDate, operates: z.boolean().nullable(), minStaff: z.number().int().min(1).max(10).nullable(), note: z.string().max(120) })
      .parse(raw);
    if (p.operates === null && p.minStaff === null) throw new Error("Set a headcount or open/closed.");
    const data = { operates: p.operates, minStaff: p.minStaff, note: p.note || null };
    await prisma.processDayRule.upsert({
      where: { processId_date: { processId: p.processId, date: toDbDate(p.date) } },
      create: { processId: p.processId, date: toDbDate(p.date), ...data },
      update: data,
    });
    return done();
  } catch (e) {
    return fail(e);
  }
}

export async function deleteDayRuleAction(id: string): Promise<ActionResult> {
  try {
    await prisma.processDayRule.delete({ where: { id } });
    return done();
  } catch (e) {
    return fail(e);
  }
}

export async function resetDemoAction(): Promise<ActionResult> {
  try {
    if (process.env.ALLOW_DEMO_RESET !== "true") throw new Error("Demo reset is turned off on this deployment.");
    await seedDemo(prisma);
    return done();
  } catch (e) {
    return fail(e);
  }
}
