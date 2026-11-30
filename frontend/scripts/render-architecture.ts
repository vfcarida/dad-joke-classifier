/**
 * Rasterizes the architecture diagram (src/lib/architectureSvg.ts) to public/architecture-diagram.png.
 *
 * Usage (from frontend/):
 *   npm run render:architecture
 *
 * Uses playwright-core with a local Chrome / Edge / Chromium (set CHROME_PATH to override).
 * The modal falls back to the same inline SVG, so the PNG is a speed-up, never a dependency.
 */
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { ARCHITECTURE_SVG } from "../src/lib/architectureSvg";
import { findBrowser } from "./browser.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const output = path.resolve(here, "..", "public", "architecture-diagram.png");

async function main(): Promise<void> {
  const executablePath = findBrowser();
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
    await page.setContent(`<!doctype html><html><body style="margin:0;background:#090B14">${ARCHITECTURE_SVG}</body></html>`);
    await mkdir(path.dirname(output), { recursive: true });
    await page.locator("svg").first().screenshot({ path: output, omitBackground: false });
    console.log(`Wrote ${path.relative(process.cwd(), output)} (${path.basename(executablePath)})`);
  } finally {
    await browser.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
