"use client";

import { ExternalLink, Tv } from "lucide-react";
import { useEffect, useState } from "react";
import { Panel } from "@/components/ui/primitives";

/** Live 16:9 Fire TV mini-preview (the real /tv route in preview mode: no SFX, no D-pad capture). */
export function TvPreview() {
  const [host, setHost] = useState<string | null>(null);
  useEffect(() => setHost(window.location.host), []);
  return (
    <Panel title="Fire TV Live Preview" icon={<Tv aria-hidden size={20} className="text-cyan" />}>
      <div className="relative aspect-video overflow-hidden rounded-xl border border-line bg-stage">
        <iframe src="/tv?preview=1" title="Fire TV stage preview" className="absolute inset-0 h-full w-full border-0" loading="lazy" tabIndex={-1} />
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-base">
        <span className="text-muted">
          Fire TV Stick 4K Max: open Silk at <span className="font-mono text-ink">{host ? `${host}/tv` : "/tv"}</span>
        </span>
        <a href="/tv" target="_blank" rel="noreferrer" className="focus-ring inline-flex items-center gap-1 rounded-lg font-bold text-cyan hover:underline">
          Open /tv fullscreen <ExternalLink aria-hidden size={16} />
        </a>
      </div>
    </Panel>
  );
}
