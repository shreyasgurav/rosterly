"use client";

import { AlertTriangle, CheckCircle2, ChevronRight, CircleAlert, Info, Sparkles, Wrench, X } from "lucide-react";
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
    <aside className="flex h-full w-[340px] shrink-0 flex-col border-l border-zinc-200 bg-white">
      <div className="space-y-2.5 border-b border-zinc-100 px-4 py-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Issues</h2>
          {scopeLabel && <span className="truncate text-xs text-zinc-500">{scopeLabel}</span>}
        </div>
        <Segmented
          size="sm"
          value={tab}
          onChange={setTab}
          options={[
            { value: "ERROR", label: "Errors", count: bySeverity("ERROR").length },
            { value: "WARNING", label: "Warnings", count: bySeverity("WARNING").length },
            { value: "INFO", label: "Info", count: bySeverity("INFO").length },
          ]}
        />
        {m.focus.date && (
          <div className="flex items-center justify-between rounded-md bg-indigo-50 px-2 py-1 text-xs text-indigo-700">
            Showing {formatDay(m.focus.date)}
            <button onClick={() => m.setFocus({})} className="rounded p-0.5 hover:bg-indigo-100" aria-label="Clear date filter">
              <X className="size-3" />
            </button>
          </div>
        )}
      </div>
      <div className="scrollbar-thin flex-1 overflow-y-auto">
        {visible.length === 0 && (
          <div className="flex flex-col items-center px-6 py-12 text-center">
            <CheckCircle2 className="mb-2 size-6 text-emerald-500" />
            <p className="text-sm font-medium">{tab === "ERROR" ? "No hard-rule violations" : tab === "WARNING" ? "No warnings" : "Nothing to note"}</p>
            <p className="mt-1 text-xs text-zinc-500">
              {tab === "ERROR" ? "Coverage, leave, rest and weekly offs all check out here." : "Edits are re-checked instantly."}
            </p>
          </div>
        )}
        {groups.map(([label, list]) => (
          <div key={label}>
            <div className="sticky top-0 z-10 flex items-center justify-between bg-zinc-50/95 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-500 backdrop-blur">
              {label}
              <span className="tabular-nums">{list.length}</span>
            </div>
            {list.slice(0, 60).map((i) => (
              <IssueItem key={i.id} issue={i} />
            ))}
            {list.length > 60 && <div className="px-4 py-2 text-xs text-zinc-500">{list.length - 60} more not shown</div>}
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

  const Icon = issue.severity === "ERROR" ? CircleAlert : issue.severity === "WARNING" ? AlertTriangle : Info;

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
    <div className={cn("border-b border-zinc-100", open && "bg-zinc-50/80")}>
      <button onClick={toggle} className="flex w-full gap-2.5 px-4 py-2.5 text-left hover:bg-zinc-50">
        <Icon
          className={cn(
            "mt-0.5 size-4 shrink-0",
            issue.severity === "ERROR" ? "text-red-500" : issue.severity === "WARNING" ? "text-amber-500" : "text-sky-500",
          )}
        />
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium leading-snug text-zinc-800">{issue.title}</div>
          <div className={cn("mt-0.5 text-xs leading-snug text-zinc-500", !open && "line-clamp-2")}>{issue.message}</div>
        </div>
        <ChevronRight className={cn("mt-0.5 size-4 shrink-0 text-zinc-300 transition", open && "rotate-90")} />
      </button>
      {open && (
        <div className="animate-in space-y-2.5 px-4 pb-3 pl-10">
          {!m.readOnly && issue.severity !== "INFO" && (
            <div className="flex gap-2">
              <Button size="xs" variant="secondary" onClick={loadFixes} loading={loading === "fix"}>
                <Wrench className="size-3.5" /> Fix options
              </Button>
              <Button size="xs" variant="ghost" onClick={explain} loading={loading === "explain"}>
                <Sparkles className="size-3.5" /> Explain
              </Button>
            </div>
          )}
          {explanation && (
            <div className="rounded-lg border border-indigo-100 bg-indigo-50/70 p-2.5 text-[12.5px] leading-relaxed text-zinc-700">
              <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-indigo-600">
                <Sparkles className="size-3" /> {explanation.source === "template" ? "Explanation (template)" : "AI explanation"}
              </div>
              {explanation.text}
            </div>
          )}
          {fixes && fixes.length === 0 && (
            <p className="rounded-lg bg-zinc-100 p-2.5 text-xs text-zinc-600">
              No change inside this week fixes it without breaking another hard rule. This needs a decision: add a backup in Setup, or accept the gap when publishing.
            </p>
          )}
          {fixes?.map((f, idx) => (
            <div key={f.id} className="rounded-lg border border-zinc-200 bg-white p-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[12.5px] font-medium">
                    {idx === 0 && f.changes.length > 0 && <span className="mr-1 text-indigo-600">Best:</span>}
                    {f.title}
                  </div>
                  <div className="mt-0.5 text-[11.5px] text-zinc-500">{f.detail}</div>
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
              <div className="mt-1.5 flex flex-wrap gap-1">
                {f.resolves && <Badge tone="green">Closes this issue</Badge>}
                {!f.resolves && f.shortfallDelta < 0 && <Badge tone="amber">Partly fixes</Badge>}
                {f.changes.length > 0 && f.newIssues.filter((n) => n.severity === "ERROR").length === 0 && <Badge tone="gray">No new errors</Badge>}
                {f.newIssues.map((n) => (
                  <Badge key={n.id} tone={n.severity === "ERROR" ? "red" : "amber"}>
                    {n.title}
                  </Badge>
                ))}
                {!f.auto && f.changes.length > 0 && <Badge tone="violet">Manager decision</Badge>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
