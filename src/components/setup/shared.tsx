"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import type { ActionResult } from "@/app/actions";
import { WEEKDAY_SHORT } from "@/engine/dates";
import { useToast } from "../toast";
import { cn } from "../ui";

export interface PersonOption {
  id: string;
  name: string;
  podName: string;
}

/** Runs a server action, shows a toast, refreshes server data. */
export function useAction() {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<ActionResult<unknown>>, success: string, after?: () => void) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) {
        toast({ tone: "error", title: "Not saved", body: r.error });
        return;
      }
      toast({ tone: "success", title: success });
      after?.();
      router.refresh();
    });
  return { pending, run };
}

export function WeekdayPicker({ value, onChange }: { value: number[]; onChange: (v: number[]) => void }) {
  return (
    <div className="flex gap-1">
      {WEEKDAY_SHORT.map((w, i) => {
        const on = value.includes(i);
        return (
          <button
            type="button"
            key={w}
            onClick={() => onChange(on ? value.filter((d) => d !== i) : [...value, i].sort())}
            className={cn(
              "h-8 w-10 rounded-md text-xs font-medium ring-1 ring-inset transition",
              on ? "bg-neutral-900 text-white ring-neutral-900" : "bg-white text-neutral-600 ring-neutral-200 hover:bg-neutral-50",
            )}
          >
            {w}
          </button>
        );
      })}
    </div>
  );
}

export function PeoplePicker({
  people,
  value,
  onChange,
  disabled = [],
  height = "h-40",
}: {
  people: PersonOption[];
  value: string[];
  onChange: (v: string[]) => void;
  disabled?: string[];
  height?: string;
}) {
  const [q, setQ] = useState("");
  const list = useMemo(
    () => people.filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase()) || p.podName.toLowerCase().includes(q.toLowerCase())),
    [people, q],
  );
  return (
    <div className="rounded-lg border border-neutral-200">
      <div className="flex items-center gap-2 border-b border-neutral-100 px-2.5">
        <Search className="size-3.5 text-neutral-400" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people or pods" className="h-8 flex-1 bg-transparent text-[13px] outline-none" />
        {value.length > 0 && <span className="text-[11px] text-neutral-500">{value.length} selected</span>}
      </div>
      <div className={cn("overflow-y-auto p-1", height)}>
        {list.map((p) => {
          const on = value.includes(p.id);
          const off = disabled.includes(p.id);
          return (
            <label
              key={p.id}
              className={cn("flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-[13px] hover:bg-neutral-50", off && "cursor-not-allowed opacity-40")}
            >
              <input
                type="checkbox"
                className="accent-neutral-900"
                checked={on}
                disabled={off}
                onChange={() => onChange(on ? value.filter((v) => v !== p.id) : [...value, p.id])}
              />
              <span className="flex-1">{p.name}</span>
              <span className="text-[11px] text-neutral-400">{p.podName}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
