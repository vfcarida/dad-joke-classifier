// Temporary debug helper (deleted after use): prints nav target rects on the Ready screen.
import { chromium } from "playwright-core";
import { findBrowser } from "./browser.mjs";
const base = process.argv[2];
const out = process.argv[3];
const browser = await chromium.launch({ executablePath: findBrowser(), headless: true });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
await page.goto(`${base}/tv`, { waitUntil: "load" });
await new Promise((r) => setTimeout(r, 1500));
await page.keyboard.press("Enter");
await new Promise((r) => setTimeout(r, 800));
const rects = await page.evaluate(() =>
  [...document.querySelectorAll("[data-nav]")].map((el) => {
    const b = el.getBoundingClientRect();
    return `${(el.getAttribute("aria-label") || el.textContent).trim().slice(0, 24).padEnd(24)} x=${Math.round(b.left)}-${Math.round(b.right)} y=${Math.round(b.top)}-${Math.round(b.bottom)} disabled=${el.disabled}`;
  }),
);
console.log(rects.join("\n"));
console.log("active:", await page.evaluate(() => document.activeElement?.textContent));
await page.screenshot({ path: out });
await browser.close();
