import { exclaim } from "@/lib/format";

/** Full-width crimson spotlight when the Bedrock Guardrail (or its local mirror) ejects a heckler. */
export function HookedOverlay({ headline, roast, comedian, onDismiss }: { headline: string; roast: string; comedian: string; onDismiss: () => void }) {
  return (
    <div
      className="animate-fade absolute inset-x-[-96px] bottom-[150px] top-[150px] z-30 flex items-center justify-center"
      style={{ background: "radial-gradient(ellipse 55% 70% at 50% 45%, rgba(220,20,60,0.55), rgba(70,0,16,0.92) 70%, rgba(9,11,20,0.96))" }}
      role="alert"
    >
      <div className="flex max-w-[1500px] flex-col items-center gap-6 px-12 text-center">
        <svg viewBox="0 0 120 160" width={105} height={140} className="animate-hook" aria-hidden>
          <path d="M60 0 V96 a32 32 0 1 1 -64 0" transform="translate(30 0)" fill="none" stroke="#f4f6ff" strokeWidth={14} strokeLinecap="round" />
        </svg>
        <div className="animate-stamp rounded-3xl border-[8px] border-[#ff3b5c] bg-[#2a0710]/80 px-10 py-4 text-[84px] font-black uppercase leading-[1.02] tracking-tight text-[#ff5c78]">
          {exclaim(headline)}
        </div>
        <p className="line-clamp-3 max-w-[1300px] text-[40px] font-bold leading-snug text-ink">{roast}</p>
        <p className="text-[30px] font-bold uppercase tracking-widest text-[#ffb3c1]">
          {comedian} &middot; input redacted &middot; press BACK to dismiss
        </p>
        <button type="button" className="sr-only" onClick={onDismiss}>
          Dismiss
        </button>
      </div>
    </div>
  );
}
