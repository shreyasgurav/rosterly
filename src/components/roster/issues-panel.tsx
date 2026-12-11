"use client";

import { CheckCircle2, ChevronRight, Sparkles, Wrench, X } from "lucide-react";
import { useMemo, useState } from "react";
import { formatDay } from "@/engine/dates";
import { suggestFixes, type Suggestion } from "@/engine/suggestions";
import { RULES } from "@/engine/validator";
import type { Issue, Severity } from "@/engine/types";
import { useToast } from "../toast";
import { Badge, Button, cn, Segmented } from "../ui";
import { useRoster } from "./model";

const RULE_LABEL = new Map(RULES.map((r) => [r.code, r]));

export function IssuesPanel({ scoped, scopeLabel }: { scoped: Issue[]; scopeLabel?: string }) {
  const m = useRoster();
  const [tab, setTab] = useState<Severity>("ERROR");
  const dateFiltered = m.focus.date ? scoped.filter((i) => i.date === m.focus.date || i.dates?.includes(m.focus.date!)) : scoped;
  const bySeverity = (s: Severity) => dateFiltered.filter((i) => i.severity === s);
  const visible = bySeverity(tab);

  const groups = useMemo(() => {
    const g = new Map<string, Issue[]>();
    for (const i of visible) {
      const label = RULE_LABEL.get(i.rule)?.label ?? i.rule;
      if (!g.has(label)) g.set(label, []);
      g.get(label)!.push(i);
    }
    return [...g.entries()];
  }, [visible]);

  return (
    <aside className="flex h-full w-[340px] shrink-0 flex-col border-l border-neutral-100 bg-white">
      <div className="space-y-3 border-b border-neutral-100 px-4 py-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-neutral-900">Issues</h2>
          {scopeLabel && <span className="truncate text-xs text-neutral-400">{scopeLabel}</span>}
        </div>
        <Segmented
          size="sm"
          value={tab}
          onChange={setTab}
          options={[
            { value: "ERROR", label: "Problems", count: bySeverity("ERROR").length },
            { value: "WARNING", label: "Warnings", count: bySeverity("WARNING").length },
            { value: "INFO", label: "Notes", count: bySeverity("INFO").length },
          ]}
        />
        {m.focus.date && (
          <div className="flex items-center justify-between rounded-lg bg-neutral-100 px-2.5 py-1.5 text-xs text-neutral-700">
            Only {formatDay(m.focus.date)}
            <button onClick={() => m.setFocus({})} className="rounded p-0.5 hover:bg-neutral-200" aria-label="Clear date filter">
              <X className="size-3" />
            </button>
          </div>
        )}
      </div>
      <div className="scrollbar-thin flex-1 overflow-y-auto">
        {visible.length === 0 && (
          <div className="flex flex-col items-center px-6 py-12 text-center">
            <CheckCircle2 className="mb-2 size-5 text-emerald-500" strokeWidth={1.5} />
            <p className="text-sm font-medium">{tab === "ERROR" ? "No problems" : tab === "WARNING" ? "No warnings" : "Nothing to note"}</p>
            <p className="mt-1 text-xs text-neutral-500">
              {tab === "ERROR" ? "Coverage, leave, rest and weekly offs all check out here." : "Edits are re-checked instantly."}
            </p>
          </div>
        )}
        {groups.map(([label, list]) => (
          <div key={label}>
            <div className="sticky top-0 z-10 flex items-center justify-between bg-white/95 px-4 pb-1 pt-3 text-xs text-neutral-400 backdrop-blur">
              {label}
              <span className="tabular-nums">{list.length}</span>
            </div>
            {list.slice(0, 60).map((i) => (
              <IssueItem key={i.id} issue={i} />
            ))}
            {list.length > 60 && <div className="px-4 py-2 text-xs text-neutral-500">{list.length - 60} more not shown</div>}
          </div>
        ))}
      </div>
    </aside>
  );
}

