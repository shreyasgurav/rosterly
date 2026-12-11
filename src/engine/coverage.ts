import { entryKey, type Context, type EntryMap } from "./context";
import type { ISODate, RosterEntry } from "./types";

/**
 * Coverage = who is actually on a process on a given day.
 *
 * A person counts toward a process on a day when they are WORKING and either
 *   - they are a PRIMARY on that process, or
 *   - the process is listed in that day's `covers` (backup or borrowed cover).
 * A backup who is merely working on their own brand does NOT count. Cover has
 * to be rostered explicitly, so the roster always says who is doing what.
 */

export interface ProcessDay {
  processId: string;
  date: ISODate;
  operates: boolean;
  need: number;
  have: number;
  primaries: string[];
  coverers: string[];
}

export type CoverageStatus = "CLOSED" | "GAP" | "TIGHT" | "OK";

export function statusOf(pd: Pick<ProcessDay, "operates" | "need" | "have">): CoverageStatus {
  if (!pd.operates) return "CLOSED";
  if (pd.have < pd.need) return "GAP";
  if (pd.have === pd.need) return "TIGHT";
  return "OK";
}

export class Coverage {
  private coverersByKey = new Map<string, string[]>();
  constructor(
    private ctx: Context,
    private entries: EntryMap,
  ) {
    for (const e of entries.values()) {
      if (e.state !== "WORKING" || e.covers.length === 0) continue;
      for (const p of e.covers) {
        const k = `${p}|${e.date}`;
        if (!this.coverersByKey.has(k)) this.coverersByKey.set(k, []);
        this.coverersByKey.get(k)!.push(e.employeeId);
      }
    }
  }

  at(processId: string, date: ISODate): ProcessDay {
    const r = this.ctx.req(processId, date);
    const primaries = (this.ctx.primariesOf.get(processId) ?? []).filter(
      (id) => this.entries.get(entryKey(id, date))?.state === "WORKING",
    );
    const coverers = (this.coverersByKey.get(`${processId}|${date}`) ?? []).filter((id) => !primaries.includes(id));
    return {
      processId,
      date,
      operates: r.operates,
      need: r.minStaff,
      have: primaries.length + coverers.length,
      primaries,
      coverers,
    };
  }
}

/** Brands a person is covering today that are not already their own brand. */
export function coveredBrands(ctx: Context, entry: RosterEntry): string[] {
  if (entry.covers.length === 0) return [];
  const own = new Set((ctx.primaryProcsOf.get(entry.employeeId) ?? []).map((p) => ctx.process.get(p)!.brandId));
  const out = new Set<string>();
  for (const pid of entry.covers) {
    const p = ctx.process.get(pid);
    if (p && !own.has(p.brandId)) out.add(p.brandId);
  }
  return [...out];
}
