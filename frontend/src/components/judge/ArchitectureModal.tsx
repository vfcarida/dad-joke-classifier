"use client";

import { Layers, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ARCHITECTURE_SVG } from "@/lib/architectureSvg";

const SCALE_PATH = [
  ["Turn mirror", "In-process dict -> Amazon DynamoDB (already wired via DJC_TABLE_NAME)."],
  ["Online centroids", "Local cache -> DynamoDB item per embedding model, restored on restart."],
  ["k-NN index", "NumPy over 25 + session jokes -> Amazon S3 Vectors or OpenSearch Serverless."],
  ["Bee ingestion", "One webhook -> Amazon EventBridge fan-out for many rooms and keynotes."],
  ["Agent runtime", "agentcore dev -> AgentCore Runtime, one microVM per show session."],
  ["Observability", "Structured logs -> AgentCore Observability traces per turn."],
] as const;

export function ArchitectureModal({ onClose }: { onClose: () => void }) {
  const [imageFailed, setImageFailed] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-stage/85 p-3 md:p-8" role="dialog" aria-modal="true" aria-label="Architecture and zero-rewrite enterprise scale path">
      <div className="animate-slide-up max-h-full w-full max-w-6xl overflow-y-auto rounded-3xl border border-line bg-panel p-4 md:p-6">
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 className="flex items-center gap-2 text-2xl font-black text-ink">
            <Layers aria-hidden className="text-cyan" /> Architecture &amp; Zero-Rewrite Enterprise Scale Path
          </h2>
          <button ref={closeRef} type="button" onClick={onClose} className="focus-ring rounded-xl p-2 text-muted hover:bg-panel-2 hover:text-ink" aria-label="Close">
            <X aria-hidden />
          </button>
        </div>
        <div className="overflow-hidden rounded-2xl border border-line bg-stage">
          {imageFailed ? (
            <div className="w-full [&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: ARCHITECTURE_SVG }} />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element -- static SVG (crisp at any size) with an inline fallback
            <img src="/architecture-diagram.svg" alt="Dad Joke Classifier AWS architecture" width={1920} height={1080} className="block h-auto w-full" onError={() => setImageFailed(true)} />
          )}
        </div>
        <h3 className="mt-5 text-xl font-extrabold text-amber">Same contracts, adapter swaps only</h3>
        <dl className="mt-3 grid gap-3 md:grid-cols-2">
          {SCALE_PATH.map(([title, detail]) => (
            <div key={title} className="rounded-xl border border-line bg-panel-2 p-3">
              <dt className="text-base font-extrabold text-ink">{title}</dt>
              <dd className="text-base text-muted">{detail}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
