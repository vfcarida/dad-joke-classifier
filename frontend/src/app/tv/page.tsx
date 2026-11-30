import type { Metadata } from "next";
import { TvScreen } from "@/components/tv/TvScreen";

export const metadata: Metadata = { title: "Dad Joke Classifier | Fire TV Stage" };

export default async function TvPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  return <TvScreen preview={params.preview === "1"} />;
}
