"use client";

import { CheckCircle2, AlertTriangle, Info, X } from "lucide-react";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { cn } from "./ui";

type Tone = "success" | "error" | "info";
interface Toast {
  id: number;
  tone: Tone;
  title: string;
  body?: string;
  action?: { label: string; run: () => void };
}

const Ctx = createContext<(t: Omit<Toast, "id">) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((t: Omit<Toast, "id">) => {
    const id = Date.now() + Math.random();
    setToasts((all) => [...all.slice(-3), { ...t, id }]);
    setTimeout(() => setToasts((all) => all.filter((x) => x.id !== id)), t.action ? 8000 : 4500);
  }, []);
  return (
    <Ctx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-96 max-w-[calc(100vw-2rem)] flex-col gap-2">
        {toasts.map((t) => (
          <div key={t.id} className="animate-in pointer-events-auto flex gap-3 rounded-xl bg-neutral-900 px-4 py-3 text-sm text-white shadow-xl">
            {t.tone === "success" && <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-400" />}
            {t.tone === "error" && <AlertTriangle className="mt-0.5 size-4 shrink-0 text-red-400" />}
            {t.tone === "info" && <Info className="mt-0.5 size-4 shrink-0 text-neutral-400" />}
            <div className="min-w-0 flex-1">
              <div className="font-medium">{t.title}</div>
              {t.body && <div className="mt-0.5 text-[13px] text-neutral-300">{t.body}</div>}
            </div>
            {t.action && (
              <button
                className={cn("shrink-0 self-center rounded-md px-2 py-1 text-xs font-semibold text-neutral-400 hover:bg-white/10")}
                onClick={() => {
                  t.action!.run();
                  setToasts((all) => all.filter((x) => x.id !== t.id));
                }}
              >
                {t.action.label}
              </button>
            )}
            <button className="shrink-0 self-start text-neutral-500 hover:text-white" onClick={() => setToasts((all) => all.filter((x) => x.id !== t.id))}>
              <X className="size-3.5" />
            </button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);
