"use client";

import { CalendarDays, ChevronLeft, ChevronRight, History, LayoutDashboard, RotateCcw, Settings2 } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { resetDemoAction } from "@/app/actions";
import { formatMonth, isValidMonth, shiftMonth } from "@/engine/dates";
import { DEFAULT_MONTH } from "@/lib/month";
import { useToast } from "../toast";
import { Button, cn, Modal } from "../ui";

const NAV = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/roster", label: "Roster", icon: CalendarDays },
  { href: "/setup", label: "Setup", icon: Settings2 },
  { href: "/activity", label: "Activity", icon: History },
];

export function Sidebar({ demoReset }: { demoReset: boolean }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const raw = params.get("month");
  const month = raw && isValidMonth(raw) ? raw : DEFAULT_MONTH;
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useTransition();

  const go = (m: string) => {
    const next = new URLSearchParams(params.toString());
    next.set("month", m);
    router.push(`${pathname}?${next.toString()}`);
  };

  return (
    <aside className="sticky top-0 flex h-screen w-56 shrink-0 flex-col border-r border-zinc-200 bg-white">
      <div className="flex items-center gap-2.5 px-5 pb-4 pt-5">
        <div className="grid size-8 place-items-center rounded-lg bg-indigo-600 text-white shadow-sm">
          <CalendarDays className="size-4" />
        </div>
        <div className="leading-tight">
          <div className="text-sm font-semibold">Smart Roster</div>
          <div className="text-[11px] text-zinc-500">Brand ops planning</div>
        </div>
      </div>

      <div className="mx-3 mb-4 flex items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50 p-1">
        <button className="rounded-md p-1.5 text-zinc-500 hover:bg-white hover:text-zinc-900" onClick={() => go(shiftMonth(month, -1))} aria-label="Previous month">
          <ChevronLeft className="size-4" />
        </button>
        <span className="text-[13px] font-semibold tabular-nums">{formatMonth(month)}</span>
        <button className="rounded-md p-1.5 text-zinc-500 hover:bg-white hover:text-zinc-900" onClick={() => go(shiftMonth(month, 1))} aria-label="Next month">
          <ChevronRight className="size-4" />
        </button>
      </div>

      <nav className="flex flex-col gap-0.5 px-3">
        {NAV.map(({ href, label, icon: Icon }) => {
          const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={`${href}?month=${month}`}
              className={cn(
                "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition",
                active ? "bg-indigo-50 text-indigo-700" : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900",
              )}
            >
              <Icon className="size-4" />
              {label}
            </Link>
          );
        })}
      </nav>

      <div className="mt-auto space-y-3 px-4 pb-5">
        <div className="rounded-lg bg-zinc-50 p-3 text-[11px] leading-relaxed text-zinc-500">
          The engine decides every assignment. AI only explains conflicts in plain words.
        </div>
        {demoReset && (
          <button
            onClick={() => setConfirm(true)}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-medium text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
          >
            <RotateCcw className="size-3.5" /> Reset demo data
          </button>
        )}
      </div>

      <Modal
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Reset demo data?"
        subtitle="Restores the 36-person demo company and deletes all rosters and changes."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={pending}
              onClick={() =>
                start(async () => {
                  const r = await resetDemoAction();
                  setConfirm(false);
                  if (r.ok) {
                    toast({ tone: "success", title: "Demo data restored" });
                    router.push(`/?month=${DEFAULT_MONTH}`);
                  } else toast({ tone: "error", title: "Reset failed", body: r.error });
                })
              }
            >
              Reset
            </Button>
          </>
        }
      >
        <p className="text-sm text-zinc-600">Use this if the demo got messy. It cannot be undone.</p>
      </Modal>
    </aside>
  );
}
