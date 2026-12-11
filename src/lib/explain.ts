import "server-only";
import { calendarLabel } from "@/engine/calendar";
import { entryKey, isFloater, type Context, type EntryMap } from "@/engine/context";
import { formatDay, WEEKDAY_LONG } from "@/engine/dates";
import type { Risk } from "@/engine/feasibility";
import { streakBefore } from "@/engine/rest";
import type { Suggestion } from "@/engine/suggestions";
import type { Issue } from "@/engine/types";

/**
 * AI explanations.
 *
 * The engine decides everything. The model is only given a small JSON of facts
 * the engine already computed (who is assigned, who is off and why, the
 * requirement, the ranked fixes) and asked to say it in plain English. It
 * cannot change the roster, and it is told to use only these facts.
 * Without an API key, or if the call fails, a template explanation is built
 * from the same facts, so the screen always works.
 */

export type Facts = Record<string, unknown>;

const STATE_WORDS: Record<string, string> = {
  WORKING: "working",
  WEEKLY_OFF: "on weekly off",
  PUBLIC_HOLIDAY: "off for the public holiday",
  LEAVE: "on approved leave",
  COMP_OFF: "on a comp-off",
  NON_OPERATING: "off because their own processes are closed",
};

export function issueFacts(ctx: Context, entries: EntryMap, issue: Issue, fixes: Suggestion[]): Facts {
  const base: Facts = {
    rule: issue.rule,
    severity: issue.severity,
    summary: issue.title,
    detail: issue.message,
    date: issue.date ? formatDay(issue.date) : undefined,
    holiday: issue.date ? ctx.holidays.get(issue.date) : undefined,
    fixes: fixes.slice(0, 3).map((f) => ({
      fix: f.title,
      how: f.detail,
      closesTheGap: f.resolves,
      newErrorsCreated: Math.max(0, f.errorDelta + (f.resolves ? 1 : 0)),
      sideEffects: f.newIssues.map((n) => n.title),
      automatic: f.auto,
    })),
  };
  if (issue.rule !== "COVERAGE_GAP" || !issue.brandId || !issue.date) return base;

  const date = issue.date;
  const brand = ctx.brand.get(issue.brandId)!;
  const procs = (issue.data?.processes ?? []) as { processId: string; name: string; have: number; need: number }[];
  const team = [...new Set(procs.flatMap((p) => ctx.primariesOf.get(p.processId) ?? []))];
  const backups = [...new Set(procs.flatMap((p) => ctx.backupsOf.get(p.processId) ?? []))];
  const person = (id: string) => {
    const e = ctx.employee.get(id)!;
    const entry = entries.get(entryKey(id, date));
    return {
      name: e.name,
      status: STATE_WORDS[entry?.state ?? "WORKING"],
      coveringOtherBrands: (entry?.covers ?? [])
        .map((p) => ctx.process.get(p))
        .filter((p) => p && p.brandId !== brand.id)
        .map((p) => ctx.brand.get(p!.brandId)!.name),
      daysWorkedInARowBefore: streakBefore(ctx, entries, id, date),
      maxDaysInARow: e.maxConsecutiveWorkDays,
      preferredOff: e.preferredOffWeekdays.map((d) => WEEKDAY_LONG[d]),
      ownProcessesRunThatDay: isFloater(ctx, id) ? "floater" : ctx.hasDuty(id, date),
    };
  };
  return {
    ...base,
    brand: brand.name,
    shortProcesses: procs.map((p) => ({
      process: p.name,
      staffed: p.have,
      required: p.need,
      calendar: calendarLabel(ctx.process.get(p.processId)!),
    })),
    singlePersonBrand: team.length === 1,
    runsSevenDays: procs.some((p) => ctx.process.get(p.processId)!.operatingWeekdays.length === 7),
    assignedTeam: team.map(person),
    designatedBackups: backups.map(person),
  };
}

export function riskFacts(ctx: Context, risk: Risk): Facts {
  return {
    kind: risk.kind,
    level: risk.level,
    brand: ctx.brand.get(risk.brandId)?.name,
    processes: risk.processIds.map((p) => {
      const proc = ctx.process.get(p)!;
      return { process: proc.name, calendar: calendarLabel(proc), required: proc.minStaff };
    }),
    team: risk.employeeIds.map((id) => ctx.employee.get(id)?.name),
    expectedUncoveredDays: risk.expectedGapDays,
    summary: risk.title,
    detail: risk.message,
    recommendation: risk.recommendation,
    suggestedBackups: risk.candidates.map((c) => `${c.name} (${c.reason})`),
  };
}