function IssueItem({ issue }: { issue: Issue }) {
  const m = useRoster();
  const toast = useToast();
  const open = m.focus.issueId === issue.id;
  const [fixes, setFixes] = useState<Suggestion[] | null>(null);
  const [explanation, setExplanation] = useState<{ text: string; source: string } | null>(null);
  const [loading, setLoading] = useState<"fix" | "explain" | null>(null);
  const [applying, setApplying] = useState<string | null>(null);

  const toggle = () => {
    if (open) return m.setFocus({});
    m.setFocus({ issueId: issue.id, date: issue.date, employeeIds: issue.employeeIds });
  };

  const loadFixes = () => {
    setLoading("fix");
    // Runs the real engine in the browser: every option is applied to a copy and re-validated.
    setTimeout(() => {
      setFixes(suggestFixes(m.ctx, m.entries, issue, { baseIssues: m.issues, limit: 5 }));
      setLoading(null);
    }, 0);
  };

  const explain = async () => {
    setLoading("explain");
    try {
      const res = await fetch("/api/explain", { method: "POST", body: JSON.stringify({ month: m.month, issueId: issue.id }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setExplanation(json);
    } catch (e) {
      toast({ tone: "error", title: "Could not explain", body: (e as Error).message });
    } finally {
      setLoading(null);
    }
  };

  return (
    <div className={cn("mx-2 rounded-xl", open && "bg-neutral-50")}>
      <button onClick={toggle} className="flex w-full gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-neutral-50">
        <span
          className={cn(
            "mt-1.5 size-1.5 shrink-0 rounded-full",
            issue.severity === "ERROR" ? "bg-red-500" : issue.severity === "WARNING" ? "bg-amber-400" : "bg-neutral-300",
          )}
        />
        <div className="min-w-0 flex-1">
          <div className="text-[13px] leading-snug text-neutral-900">{issue.title}</div>
          <div className={cn("mt-0.5 text-xs leading-snug text-neutral-500", !open && "line-clamp-1")}>{issue.message}</div>
        </div>
        <ChevronRight className={cn("mt-0.5 size-4 shrink-0 text-neutral-300 transition", open && "rotate-90")} />
      </button>
      {open && (
        <div className="animate-in space-y-2.5 px-3 pb-3 pl-7">
          {!m.readOnly && issue.severity !== "INFO" && (
            <div className="flex gap-2">
              <Button size="sm" variant="primary" onClick={loadFixes} loading={loading === "fix"}>
                <Wrench className="size-3.5" strokeWidth={1.5} /> Show fixes
              </Button>
              <Button size="sm" variant="ghost" onClick={explain} loading={loading === "explain"}>
                <Sparkles className="size-3.5" strokeWidth={1.5} /> Explain
              </Button>
            </div>
          )}
          {explanation && (
            <div className="rounded-xl border border-neutral-200/80 bg-white p-3 text-[13px] leading-relaxed text-neutral-700">
              <div className="mb-1 flex items-center gap-1.5 text-xs text-neutral-400">
                <Sparkles className="size-3" strokeWidth={1.5} /> {explanation.source === "template" ? "Explanation" : "AI explanation"}
              </div>
              {explanation.text}
            </div>
          )}
          {fixes && fixes.length === 0 && (
            <p className="rounded-xl border border-neutral-200/80 bg-white p-3 text-xs leading-relaxed text-neutral-600">
              No change inside this week fixes it without breaking another hard rule. This needs a decision: add a backup in Setup, or accept the gap when publishing.
            </p>
          )}
          {fixes?.map((f, idx) => (
            <div key={f.id} className="rounded-xl border border-neutral-200/80 bg-white p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  {idx === 0 && f.changes.length > 0 && <div className="mb-0.5 text-[11px] text-neutral-400">Recommended</div>}
                  <div className="text-[13px] font-medium leading-snug text-neutral-900">{f.title}</div>
                  <div className="mt-0.5 text-xs leading-snug text-neutral-500">{f.detail}</div>
                </div>
                {f.changes.length > 0 && (
                  <Button
                    size="xs"
                    variant={idx === 0 ? "primary" : "secondary"}
                    loading={applying === f.id}
                    onClick={async () => {
                      setApplying(f.id);
                      const ok = await m.apply(f.changes, "FIX", `${f.title} (fix for: ${issue.title})`);
                      setApplying(null);
                      if (ok) setFixes(null);
                    }}
                  >
                    Apply
                  </Button>
                )}
              </div>
              <div className="mt-2 flex flex-wrap gap-1">
                {f.resolves && <Badge tone="green">Fixes it</Badge>}
                {!f.resolves && f.shortfallDelta < 0 && <Badge tone="amber">Partly fixes</Badge>}
                {f.changes.length > 0 && f.newIssues.filter((n) => n.severity === "ERROR").length === 0 && <Badge tone="gray">No new problems</Badge>}
                {f.newIssues.slice(0, 2).map((n) => (
                  <Badge key={n.id} tone={n.severity === "ERROR" ? "red" : "amber"}>
                    {n.title}
                  </Badge>
                ))}
                {f.newIssues.length > 2 && <Badge tone="gray">+{f.newIssues.length - 2} more</Badge>}
                {!f.auto && f.changes.length > 0 && <Badge tone="gray">Your call</Badge>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
