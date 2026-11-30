import type { ButtonHTMLAttributes, ReactNode } from "react";

export function Panel({ title, icon, right, children, className = "" }: { title?: ReactNode; icon?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-line bg-panel/90 p-4 md:p-5 ${className}`}>
      {(title || right) && (
        <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && (
            <h2 className="flex items-center gap-2 text-lg font-extrabold tracking-tight text-ink">
              {icon}
              {title}
            </h2>
          )}
          {right}
        </header>
      )}
      {children}
    </section>
  );
}

type Tone = "neutral" | "amber" | "cyan" | "mint" | "crimson" | "violet";
const TONES: Record<Tone, string> = {
  neutral: "border-line bg-panel-2 text-muted",
  amber: "border-amber/40 bg-amber/10 text-amber",
  cyan: "border-cyan/40 bg-cyan/10 text-cyan",
  mint: "border-mint/40 bg-mint/10 text-mint",
  crimson: "border-crimson/50 bg-crimson/10 text-crimson",
  violet: "border-violet/40 bg-violet/10 text-violet",
};

export function Pill({ tone = "neutral", children, className = "" }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-base font-bold ${TONES[tone]} ${className}`}>{children}</span>;
}

type Variant = "primary" | "secondary" | "ghost" | "mint" | "rose";
const VARIANTS: Record<Variant, string> = {
  primary: "bg-amber text-stage hover:bg-[#ffc933] disabled:bg-amber/40",
  secondary: "border border-line bg-panel-2 text-ink hover:border-cyan/60 disabled:opacity-50",
  ghost: "text-muted hover:text-ink hover:bg-panel-2 disabled:opacity-50",
  mint: "bg-mint text-stage hover:bg-[#5ee6b0] disabled:bg-mint/40",
  rose: "bg-[#ff6b86] text-stage hover:bg-[#ff8aa0] disabled:bg-[#ff6b86]/40",
};

export function Button({ variant = "secondary", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type="button"
      {...props}
      className={`focus-ring inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-base font-bold transition-colors disabled:cursor-not-allowed ${VARIANTS[variant]} ${className}`}
    />
  );
}

export function Stat({ label, value, tone = "text-ink" }: { label: string; value: ReactNode; tone?: string }) {
  return (
    <div className="rounded-xl border border-line bg-panel-2 px-3 py-2">
      <div className="text-base text-muted">{label}</div>
      <div className={`tabular text-xl font-black ${tone}`}>{value}</div>
    </div>
  );
}
