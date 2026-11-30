import { GraduationCap, ThumbsDown, ThumbsUp } from "lucide-react";
import { Button } from "@/components/ui/primitives";

interface Props {
  version: number;
  busy: boolean;
  disabledReason: string | null;
  onVote: (vote: "DAD_APPROVED" | "NOT_A_DAD_JOKE") => void;
}

/** Live Online ML Trainer: one click moves a Bedrock embedding class centroid. */
export function TrainerBar({ version, busy, disabledReason, onVote }: Props) {
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-cyan/40 bg-[#0b1d2a] p-4 md:flex-row md:items-center" aria-label="Live Online ML Trainer">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <GraduationCap aria-hidden className="shrink-0 text-cyan" size={30} />
        <div className="min-w-0">
          <div className="text-lg font-extrabold text-ink">Teach the Model</div>
          <div className="text-base text-muted">{disabledReason ?? "Crowd vote -> POST /ml/feedback -> centroid moves live, no retraining."}</div>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <div className="rounded-xl border border-cyan/40 px-3 py-1.5 text-center">
          <div className="text-base text-muted">Centroid</div>
          <div className="tabular text-2xl font-black text-cyan">v{version}</div>
        </div>
        <Button variant="mint" disabled={busy} onClick={() => onVote("DAD_APPROVED")}>
          <ThumbsUp aria-hidden size={18} /> Confirm Dad Joke
        </Button>
        <Button variant="rose" disabled={busy} onClick={() => onVote("NOT_A_DAD_JOKE")}>
          <ThumbsDown aria-hidden size={18} /> Not a Dad Joke
        </Button>
      </div>
    </section>
  );
}
