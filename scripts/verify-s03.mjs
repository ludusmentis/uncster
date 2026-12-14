// M012/S03-T1 verify: production build, Docker/nginx serving of PWA artifacts,
// SPA fallback intact, and browser installability.
//
// 1. npm run build (real, to dist/) and assert dist/ contains
//    manifest.webmanifest, sw.js, icon-192.png, icon-512.png; index.html
//    links the manifest and the icon-as-favicon.
// 2. docker compose up -d --build; HTTP-probe:
//      /manifest.webmanifest -> 200, manifest/json content-type
//      /sw.js                -> 200, text/javascript
//      /icon-192.png         -> 200, image/png (serves the icon; favicon
//                               link in index.html resolves to it)
//      /icon-512.png         -> 200, image/png
//      none of the above may be SPA-fallback HTML
//      /some-unknown-route   -> 200, text/html index (SPA fallback intact)
//      /callback             -> 200, text/html index (OAuth return intact)
// 3. Spawn scripts/verify-pwa-browser.mjs (managed browser session over CDP):
//      zero console errors, manifest fetch parses, SW registers.
// 4. docker compose down.
// Usage: node scripts/verify-s03.mjs
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const SERVICE = "app";
const BASE = "http://127.0.0.1:3000";
const failures = [];
let checks = 0;
function check(name, ok, detail = "") {
  checks++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
  if (!ok) failures.push(name);
}

function compose(args, opts = {}) {
  return execFileSync("docker", ["compose", ...args], { encoding: "utf8", cwd: root, ...opts });
}
try {
  process.on("exit", () => {
    try { compose(["down", "--remove-orphans"], { stdio: "pipe" }); } catch { /* best effort */ }
  });
} catch { /* node exit hook */ }

// ── 1. Real production build to dist/ ────────────────────────────────────────
console.log("npm run build ...");
execFileSync("npm", ["run", "build"], { cwd: root, stdio: "inherit" });
for (const f of ["manifest.webmanifest", "sw.js", "icon-192.png", "icon-512.png", "icon-maskable-192.png", "icon-maskable-512.png", "index.html"]) {
  check(`dist/${f} emitted`, existsSync(join(root, "dist", f)));
}
const indexHtml = readFileSync(join(root, "dist", "index.html"), "utf8");
check("index.html links /manifest.webmanifest", indexHtml.includes('href="/manifest.webmanifest"'));
check("index.html uses icon-192.png as favicon", indexHtml.includes('<link rel="icon" href="/icon-192.png"'));
check("index.html has viewport-fit=cover", /viewport-fit=cover/.test(indexHtml));

// ── 2. Docker compose + HTTP probes ─────────────────────────────────────────
console.log("docker compose up -d --build ...");
compose(["up", "-d", "--build"], { stdio: "inherit" });
let ready = false;
for (let i = 0; i < 60; i++) {
  try {
    const res = await fetch(`${BASE}/`);
    if (res.ok) { ready = true; break; }
  } catch { /* retry */ }
  await new Promise((r) => setTimeout(r, 500));
}
check("compose service responds on port 3000", ready);
if (!ready) {
  compose(["logs", SERVICE], { stdio: "inherit" });
  process.exit(1);
}

const STATIC = [
  ["/manifest.webmanifest", "application/manifest+json", ["/"]],
  ["/sw.js", "text/javascript", ["/"]],
  ["/icon-192.png", "image/png", []],
  ["/icon-512.png", "image/png", []],
];
for (const [path, ctype, altTypes] of STATIC) {
  const res = await fetch(`${BASE}${path}`);
  const ct = (res.headers.get("content-type") ?? "").split(";")[0];
  const okType = ctype === ct || altTypes.includes(ct);
  const isHtml = ct.includes("text/html");
  check(
    `${path} -> 200 ${okType ? ctype : ct}`,
    res.status === 200 && okType && !isHtml,
    isHtml ? "SERVED AS text/html — caught by SPA fallback" : `content-type ${ct}, ${res.headers.get("content-length") ?? "?"} bytes`,
  );
}

// SPA fallback must remain intact.
for (const path of ["/some-unknown-route", "/callback"]) {
  const res = await fetch(`${BASE}${path}`);
  const ct = res.headers.get("content-type") ?? "";
  const body = await res.text();
  check(`${path} -> index.html fallback`, res.status === 200 && ct.includes("text/html") && body.includes('<div id="root">'));
}

// ── 3. Managed-browser installability check ─────────────────────────────────
console.log("scripts/verify-pwa-browser.mjs ...");
const browser = spawnSync("node", [join(root, "scripts", "verify-pwa-browser.mjs")], {
  cwd: root,
  stdio: "inherit",
});
check("browser PWA installability check", browser.status === 0, `exit ${browser.status}`);

console.log("docker compose down ...");
if (failures.length > 0) {
  console.error(`FAILED checks (${failures.length}):`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log("\nverify-s03: ALL PASS");