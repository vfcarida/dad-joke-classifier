"use client";

import { CircleCheck, Info, Sparkles } from "lucide-react";
import { useCallback, useRef, useState } from "react";

/** Stage toasts are never red: problems become calm amber "stage-safe" notes. */
export type ToastTone = "success" | "info" | "ml";
export interface Toast {
  id: number;
  tone: ToastTone;
  text: string;
}

export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const counter = useRef(0);
  const push = useCallback((tone: ToastTone, text: string, ms = 3800) => {
    counter.current += 1;
    const id = counter.current;
    setToasts((list) => [...list.slice(-2), { id, tone, text }]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), ms);
  }, []);
  return { toasts, push };
}

const STYLES: Record<ToastTone, string> = {
  success: "border-mint/50 bg-[#0f2a22] text-mint",
  info: "border-amber/50 bg-[#2a210b] text-amber",
  ml: "border-cyan/60 bg-[#0b2530] text-cyan",
};

export function ToastStack({ toasts, size = "panel" }: { toasts: Toast[]; size?: "panel" | "tv" }) {
  const tv = size === "tv";
  return (
    <div
      className={tv ? "pointer-events-none absolute right-[96px] top-[150px] z-50 flex w-[760px] flex-col gap-3" : "pointer-events-none fixed inset-x-0 bottom-4 z-50 mx-auto flex w-[min(560px,92vw)] flex-col gap-2"}
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const Icon = toast.tone === "ml" ? Sparkles : toast.tone === "success" ? CircleCheck : Info;
        return (
          <div key={toast.id} className={`animate-slide-up flex items-center gap-3 rounded-2xl border px-4 py-3 font-bold ${STYLES[toast.tone]}`} style={{ fontSize: tv ? 30 : 16 }}>
            <Icon aria-hidden className="shrink-0" size={tv ? 34 : 20} />
            <span>{toast.text}</span>
          </div>
        );
      })}
    </div>
  );
}
