/**
 * UI gate for frontend/: renders /, /tv and /tv?preview=1 in a real Chromium at 1280x720 and 390x844.
 *
 * Fails on: console errors or warnings (hydration included), uncaught page errors, HTTP >= 400,
 * horizontal overflow, text below 16 px on / or 26 px on /tv, thin fonts or text outside the 5%
 * overscan safe area on /tv, missing seeded content, and a broken click-through of the hero demo.
 *
 * Usage (from frontend/, after `npm run build`):
 *   npm run verify:ui                                  offline proof: upstreams point at a dead port
 *   npm run verify:ui -- --live                        end to end: uses MCP_URL / BACKEND_URL as set
 *   npm run verify:ui -- --url http://127.0.0.1:3000   test an already running server
 *
 * Needs a local Chrome / Edge / Chromium (CHROME_PATH overrides). Output is ASCII only.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { findBrowser } from "./browser.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(here, "..");
const repoRoot = path.resolve(frontendDir, "..");
const args = process.argv.slice(2);
const live = args.includes("--live");
const urlArg = args.includes("--url") ? args[args.indexOf("--url") + 1] : null;

const seed = JSON.parse(readFileSync(path.join(repoRoot, "contracts", "seed-data.json"), { encoding: "utf-8" }));
const club = seed.persona_profiles.DAD_JOKE_CLUB;
const demoHeadline = seed.stage_safe_fallbacks.by_scenario["s1-t1-lambda-ec2"].COLLECTIVE_DAD_GROAN.device_payload.headline;
const classLabels = Object.values(club.class_display_labels);

const VIEWPORTS = [
  { name: "1280x720", width: 1280, height: 720 },
  { name: "390x844", width: 390, height: 844 },
];
const ROUTES = [
  { path: "/", minFont: 16, tv: false, texts: ["Classify & Judge on Bedrock", "Teach the Model", "Bee Frontier Feed", "Fire TV Live Preview", "Bedrock Text Wit", "Live Room Sound", club.view_label, demoHeadline, ...classLabels] },
  // A live bridge in WAITING_FOR_JOKE shows the next prompt instead of the seeded verdict (either is correct).
  { path: "/tv", minFont: 26, tv: true, texts: ["Live from Bee Frontier", "Bedrock Text Wit", "Live Room Sound", "Peak dB", "Awkward Silence", "Enable TV SFX Audio", club.score_label, [demoHeadline, "Next up"], ...classLabels] },
  { path: "/tv?preview=1", minFont: 26, tv: true, texts: ["Bedrock Text Wit", [demoHeadline, "Next up"]] },
];
const matches = (haystack, expected) => (Array.isArray(expected) ? expected : [expected]).some((t) => haystack.includes(norm(t)));
const describeExpected = (expected) => (Array.isArray(expected) ? expected.join(" or ") : expected);

const results = [];
function record(name, ok, detail = "") {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  -- ${detail}` : ""}`);
}
const ascii = (text) => String(text).replace(/[^\x20-\x7E]/g, "?").slice(0, 220);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------------------------------------------------------------- server

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function waitForServer(base, child, timeoutMs = 60_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (child && child.exitCode !== null) throw new Error(`next start exited with code ${child.exitCode}`);
    try {
      const response = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(3_000) });
      if (response.status < 500) return;
    } catch {
      // not up yet
    }
    await sleep(500);
  }
  throw new Error(`server at ${base} did not start in ${timeoutMs / 1000} s`);
}

async function startServer() {
  if (!existsSync(path.join(frontendDir, ".next", "BUILD_ID"))) throw new Error("No production build: run `npm run build` first.");
  const port = await freePort();
  const env = { ...process.env, PORT: String(port), NEXT_TELEMETRY_DISABLED: "1" };
  if (!live) {
    const dead = `http://127.0.0.1:${await freePort()}`;
    env.MCP_URL = dead;
    env.BACKEND_URL = dead;
  }
  const nextBin = path.join(frontendDir, "node_modules", "next", "dist", "bin", "next");
  const child = spawn(process.execPath, [nextBin, "start", "-p", String(port), "-H", "127.0.0.1"], { cwd: frontendDir, env, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  child.stdout.on("data", (chunk) => (log += chunk));
  child.stderr.on("data", (chunk) => (log += chunk));
  const base = `http://127.0.0.1:${port}`;
  try {
    await waitForServer(base, child);
  } catch (error) {
    stopServer(child);
    throw new Error(`${error.message}\n${ascii(log)}`);
  }
  return { base, child, mode: live ? "live upstreams from env" : `offline (upstreams -> ${env.MCP_URL})` };
}

function stopServer(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else child.kill("SIGTERM");
}

// ---------------------------------------------------------------- page probes

function watch(page) {
  const problems = [];
  page.on("console", (message) => {
    const type = message.type();
    if (type === "error" || type === "warning") problems.push(`console.${type}: ${ascii(message.text())}`);
  });
  page.on("pageerror", (error) => problems.push(`pageerror: ${ascii(error.message)}`));
  page.on("response", (response) => {
    if (response.status() >= 400) problems.push(`HTTP ${response.status()} ${ascii(response.url())}`);
  });
  page.on("requestfailed", (request) => {
    const failure = request.failure()?.errorText ?? "";
    if (!failure.includes("ERR_ABORTED")) problems.push(`request failed: ${ascii(request.url())} ${failure}`);
  });
  return problems;
}

/** Layout facts gathered in the page: overflow, font sizes, weights, overscan. */
function layoutProbe({ minFont, tv }) {
  const textElements = [...document.querySelectorAll("body *")].filter((el) => {
    if (["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE"].includes(el.tagName)) return false;
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) return false;
    const style = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    // sr-only text (1x1 px, clipped) is for screen readers, not the 10-foot audience.
    return style.display !== "none" && style.visibility !== "hidden" && el.getClientRects().length > 0 && box.width > 1 && box.height > 1;
  });
  const describe = (el, extra) => `${el.tagName.toLowerCase()}.${String(el.className).split(" ").slice(0, 3).join(".")} "${el.textContent.trim().slice(0, 40)}" ${extra}`;
  const small = textElements.filter((el) => parseFloat(getComputedStyle(el).fontSize) < minFont).map((el) => describe(el, getComputedStyle(el).fontSize));
  const thin = tv ? textElements.filter((el) => Number(getComputedStyle(el).fontWeight) < 400).map((el) => describe(el, `weight ${getComputedStyle(el).fontWeight}`)) : [];

  const outside = [];
  if (tv) {
    const stage = [...document.querySelectorAll("div")].find((el) => el.style.width === "1920px" && el.style.height === "1080px");
    if (stage) {
      const box = stage.getBoundingClientRect();
      const safe = { left: box.left + box.width * 0.05 - 1, right: box.right - box.width * 0.05 + 1, top: box.top + box.height * 0.05 - 1, bottom: box.bottom - box.height * 0.05 + 1 };
      for (const el of textElements) {
        if (!stage.contains(el)) continue;
        let r = el.getBoundingClientRect();
        let rect = { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
        // Only the visible part counts: clip by every overflow-clipping ancestor up to the stage.
        for (let a = el.parentElement; a && a !== stage; a = a.parentElement) {
          const s = getComputedStyle(a);
          if (s.overflowX !== "visible" || s.overflowY !== "visible") {
            const c = a.getBoundingClientRect();
            rect = { left: Math.max(rect.left, c.left), right: Math.min(rect.right, c.right), top: Math.max(rect.top, c.top), bottom: Math.min(rect.bottom, c.bottom) };
          }
        }
        if (rect.right <= rect.left || rect.bottom <= rect.top) continue;
        if (rect.left < safe.left || rect.right > safe.right || rect.top < safe.top || rect.bottom > safe.bottom) outside.push(describe(el, ""));
      }
    } else {
      outside.push("1920x1080 stage element not found");
    }
  }
  return {
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
    overflowY: tv ? document.documentElement.scrollHeight - window.innerHeight : 0,
    small: small.slice(0, 8),
    smallCount: small.length,
    thin: thin.slice(0, 5),
    outside: outside.slice(0, 6),
    outsideCount: outside.length,
    text: document.body.innerText,
  };
}

