// M012/S03-T1 browser installability check: connects to the managed
// gsd-browser session over CDP (same harness as scripts/uat-capture.mjs),
// loads the production container URL, and asserts:
//   - zero console errors / page errors
//   - /manifest.webmanifest fetches and parses as JSON with expected fields
//   - navigator.serviceWorker.getRegistration() resolves non-null
//   - visual notch/cutout check at mobile width (fullscreen display:
//     screenshot at 375px for inspection; env(safe-area-inset-*) padding is
//     added only if overlap is visible — no layout change without evidence)
// Usage: node scripts/verify-pwa-browser.mjs [cdpPort]
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(
  "/opt/homebrew/lib/node_modules/@opengsd/gsd-pi/node_modules/",
);

const findCdpPort = () => {
  const out = execSync(
    "ps aux | grep 'chrome-for-testing/chrome/mac_arm' | grep -v Helper | grep -v grep",
    { encoding: "utf8" },
  );
  const pids = out
    .trim()
    .split("\n")
    .map((l) => l.trim().split(/\s+/)[1]);
  for (const pid of pids) {
    try {
      const lsof = execSync(`lsof -nP -p ${pid} 2>/dev/null | grep LISTEN`, {
        encoding: "utf8",
        stdio: ["pipe", "pipe", "ignore"],
      });
      const m = lsof.match(/127\.0\.0\.1:(\d+)/);
      if (m) return Number(m[1]);
    } catch {
      // no listen socket on this pid — try the next candidate
    }
  }
  throw new Error("no CDP listen socket found");
};

const port = Number(process.argv[2]) || findCdpPort();
const BASE = "http://127.0.0.1:3000";
const outDir = ".gsd/uat-shots/12-s03";
mkdirSync(outDir, { recursive: true });

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
  if (!ok) failures++;
};

const { chromium } = require("playwright-core");
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
const page =
  browser
    .contexts()
    .flatMap((c) => c.pages())
    .find((p) => p.url().includes("127.0.0.1:3000")) ??
  (await browser.contexts()[0].newPage());

const consoleErrors = [];
const pageErrors = [];
const failedRequests = [];
page.on("console", (msg) => {
  if (msg.type() === "error") consoleErrors.push(msg.text());
});
page.on("pageerror", (err) => pageErrors.push(String(err)));
page.on("requestfailed", (r) => {
  if (r.failure()?.errorText !== "net::ERR_ABORTED") failedRequests.push(`${r.url()} ${r.failure()?.errorText}`);
});

// Load with SW registration + manifest fetch settled.
await page.goto(BASE + "/", { waitUntil: "networkidle" });
await page.waitForTimeout(1500);

check("zero console errors", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));
check("zero uncaught page errors", pageErrors.length === 0, pageErrors.slice(0, 3).join(" | "));
check("zero failed requests (non-abort)", failedRequests.length === 0, failedRequests.slice(0, 3).join(" | "));

// Manifest fetches, parses, and carries the expected installability fields.
const manifest = await page.evaluate(async () => {
  const res = await fetch("/manifest.webmanifest");
  const json = await res.json();
  return { status: res.status, json };
});
check("/manifest.webmanifest fetches from the page", manifest.status === 200);
check("manifest name/short_name present", manifest.json.name === "Uncster" && manifest.json.short_name === "Uncster");
check("manifest display fullscreen", manifest.json.display === "fullscreen");
check("manifest start_url /", manifest.json.start_url === "/");
check("manifest declares 192+512 any icons", [192, 512].every((s) =>
  manifest.json.icons.some((i) => i.sizes === `${s}x${s}` && i.purpose.includes("any")),
));
check("manifest declares maskable icons", manifest.json.icons.some((i) => i.purpose === "maskable"));

// Service worker registers in the production build.
const swState = await page.evaluate(async () => {
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) return { registered: false };
  return {
    registered: true,
    scope: reg.scope,
    state: reg.installing?.state ?? reg.waiting?.state ?? reg.active?.state,
  };
});
check("service worker registration resolves", swState.registered === true, JSON.stringify(swState));

// Link-rel manifest parsed by the browser (document-level, not just fetch).
const linkHref = await page.evaluate(() =>
  document.querySelector('link[rel="manifest"]')?.getAttribute("href"),
);
check("document has link rel=manifest", linkHref === "/manifest.webmanifest");
const iconHref = await page.evaluate(() =>
  document.querySelector('link[rel="icon"]')?.getAttribute("href"),
);
check("document has icon favicon link", iconHref === "/icon-192.png");

// Notch/cutout visual check: mobile-width screenshot. Fullscreen display +
// viewport-fit=cover means content runs edge-to-edge on cutout devices; the
// DECISION is: only add env(safe-area-inset-*) padding if overlap is visible.
// Capture at 375x812 (iPhone X-class aspect) for inspection.
await page.setViewportSize({ width: 375, height: 812 });
await page.goto(BASE + "/", { waitUntil: "networkidle" });
await page.screenshot({ path: `${outDir}/fullscreen-375.png` });
console.log(`notch-inspection screenshot: ${outDir}/fullscreen-375.png`);

console.log(failures === 0 ? "verify-pwa-browser: ALL PASS" : `verify-pwa-browser: ${failures} FAILURES`);
await browser.close();
process.exit(failures === 0 ? 0 : 1);