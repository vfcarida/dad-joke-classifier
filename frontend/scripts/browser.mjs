/**
 * Finds a locally installed Chromium-family browser for playwright-core (no browser download).
 * Order: CHROME_PATH env var, then the usual Chrome / Edge / Chromium install paths for
 * Windows, macOS and Linux.
 */
import { existsSync } from "node:fs";
import path from "node:path";

function candidates() {
  const list = [];
  if (process.env.CHROME_PATH) list.push(process.env.CHROME_PATH);
  if (process.platform === "win32") {
    const roots = [process.env["PROGRAMFILES(X86)"], process.env.PROGRAMFILES, process.env.LOCALAPPDATA].filter(Boolean);
    for (const root of roots) {
      list.push(path.join(root, "Google", "Chrome", "Application", "chrome.exe"));
      list.push(path.join(root, "Microsoft", "Edge", "Application", "msedge.exe"));
      list.push(path.join(root, "Chromium", "Application", "chrome.exe"));
    }
  } else if (process.platform === "darwin") {
    list.push(
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
    );
  } else {
    list.push(
      "/usr/bin/google-chrome",
      "/usr/bin/google-chrome-stable",
      "/usr/bin/chromium",
      "/usr/bin/chromium-browser",
      "/usr/bin/microsoft-edge",
      "/snap/bin/chromium",
    );
  }
  return list;
}

export function findBrowser() {
  const found = candidates().find((candidate) => existsSync(candidate));
  if (!found) {
    throw new Error("No Chrome, Edge or Chromium found. Install one or set CHROME_PATH to its executable.");
  }
  return found;
}