// ---------------------------------------------------------------- template fallback

export function templateExplanation(f: Facts): string {
  const fixes = (f.fixes ?? []) as { fix: string; how: string; closesTheGap: boolean; newErrorsCreated: number }[];
  const best = fixes.find((x) => x.closesTheGap) ?? fixes[0];
  const fixLine = best
    ? ` The least disruptive fix is to ${best.fix.charAt(0).toLowerCase() + best.fix.slice(1)}: ${best.how}${best.newErrorsCreated === 0 ? " It creates no new errors." : ` It creates ${best.newErrorsCreated} new error(s), so check them first.`}`
    : "";

  if (f.kind) {
    // Structural risk from the feasibility check.
    return `${f.detail} ${f.recommendation}${(f.suggestedBackups as string[]).length ? ` Good candidates: ${(f.suggestedBackups as string[]).slice(0, 2).join("; ")}.` : ""}`;
  }

  if (f.rule === "COVERAGE_GAP") {
    const team = (f.assignedTeam ?? []) as { name: string; status: string; daysWorkedInARowBefore: number; maxDaysInARow: number }[];
    const backups = (f.designatedBackups ?? []) as { name: string; status: string; ownProcessesRunThatDay: boolean | string }[];
    const short = (f.shortProcesses as { process: string; staffed: number; required: number }[])
      .map((p) => `${p.process} (${p.staffed} of ${p.required})`)
      .join(" and ");
    const who = team.length === 0 ? "nobody is assigned" : team.map((t) => `${t.name} is ${t.status}`).join(", ");
    let why = "";
    if (f.singlePersonBrand && f.runsSevenDays && team[0]?.status === "on weekly off") {
      why = ` ${team[0].name} is the only person on a process that runs every day, so every weekly off leaves a gap unless someone covers.`;
    }
    const backupLine =
      backups.length === 0
        ? " There is no designated backup for this brand."
        : ` Backup ${backups.map((b) => `${b.name} is ${b.status}`).join(", ")}.`;
    const tail = best ? fixLine : " No cover option works for this day, so this needs a manager decision or a new backup in Setup.";
    return `${f.brand} is short on ${short} on ${f.date} because ${who}.${why}${backupLine}${tail}`;
  }

  return `${f.detail}${fixLine}`;
}

// ---------------------------------------------------------------- LLM

type Explanation = { text: string; source: "openai" | "template" };
const cache = new Map<string, Explanation>();

const INSTRUCTIONS = `You explain staff rostering conflicts to an operations manager.
Write 2 or 3 short sentences in plain English.
Use ONLY the facts in the JSON. Never invent names, dates, numbers or fixes.
Say why the conflict exists, then name the least disruptive fix from the "fixes" list (prefer one that closes the gap and creates no new errors) and why.
If there are no fixes, say what decision the manager has to make.
No preamble, no bullet points, no markdown, no em dashes.`;

async function callOpenAI(facts: Facts, signal: AbortSignal): Promise<string | null> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  const model = process.env.OPENAI_MODEL || "gpt-4.1-mini";
  // Reasoning models (o-series, gpt-5) only accept the default temperature.
  const fixedTemperature = /^(o\d|gpt-5)/.test(model);
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: INSTRUCTIONS },
        { role: "user", content: JSON.stringify(facts) },
      ],
      max_completion_tokens: fixedTemperature ? 2000 : 300,
      ...(fixedTemperature ? {} : { temperature: 0.2 }),
    }),
    signal,
  });
  if (!res.ok) throw new Error(`OpenAI ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const json = await res.json();
  return (json?.choices?.[0]?.message?.content as string | undefined)?.trim() || null;
}

export async function explain(facts: Facts): Promise<Explanation> {
  const key = JSON.stringify(facts);
  const hit = cache.get(key);
  if (hit) return hit;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const text = await callOpenAI(facts, controller.signal);
    if (text) return remember(key, { text: clean(text), source: "openai" });
  } catch (err) {
    // The model is optional. Log it and fall back to the template.
    console.error("AI explanation failed:", err instanceof Error ? err.message : err);
  } finally {
    clearTimeout(timer);
  }
  return { text: templateExplanation(facts), source: "template" };
}

function clean(text: string) {
  return text.replace(/\s*[\u2014\u2013]\s*/g, ", ").replace(/\*\*/g, "").trim();
}

function remember(key: string, value: Explanation): Explanation {
  if (cache.size > 500) cache.clear();
  cache.set(key, value);
  return value;
}
