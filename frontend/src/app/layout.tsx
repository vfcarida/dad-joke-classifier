import type { Metadata, Viewport } from "next";
import { Press_Start_2P, Silkscreen, VT323 } from "next/font/google";
import "./globals.css";

// Self-hosted at build time by next/font (no runtime request to Google). All three are SIL OFL 1.1.
const pixel = Press_Start_2P({ weight: "400", subsets: ["latin"], variable: "--font-press-start", display: "swap" });
const hud = Silkscreen({ weight: ["400", "700"], subsets: ["latin"], variable: "--font-silkscreen", display: "swap" });
const term = VT323({ weight: "400", subsets: ["latin"], variable: "--font-vt323", display: "swap" });

export const metadata: Metadata = {
  title: "GET IT? GET IT?! | The Dad Joke Classifier",
  description: "A 1987 late-night garage comedy arcade judged by real machine learning on Amazon Bedrock: Bee Frontier in, Fire TV out.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#080518",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${pixel.variable} ${hud.variable} ${term.variable}`}>
      <body>{children}</body>
    </html>
  );
}
