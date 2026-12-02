/**
 * UI gate for frontend/: the GET IT? GET IT?! game show on / and /tv in a real Chromium.
 *
 * 1. Layout: both routes at 1280x720 and 390x844. Fails on console errors or warnings (hydration
 *    included), page errors, HTTP >= 400, page overflow, text below 26 px (1080p stage scale), thin
 *    fonts, or text outside the 5% overscan safe area.
 * 2. Keyboard-only walkthrough at 1280x720 on both routes: Title -> Player 1 Ready -> Listening ->
 *    Crowd Reaction -> Judging -> Verdict + AWS CRT Inspector (all tabs) -> Player 2 -> Final
 *    Showdown, then the DEMO 3 Guardrail ejection + clean Turn 4, using only arrows, Enter, Escape.
 *    Every screen is also probed for text size and overscan. "/" uses a fake mic device, so the live
 *    4-second Web Audio capture path runs; "/tv" uses the D-pad presets.
 *
 * Usage (from frontend/, after `npm run build`):
 *   npm run verify:ui                                  offline proof: upstreams point at a dead port
 *   npm run verify:ui -- --live                        end to end: uses MCP_URL / BACKEND_URL as set
 *   npm run verify:ui -- --url http://127.0.0.1:3000   test an already running server
 *   npm run verify:ui -- --shots ../.verify-shots      also save one PNG per screen
 *
 * Needs a local Chrome / Edge / Chromium (CHROME_PATH overrides). Output is ASCII only.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { findBrowser } from "./browser.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(here, "..");
const args = process.argv.slice(2);
const live = args.includes("--live");
const argValue = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : null);
const urlArg = argValue("--url");
const shotsDir = argValue("--shots") ? path.resolve(process.cwd(), argValue("--shots")) : null;
if (shotsDir) mkdirSync(shotsDir, { recursive: true });

const MIN_FONT = 26;
const VIEWPORTS = [
  { name: "1280x720", width: 1280, height: 720 },
  { name: "390x844", width: 390, height: 844 },
];
const TITLE_TEXTS = ["ON AIR", "LIVE FROM THE GARAGE", "GET IT?", "GET IT?!", "THE DAD JOKE RATER", "START", "DEMO 1/2/3", "AWS ENGINE", "SFX ON", "CREDITS: 1 DAD", "POWERED BY AMAZON BEDROCK ML & BEE"];
const verdictWait = live || urlArg ? 60_000 : 15_000;

const results = [];
function record(name, ok, detail = "") {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  -- ${detail}` : ""}`);
}
const ascii = (text) => String(text).replace(/[^\x20-\x7E]/g, "?").slice(0, 240);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const norm = (text) => text.toLowerCase().replace(/[!.\u2019'"\u201c\u201d]/g, "").replace(/\s+/g, " ");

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
    delete env.NEXT_PUBLIC_MCP_URL;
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

/** Layout facts gathered in the page: page overflow, font sizes, weights, overscan. */
function layoutProbe(minFont) {
  const textElements = [...document.querySelectorAll("body *")].filter((el) => {
    if (["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE"].includes(el.tagName)) return false;
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) return false;
    const style = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    return style.display !== "none" && style.visibility !== "hidden" && el.getClientRects().length > 0 && box.width > 1 && box.height > 1;
  });
  const describe = (el, extra) => `${el.tagName.toLowerCase()} "${el.textContent.trim().slice(0, 40)}" ${extra}`;
  const small = textElements.filter((el) => parseFloat(getComputedStyle(el).fontSize) < minFont).map((el) => describe(el, getComputedStyle(el).fontSize));
  const thin = textElements.filter((el) => Number(getComputedStyle(el).fontWeight) < 400).map((el) => describe(el, `weight ${getComputedStyle(el).fontWeight}`));
  const outside = [];
  const stage = [...document.querySelectorAll("div")].find((el) => el.style.width === "1920px" && el.style.height === "1080px");
  if (stage) {
    const box = stage.getBoundingClientRect();
    const safe = { left: box.left + box.width * 0.05 - 1, right: box.right - box.width * 0.05 + 1, top: box.top + box.height * 0.05 - 1, bottom: box.bottom - box.height * 0.05 + 1 };
    for (const el of textElements) {
      if (!stage.contains(el)) continue;
      const r = el.getBoundingClientRect();
      let rect = { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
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
  return {
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
    overflowY: document.documentElement.scrollHeight - window.innerHeight,
    small: small.slice(0, 6),
    smallCount: small.length,
    thin: thin.slice(0, 4),
    outside: outside.slice(0, 6),
    outsideCount: outside.length,
    text: document.body.innerText,
  };
}

function layoutIssues(probe) {
  return [
    probe.overflowX > 1 ? `page ${probe.overflowX}px wider than viewport` : "",
    probe.overflowY > 1 ? `page ${probe.overflowY}px taller than viewport` : "",
    probe.smallCount ? `${probe.smallCount} text < ${MIN_FONT}px: ${probe.small.join(" ; ")}` : "",
    probe.thin.length ? `thin fonts: ${probe.thin.join(" ; ")}` : "",
    probe.outsideCount ? `${probe.outsideCount} outside overscan: ${probe.outside.join(" ; ")}` : "",
  ].filter(Boolean);
}

async function checkRoute(browser, base, route, viewport) {
  const label = `${route} @ ${viewport.name}`;
  const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const problems = watch(page);
  try {
    await page.goto(`${base}${route}`, { waitUntil: "load", timeout: 45_000 });
    await sleep(2_000); // hydration, fonts, first tv-state read / offline retry
    const probe = await page.evaluate(layoutProbe, MIN_FONT);
    const haystack = norm(probe.text);
    const missing = TITLE_TEXTS.filter((t) => !haystack.includes(norm(t)));
    record(`${label}: title screen renders`, missing.length === 0, missing.length ? `missing ${missing.map(ascii).join(" | ")}` : "");
    const issues = layoutIssues(probe);
    record(`${label}: 16:9 stage fits, text >= ${MIN_FONT}px, inside overscan`, issues.length === 0, ascii(issues.join(" | ")));
    record(`${label}: zero console / hydration / network errors`, problems.length === 0, problems.slice(0, 5).join(" || "));
  } catch (error) {
    record(`${label}: loads`, false, ascii(error.message));
  } finally {
    await context.close();
  }
}

// ---------------------------------------------------------------- keyboard walkthrough

let failShot = 0;
async function step(name, fn, page) {
  try {
    await fn();
    record(name, true);
    return true;
  } catch (error) {
    let where = "";
    if (shotsDir && page) {
      failShot += 1;
      const file = path.join(shotsDir, `FAIL-${failShot}.png`);
      await page.screenshot({ path: file }).catch(() => undefined);
      where = ` [screenshot FAIL-${failShot}.png]`;
    }
    record(name, false, ascii(error.message.split("\n")[0]) + where);
    return false;
  }
}

function driver(page, route) {
  const tag = route === "/" ? "console" : "tv";
  // <body> means "nothing focused" (its textContent would match every pattern).
  const focusedText = () =>
    page.evaluate(() => (document.activeElement && document.activeElement !== document.body ? document.activeElement.textContent ?? "" : "").replace(/\s+/g, " ").trim());
  return {
    async press(key, times = 1) {
      for (let i = 0; i < times; i += 1) {
        await page.keyboard.press(key);
        await sleep(140);
      }
    },
    async text(text, timeoutMs = 6_000) {
      const needle = norm(text);
      try {
        await page.waitForFunction((n) => document.body.innerText.toLowerCase().replace(/[!.\u2019'"\u201c\u201d]/g, "").replace(/\s+/g, " ").includes(n), needle, { timeout: timeoutMs });
      } catch {
        throw new Error(`text "${text}" not on screen after ${timeoutMs} ms`);
      }
    },
    async noText(text, timeoutMs = 6_000) {
      const needle = norm(text);
      await page.waitForFunction((n) => !document.body.innerText.toLowerCase().replace(/[!.\u2019'"\u201c\u201d]/g, "").replace(/\s+/g, " ").includes(n), needle, { timeout: timeoutMs });
    },
    async focus(pattern, timeoutMs = 4_000) {
      try {
        await page.waitForFunction(
          (src) => document.activeElement !== document.body && new RegExp(src, "i").test(document.activeElement?.textContent ?? ""),
          pattern.source,
          { timeout: timeoutMs },
        );
      } catch {
        throw new Error(`expected focus on /${pattern.source}/, got "${await focusedText()}"`);
      }
    },
    /** Presses `key` until the focused element matches (D-pad travel), at most `max` presses. */
    async travel(key, pattern, max = 6) {
      for (let i = 0; i < max; i += 1) {
        if (new RegExp(pattern.source, "i").test(await focusedText())) return;
        await this.press(key);
      }
      if (!new RegExp(pattern.source, "i").test(await focusedText())) throw new Error(`${key} x${max} did not reach /${pattern.source}/ (focus "${await focusedText()}")`);
    },
    async ring() {
      const ring = await page.evaluate(() => {
        const s = getComputedStyle(document.activeElement);
        return { width: parseFloat(s.outlineWidth) || 0, color: s.outlineColor };
      });
      if (ring.width < 4) throw new Error(`focus ring ${ring.width}px`);
    },
    async layout(screen) {
      // Probe the settled frame: entry animations (screen fade, verdict stamp) must finish first.
      await page
        .waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getComputedTiming().iterations === Infinity), null, { timeout: 4_000 })
        .catch(() => undefined);
      const issues = layoutIssues(await page.evaluate(layoutProbe, MIN_FONT));
      if (shotsDir) {
        // Clean documentation captures: let transient toasts expire first (screenshot runs only).
        await page.waitForFunction(() => !document.querySelector("[aria-live=polite] > div.animate-screen"), null, { timeout: 6_000 }).catch(() => undefined);
        await page.screenshot({ path: path.join(shotsDir, `${tag}-${screen}.png`) });
      }
      if (issues.length) throw new Error(`${screen}: ${issues.join(" | ")}`);
    },
  };
}

async function walkthrough(browser, base, route) {
  const fakeMic = route === "/";
  // Screenshots render at 1.5x (1920x1080 pixels) so the pixel art stays crisp; layout is measured in CSS px either way.
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: shotsDir ? 1.5 : 1, permissions: fakeMic ? ["microphone"] : [] });
  const page = await context.newPage();
  const problems = watch(page);
  const d = driver(page, route);
  const name = (text) => `${route} keys: ${text}`;
  const turn = async (player, viaTimer) => {
    await d.text(`PLAYER ${player} OF 2`);
    await d.focus(/LISTEN/);
    await d.layout(`p${player}-ready`);
    await d.press("Enter");
    await d.text("LISTENING");
    await d.focus(/STOP/);
    await d.press("ArrowUp"); // "/" lands in the joke input (empty caret = Left leaves it), "/tv" on SAMPLE JOKE
    await d.travel("ArrowLeft", /SAMPLE JOKE/, 2);
    await d.press("Enter");
    await d.text("SAMPLE", 3_000);
    await d.layout(`p${player}-listening`);
    await d.travel("ArrowDown", /STOP/, 4);
    await d.press("Enter");
    await d.text("LAUGH... OR GROAN");
    await d.focus(/DAD GROAN|ROARING LAUGH|PITY CHUCKLE|CRICKETS/);
    await d.layout(`p${player}-reaction`);
    if (!viaTimer) {
      await d.press("ArrowRight");
      await d.focus(/PITY CHUCKLE|CRICKETS|ROARING LAUGH|DAD GROAN/);
      await d.press("Enter");
    }
    await d.text("THE DAD COUNCIL IS JUDGING", viaTimer ? 9_000 : 4_000);
    await d.layout(`p${player}-judging`);
    await d.text(`PLAYER ${player} OF 2 VERDICT`, verdictWait);
  };

  try {
    await page.goto(`${base}${route}`, { waitUntil: "load", timeout: 45_000 });
    await sleep(1_800);
    await step(name("Title focuses START with a 4px gold ring"), async () => {
      await d.focus(/START/);
      await d.ring();
      await d.layout("title");
    }, page);
    await step(name("START -> Player 1 Ready, arrows reach the topic shuffle"), async () => {
      await d.press("Enter");
      await d.text("STEP UP TO THE MIC");
      await d.focus(/LISTEN/);
      await d.press("ArrowUp");
      const left = await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? "");
      if (!/topic idea/i.test(left)) throw new Error(`ArrowUp focused "${left}"`);
      await d.travel("ArrowDown", /LISTEN/, 3);
    }, page);
    await step(name(`Player 1: Listen -> Sample -> Stop -> ${fakeMic ? "4 s live mic capture" : "D-pad preset"} -> Judging -> Verdict`), () => turn(1, fakeMic), page);
    await step(name("Verdict: stamp, score, 5 ML class bars, k-NN, roast; NEXT PLAYER focused"), async () => {
      await d.focus(/NEXT PLAYER/);
      for (const t of ["BEDROCK ML CLASSIFIER", "DAD PUN", "GROAN WORDPLAY", "AWS CLOUD DAD", "STAND-UP", "NON-JOKE", "k-NN CLICHE", "TEXT WIT", "ROOM SOUND", "/ 100"]) await d.text(t, 2_000);
      await d.layout("p1-verdict");
    }, page);
    await step(name(live ? "DAD APPROVED teaches the live model (centroid toast)" : "DAD APPROVED is disabled on a stage-safe replay"), async () => {
      await d.press("ArrowRight");
      if (live) {
        await d.focus(/DAD APPROVED/);
        await d.press("Enter");
        await d.text("UPDATED LIVE", 15_000);
        await d.focus(/NEXT PLAYER/); // the vote buttons lock; focus moves to the primary CTA
      } else {
        await d.focus(/AWS ML ENGINE/);
        await d.text("STAGE-SAFE REPLAY", 2_000);
      }
    }, page);
    await step(name("AWS ML ENGINE opens the CRT Inspector; D-pad visits all 5 tabs; Escape closes"), async () => {
      await d.travel("ArrowRight", /AWS ML ENGINE/, 4);
      await d.press("Enter");
      await d.text("AWS LIVE ML & ENGINE INSPECTOR");
      await d.focus(/CLOSE/);
      await d.text("EMBEDDING MODEL");
      await d.text(live ? "amazon.nova-2-multimodal-embeddings-v1:0" : "STAGE-SAFE REPLAY");
      await d.text("COSINE");
      await d.layout("inspector-ml");
      await d.press("ArrowDown", 2);
      await d.travel("ArrowLeft", /^ML ENGINE$/, 6);
      const tabs = [
        ["AGENT PIPELINE", "MULTI-MODEL AGENTIC PIPELINE", "inspector-pipeline"],
        ["STRANDS TOOLS", "4 FORCED STRANDS", "inspector-tools"],
        ["B2B & SCALE", "ZERO-REWRITE ENTERPRISE SCALE PATH", "inspector-scale"],
        ["ARCHITECTURE", "", "inspector-architecture"],
      ];
      for (const [tab, body, shot] of tabs) {
        await d.press("ArrowRight");
        await d.focus(new RegExp(tab.replace("&", "&")));
        if (body) await d.text(body);
        await d.layout(shot);
      }
      await page.waitForFunction(() => {
        const img = document.querySelector('img[src="/architecture-diagram.svg"]');
        return img instanceof HTMLImageElement && img.complete && img.naturalWidth >= 1600;
      }, null, { timeout: 8_000 });
      await d.press("Escape");
      await d.noText("AWS LIVE ML & ENGINE INSPECTOR");
      await d.focus(/AWS ML ENGINE/);
    }, page);
    await step(name("NEXT PLAYER -> Player 2 turn -> Verdict focuses FINAL RESULTS"), async () => {
      await d.travel("ArrowLeft", /NEXT PLAYER/, 5);
      await d.press("Enter");
      await turn(2, false);
      await d.focus(/FINAL RESULTS/);
      await d.layout("p2-verdict"); // usually a repeat: k-NN cliche, Memory note and upgraded punchline all on screen
    }, page);
    await step(name("FINAL RESULTS -> Final Showdown with 2-player table; PLAY AGAIN focused"), async () => {
      await d.press("Enter");
      for (const t of ["TONIGHT'S CHAMPION DAD", "EVERYBODY LOSES", "PLAYER 1", "PLAYER 2", "TOTAL SCORE", "PEAK ROOM dB", "DAD JOKE ML %"]) await d.text(t, 3_000);
      await d.focus(/PLAY AGAIN/);
      await d.layout("final");
    }, page);
    await step(name("DEMO 3 from the HUD: Guardrail ejection banner, 00 / BANNED"), async () => {
      await d.press("ArrowUp");
      await d.travel("ArrowLeft", /DEMO 1\/2\/3/, 3);
      await d.press("Enter");
      await d.focus(/DEMO 1 /);
      await d.press("ArrowDown", 2);
      await d.focus(/DEMO 3 /);
      await d.press("Enter");
      await d.text("PLAYER 1 OF 2 VERDICT", verdictWait);
      await d.text("HOOKED OFF STAGE");
      await d.text("BANNED");
      await d.focus(/NEXT PLAYER/);
      await d.layout("guardrail");
    }, page);
    await step(name("NEXT PLAYER runs the queued Turn 4: it scores cleanly"), async () => {
      await d.press("Enter");
      await d.text("PLAYER 2 OF 2 VERDICT", verdictWait);
      await d.noText("BANNED", 2_000);
      await d.focus(/FINAL RESULTS/);
    }, page);
    await step(name("B2B switch in the Inspector relabels the show; switch back"), async () => {
      await d.travel("ArrowRight", /AWS ML ENGINE/, 4);
      await d.press("Enter");
      await d.press("ArrowDown", 2); // CLOSE -> engine mode row -> tab row (lands on the right-most tab)
      await d.travel("ArrowLeft", /B2B & SCALE/, 6);
      await d.press("ArrowDown");
      await d.focus(/SWITCH TO B2B KEYNOTE SENTIMENT VIEW/);
      await d.press("Enter");
      await d.text("VIEW 2");
      await d.focus(/SWITCH BACK TO DAD JOKE CLUB VIEW/);
      await d.press("Enter");
      await d.text("SWITCH TO B2B KEYNOTE SENTIMENT VIEW");
      await d.press("Escape");
      await d.noText("AWS LIVE ML & ENGINE INSPECTOR");
    }, page);
    await step(name("Back (Escape) walks Final -> Title"), async () => {
      await d.travel("ArrowLeft", /FINAL RESULTS/, 5);
      await d.press("Enter");
      await d.text("TONIGHT'S CHAMPION DAD");
      await d.press("Escape");
      await d.text("THE DAD JOKE RATER");
      await d.focus(/START/);
    }, page);
    if (route === "/tv") {
      await step(name("Silk Back (history) stays on /tv"), async () => {
        await page.goBack({ timeout: 3_000 }).catch(() => undefined);
        await sleep(300);
        if (!page.url().includes("/tv")) throw new Error(`left /tv for ${page.url()}`);
      });
    }
    record(name("zero console / hydration / network errors during the walkthrough"), problems.length === 0, problems.slice(0, 5).join(" || "));
  } finally {
    await context.close();
  }
}

// ---------------------------------------------------------------- main

async function main() {
  const server = urlArg ? { base: urlArg.replace(/\/+$/, ""), child: null, mode: "external server" } : await startServer();
  console.log(`verify-ui: ${server.base} (${server.mode})${shotsDir ? `, screenshots -> ${ascii(shotsDir)}` : ""}`);
  if (live || urlArg) {
    const post = (body) => fetch(`${server.base}/api/stage`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
    const persona = await post({ update: { persona_mode: "DAD_JOKE_CLUB" } });
    console.log(`live bridge: persona ${persona.ok ? "View 1" : persona.error_code}`);
  }
  const browser = await chromium.launch({
    executablePath: findBrowser(),
    headless: true,
    args: ["--autoplay-policy=no-user-gesture-required", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
  });
  try {
    for (const route of ["/", "/tv"]) for (const viewport of VIEWPORTS) await checkRoute(browser, server.base, route, viewport);
    for (const route of ["/tv", "/"]) await walkthrough(browser, server.base, route);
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
