"use client";

import { useEffect, useState, type ReactNode } from "react";

/** Fixed 1920x1080 canvas scaled to the viewport (Silk's CSS viewport and pixel ratio vary). */
export function TvStage({ children, spotlight }: { children: ReactNode; spotlight: string }) {
  const [scale, setScale] = useState<number | null>(null);

  useEffect(() => {
    const fit = () => setScale(Math.min(window.innerWidth / 1920, window.innerHeight / 1080));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  return (
    <div className="fixed inset-0 overflow-hidden bg-stage">
      <div
        className="absolute left-1/2 top-1/2 overflow-hidden"
        style={{
          width: 1920,
          height: 1080,
          transform: `translate(-50%, -50%) scale(${scale ?? 1})`,
          opacity: scale === null ? 0 : 1,
          transition: "opacity 300ms ease-out",
          background:
            "radial-gradient(ellipse 60% 55% at 50% -10%, rgba(245,179,1,0.16), transparent 70%), radial-gradient(ellipse 45% 50% at 0% 100%, rgba(34,211,238,0.10), transparent 70%), radial-gradient(ellipse 45% 50% at 100% 100%, rgba(155,132,255,0.10), transparent 70%), #090b14",
        }}
      >
        <div
          className="pointer-events-none absolute inset-0"
          style={{ background: `radial-gradient(ellipse 50% 60% at 50% 38%, ${spotlight}2e, transparent 72%)`, transition: "opacity 600ms" }}
          aria-hidden
        />
        {/* 5% overscan safe area */}
        <div className="absolute inset-0 px-[96px] py-[54px]">{children}</div>
      </div>
    </div>
  );
}