const norm = (text) => text.toLowerCase().replace(/[!.\u2019']/g, "").replace(/\s+/g, " ");

async function checkRoute(browser, base, route, viewport) {
  const label = `${route.path} @ ${viewport.name}`;
  const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const problems = watch(page);
  try {
    await page.goto(`${base}${route.path}`, { waitUntil: "load", timeout: 45_000 });
    await sleep(2_500); // hydration, first long-poll / offline retry, count-up animations
    const probe = await page.evaluate(layoutProbe, { minFont: route.minFont, tv: route.tv });
    const haystack = norm(probe.text);
    const missing = route.texts.filter((t) => !matches(haystack, t));
    record(`${label}: seeded content renders`, missing.length === 0, missing.length ? `missing ${missing.map((t) => ascii(describeExpected(t))).join(" | ")}` : "");
    record(`${label}: no horizontal overflow`, probe.overflowX <= 1, probe.overflowX > 1 ? `${probe.overflowX}px wider than viewport` : "");
    if (route.tv) record(`${label}: no vertical scroll (zero chrome)`, probe.overflowY <= 1, probe.overflowY > 1 ? `${probe.overflowY}px` : "");
    record(`${label}: text >= ${route.minFont}px`, probe.smallCount === 0, probe.smallCount ? `${probe.smallCount} small: ${probe.small.map(ascii).join(" ; ")}` : "");
    if (route.tv) {
      record(`${label}: no thin fonts`, probe.thin.length === 0, probe.thin.map(ascii).join(" ; "));
      record(`${label}: text inside 5% overscan`, probe.outsideCount === 0, probe.outsideCount ? `${probe.outsideCount}: ${probe.outside.map(ascii).join(" ; ")}` : "");
    }
    record(`${label}: zero console / hydration / network errors`, problems.length === 0, problems.slice(0, 5).join(" || "));
  } catch (error) {
    record(`${label}: loads`, false, ascii(error.message));
  } finally {
    await context.close();
  }
}

// ---------------------------------------------------------------- interaction flows

async function waitForText(page, text, timeoutMs) {
  const needle = norm(text);
  await page.waitForFunction((n) => document.body.innerText.toLowerCase().replace(/[!.\u2019']/g, "").replace(/\s+/g, " ").includes(n), needle, { timeout: timeoutMs });
}

/** What the console shows right now: verdict stamp + toasts (printed when a flow step fails). */
async function consoleState(page) {
  try {
    return await page.evaluate(() => {
      const stamp = document.querySelector(".animate-stamp")?.textContent ?? "none";
      const toasts = [...document.querySelectorAll("[aria-live=polite] div")].map((d) => d.textContent).join(" / ") || "none";
      return `stamp "${stamp}", toasts "${toasts}"`;
    });
  } catch {
    return "page unavailable";
  }
}

async function step(name, fn, page) {
  try {
    await fn();
    record(name, true);
    return true;
  } catch (error) {
    const state = page ? ` [${await consoleState(page)}]` : "";
    record(name, false, ascii(`${error.message.split("\n")[0]}${state}`));
    return false;
  }
}

async function consoleFlow(browser, base) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  const problems = watch(page);
  const verdictWait = live ? 70_000 : 20_000;
  try {
    await page.goto(`${base}/`, { waitUntil: "load" });
    await sleep(1_500);
    await step("/ flow: Scenario 1 judges and replaces the seeded preview", async () => {
      await page.getByRole("button", { name: /^1\./ }).click();
      await page.getByText("Seeded demo preview").waitFor({ state: "detached", timeout: verdictWait });
      if (!live) await waitForText(page, "STAGE-SAFE REPLAY", 5_000);
    }, page);
    await step(live ? "/ flow (live): Teach the Model moves the centroid on / and /tv" : "/ flow: Teach the Model answers with a toast", async () => {
      const tv = live ? await context.newPage() : null;
      if (tv) {
        await tv.goto(`${base}/tv?preview=1`, { waitUntil: "load" });
        await sleep(1_000);
      }
      await page.getByRole("button", { name: "Confirm Dad Joke" }).click();
      const toast = page.locator("[aria-live=polite] div").filter({ hasText: /centroid|vote/i }).first();
      await toast.waitFor({ timeout: 20_000 });
      if (!tv) return;
      const text = (await toast.textContent()) ?? "";
      const version = /v(\d+) updated in real time/i.exec(text)?.[1];
      if (!version) throw new Error(`console toast "${text}"`);
      await page.getByRole("region", { name: "Live Online ML Trainer" }).getByText(`v${version}`, { exact: true }).waitFor({ timeout: 3_000 });
      await tv.waitForFunction((v) => document.body.innerText.toUpperCase().includes(`ML CENTROID V${v}`), version, { timeout: 3_000 });
      await tv.close();
    }, page);
    await step("/ flow: Inspector shows ML diagnostics + architecture diagram", async () => {
      await page.getByRole("button", { name: /AWS Live ML & Engine Inspector/ }).click();
      await waitForText(page, "Cosine-softmax class probabilities", 5_000);
      await waitForText(page, "Strands tools invoked", 5_000);
      await page.getByRole("button", { name: /Zero-Rewrite Enterprise Scale Path/ }).click();
      await page.waitForFunction(() => {
        const img = document.querySelector('img[src="/architecture-diagram.svg"]');
        return img instanceof HTMLImageElement && img.complete && img.naturalWidth >= 1600;
      }, null, { timeout: 10_000 });
      await page.keyboard.press("Escape");
    }, page);
    await step("/ flow: Scenario 3 ejects the heckler, then Turn 4 scores cleanly", async () => {
      // Read the verdict stamp itself: a live Claude roast may mention the heckler in prose.
      const stampSays = (needle, present) =>
        page.waitForFunction(
          ([n, want]) => (document.querySelector(".animate-stamp")?.textContent ?? "").toUpperCase().includes(n) === want,
          [needle, present],
          { timeout: verdictWait + 10_000 },
        );
      await page.getByRole("button", { name: /^3\./ }).click();
      await stampSays("HOOKED OFF STAGE", true);
      if (live) {
        await stampSays("HOOKED OFF STAGE", false); // live Nova decides Turn 4's verdict; it must be a clean one
      } else {
        await stampSays(club.verdict_headlines.CERTIFIED_DAD_JOKE_GOLD, true);
      }
    }, page);
    await step("/ flow: View 2 relabels with the keynote persona", async () => {
      await page.getByRole("radio", { name: seed.persona_profiles.KEYNOTE_SENTIMENT_B2B.view_label }).click();
      await waitForText(page, seed.persona_profiles.KEYNOTE_SENTIMENT_B2B.score_label, 5_000);
    }, page);
    if (live) {
      await step("/ flow (live): View 2 keynote line is judged with keynote copy", async () => {
        const keynote = seed.keynote_sample.turn.request.joke_text;
        const headlines = Object.values(seed.persona_profiles.KEYNOTE_SENTIMENT_B2B.verdict_headlines).map((h) => h.toUpperCase());
        await page.getByRole("button", { name: /Keynote line/ }).click();
        await page.waitForFunction(() => [...document.querySelectorAll("nav button")].some((b) => b.disabled), null, { timeout: 3_000 }).catch(() => undefined);
        await page.waitForFunction(() => [...document.querySelectorAll("nav button")].every((b) => !b.disabled), null, { timeout: verdictWait });
        const result = page.locator("section").filter({ hasText: "ML & Comedy Result" }).first();
        const text = (await result.innerText()).toUpperCase();
        if (!text.includes(keynote.slice(0, 40).toUpperCase())) throw new Error("result card does not show the keynote line");
        const stamp = ((await result.locator(".animate-stamp").first().textContent()) ?? "").toUpperCase();
        if (!headlines.some((h) => stamp.includes(h))) throw new Error(`stamp "${stamp}" is not keynote copy`);
      }, page);
    }
    if (live) {
      // The densest verdict (roast + upgraded punchline + memory note) must still fit the 10-foot layout.
      const ok = await step("/ flow (live): Scenario 2 reaches the Fire TV with a memory callback", async () => {
        await page.getByRole("radio", { name: club.view_label }).click();
        const scenario2 = page.getByRole("button", { name: /^2\./ });
        await scenario2.click();
        // Scenario buttons are disabled while the turn runs; enabled again = verdict landed.
        await page.waitForFunction(() => [...document.querySelectorAll("nav button")].some((b) => b.disabled), null, { timeout: 3_000 }).catch(() => undefined);
        await page.waitForFunction(() => [...document.querySelectorAll("nav button")].every((b) => !b.disabled), null, { timeout: verdictWait });
        const tv = await context.newPage();
        await tv.goto(`${base}/tv`, { waitUntil: "load" });
        await tv.waitForFunction(() => /AgentCore Memory/i.test(document.body.innerText) && !/deliberating/i.test(document.body.innerText), null, { timeout: verdictWait });
        await sleep(1_500); // stamp + bar animations settle
        const probe = await tv.evaluate(layoutProbe, { minFont: 26, tv: true });
        await tv.screenshot({ path: path.join(frontendDir, ".next", "verify-ui-tv-scenario2.png") });
        await tv.close();
        const issues = [
          probe.overflowX > 1 ? `overflowX ${probe.overflowX}px` : "",
          probe.overflowY > 1 ? `overflowY ${probe.overflowY}px` : "",
          probe.smallCount ? `small text: ${probe.small.join(" ; ")}` : "",
          probe.outsideCount ? `outside overscan: ${probe.outside.join(" ; ")}` : "",
        ].filter(Boolean);
        if (issues.length) throw new Error(issues.join(" | "));
      }, page);
      if (ok) console.log("      screenshot: frontend/.next/verify-ui-tv-scenario2.png");
    }
    record("/ flow: zero console / network errors during the demo", problems.length === 0, problems.slice(0, 5).join(" || "));
  } finally {
    await context.close();
  }
}

async function tvFlow(browser, base) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  const problems = watch(page);
  try {
    await page.goto(`${base}/tv`, { waitUntil: "load" });
    await sleep(1_500);
    await step("/tv D-pad: OK unlocks SFX audio", async () => {
      await page.keyboard.press("Enter");
      await page.locator("[aria-live=polite] div").first().waitFor({ timeout: 5_000 });
    });
    await step("/tv D-pad: arrows move a visible focus ring", async () => {
      await page.keyboard.press("ArrowRight");
      const label = await page.evaluate(() => document.activeElement?.textContent ?? "");
      if (!/Dad Approved/i.test(label)) throw new Error(`focus on "${label}"`);
      const ring = await page.evaluate(() => {
        const s = getComputedStyle(document.activeElement);
        return Math.max(parseFloat(s.outlineWidth) || 0, (s.boxShadow.match(/(\d+(?:\.\d+)?)px/g) ?? []).map(parseFloat).reduce((a, b) => Math.max(a, b), 0));
      });
      if (ring < 4) throw new Error(`focus ring ${ring}px`);
    });
    await step("/tv D-pad: ArrowDown toggles the leaderboard, Back closes it", async () => {
      await page.keyboard.press("ArrowDown");
      await waitForText(page, "Hide Board", 3_000);
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Hide Board" }).waitFor({ state: "detached", timeout: 3_000 });
    });
    await step("/tv Back: Silk back stays on /tv", async () => {
      await page.goBack({ timeout: 3_000 }).catch(() => undefined);
      await sleep(300);
      if (!page.url().includes("/tv")) throw new Error(`left /tv for ${page.url()}`);
    });
    record("/tv D-pad: zero console / network errors", problems.length === 0, problems.slice(0, 5).join(" || "));
  } finally {
    await context.close();
  }
}

// ---------------------------------------------------------------- main

async function main() {
  const server = urlArg ? { base: urlArg.replace(/\/+$/, ""), child: null, mode: "external server" } : await startServer();
  console.log(`verify-ui: ${server.base} (${server.mode})`);
  if (live || urlArg) {
    // A live bridge keeps state between runs: start every run as a fresh show in View 1.
    const post = (body) => fetch(`${server.base}/api/stage`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
    const reset = await post({ trigger: { action: "RESET_STAGE" } });
    const persona = await post({ update: { persona_mode: "DAD_JOKE_CLUB" } });
    console.log(`fresh show: reset ${reset.ok ? "ok" : reset.error_code}, persona ${persona.ok ? "View 1" : persona.error_code}`);
  }
  const browser = await chromium.launch({ executablePath: findBrowser(), headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });
  try {
    for (const route of ROUTES) for (const viewport of VIEWPORTS) await checkRoute(browser, server.base, route, viewport);
    await consoleFlow(browser, server.base);
    await tvFlow(browser, server.base);
  } finally {
    await browser.close();
    stopServer(server.child);
  }
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n${passed}/${results.length} PASS`);
  process.exit(passed === results.length ? 0 : 1);
}

main().catch((error) => {
  console.error(`verify-ui crashed: ${ascii(error.message)}`);
  process.exit(1);
});
