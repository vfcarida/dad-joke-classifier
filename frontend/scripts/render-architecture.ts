/**
 * Writes the architecture diagram (src/lib/architectureSvg.ts) as:
 *   frontend/public/architecture-diagram.svg   served to the Architecture modal
 *   docs/architecture-diagram.svg              official diagram for the repo / README
 *   frontend/public/architecture-diagram.png   1920x1080 raster (slides, social cards)
 *
 * Usage (from frontend/):
 *   npm run render:architecture
 *
 * The PNG uses playwright-core with a local Chrome / Edge / Chromium (CHROME_PATH overrides).
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { ARCHITECTURE_SVG } from "../src/lib/architectureSvg";
import { findBrowser } from "./browser.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const frontend = path.resolve(here, "..");
const outputs = {
  publicSvg: path.join(frontend, "public", "architecture-diagram.svg"),
  docsSvg: path.resolve(frontend, "..", "docs", "architecture-diagram.svg"),
  png: path.join(frontend, "public", "architecture-diagram.png"),
};

async function main(): Promise<void> {
  const svg = `<?xml version="1.0" encoding="UTF-8"?>\n${ARCHITECTURE_SVG}\n`;
  for (const file of [outputs.publicSvg, outputs.docsSvg]) {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, svg, { encoding: "utf-8" });
    console.log(`Wrote ${path.relative(process.cwd(), file)}`);
  }
  const executablePath = findBrowser();
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    await page.setContent(`<!doctype html><html><body style="margin:0;background:#090B14">${ARCHITECTURE_SVG}</body></html>`);
    await page.locator("svg").first().screenshot({ path: outputs.png, omitBackground: false });
    console.log(`Wrote ${path.relative(process.cwd(), outputs.png)} (${path.basename(executablePath)})`);
  } finally {
    await browser.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
