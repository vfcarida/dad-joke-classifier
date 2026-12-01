import type { Metadata } from "next";
import { GameShowApp } from "@/components/GameShowApp";

export const metadata: Metadata = { title: "GET IT? GET IT?! | Fire TV Stage" };

/**
 * Fire TV route (Silk Browser): pure 10-foot D-pad mode, no mouse-only helpers. The room mic is off
 * by default (the Fire TV Stick has none, and a permission prompt mid-show would stall the remote);
 * add ?mic=1 when /tv runs on a laptop or projector PC with a microphone.
 */
export default async function TvPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  return <GameShowApp variant="tv" micOnTv={params.mic === "1"} />;
}
