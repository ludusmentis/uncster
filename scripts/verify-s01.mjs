/**
 * M012/S01 slice verification (T01): PWA manifest, brand icons, and theme
 * wiring. Boots the plain dev server (like verify-dev-server.mjs), then
 * checks over HTTP:
 *
 *   1. /manifest.webmanifest serves 200 from root with Chrome installability
 *      basics: name/short_name 'Uncster', start_url '/', scope '/',
 *      display 'fullscreen', background_color/theme_color '#141414'
 *      (--bg-page), and icon entries for 192/512 including maskable.
 *   2. All four icon PNGs serve 200 from root, are real PNGs (magic bytes),
 *      and have exactly the advertised IHDR dimensions.
 *   3. index.html (served) references the manifest, uses /icon-192.png as
 *      favicon, sets meta theme-color #141414, and has viewport-fit=cover.
 *
 * Negative checks are folded in: icon responses must be image/png
 * (catches the SPA fallback serving HTML with a 200), icon manifest entries
 * must match the served files exactly, theme_color must equal
 * background_color (Android status bar consistency), and a bogus icon path
 * must not be referenced by the manifest.
 *
 *   node scripts/verify-s01.mjs
 *
 * Exits 0 when every check passes; prints failures and exits 1 otherwise.
 */
import { spawn } from 'node:child_process';

const PORT = '3000';
const BASE = `http://127.0.0.1:${PORT}`;

const EXPECTED_MANIFEST = {
  name: 'Uncster',
  short_name: 'Uncster',
  start_url: '/',
  scope: '/',
  display: 'fullscreen',
  background_color: '#141414',
  theme_color: '#141414',
};

const ICON_FILES = [
  ['icon-192.png', 192],
  ['icon-512.png', 512],
  ['icon-maskable-192.png', 192],
  ['icon-maskable-512.png', 512],
];

const failures = [];
function pass(label) {
  console.log(`PASS ${label}`);
}
function fail(label, detail) {
  failures.push(label);
  console.error(`FAIL ${label}${detail ? ` — ${detail}` : ''}`);
}

// Spawn detached so we can signal the ENTIRE process group (npx + vite).
const vite = spawn('npx', ['vite', '--port', PORT], {
  stdio: ['ignore', 'pipe', 'pipe'],
  detached: true,
});
let viteErr = '';
vite.stderr.on('data', (d) => { viteErr += d.toString(); });

async function waitForServer(timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(BASE);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`dev server did not become ready; vite stderr: ${viteErr}`);
}

async function checkManifest() {
  const res = await fetch(`${BASE}/manifest.webmanifest`);
  if (res.status !== 200) {
    fail('manifest serves 200 from root', `status ${res.status}`);
    return;
  }
  pass('manifest serves 200 from root');
  const ctype = res.headers.get('content-type') ?? '';
  if (!/json|webmanifest/.test(ctype)) {
    fail('manifest content-type is json/webmanifest', ctype);
  } else {
    pass('manifest content-type is json/webmanifest');
  }
  const body = await res.text();
  let manifest;
  try {
    manifest = JSON.parse(body);
  } catch (e) {
    fail('manifest parses as JSON', e.message);
    return;
  }
  pass('manifest parses as JSON');

  for (const [key, expected] of Object.entries(EXPECTED_MANIFEST)) {
    if (manifest[key] === expected) {
      pass(`manifest ${key} === '${expected}'`);
    } else {
      fail(`manifest ${key} === '${expected}'`, `got ${JSON.stringify(manifest[key])}`);
    }
  }
  if (manifest.theme_color === manifest.background_color) {
    pass('manifest theme_color equals background_color');
  } else {
    fail('manifest theme_color equals background_color');
  }

  const icons = Array.isArray(manifest.icons) ? manifest.icons : [];
  const find = (size, purpose) =>
    icons.find(
      (i) =>
        i.sizes === `${size}x${size}` &&
        (i.purpose ?? 'any').split(/\s+/).includes(purpose) &&
        i.type === 'image/png',
    );
  for (const size of [192, 512]) {
    if (find(size, 'any')) pass(`manifest declares ${size}x${size} 'any' png icon`);
    else fail(`manifest declares ${size}x${size} 'any' png icon`);
  }
  for (const size of [192, 512]) {
    if (find(size, 'maskable')) pass(`manifest declares ${size}x${size} 'maskable' png icon`);
    else fail(`manifest declares ${size}x${size} 'maskable' png icon`);
  }
  // Every declared icon src must be one of the files we actually ship — a
  // declared-but-missing icon breaks installability silently.
  const shipped = new Set(ICON_FILES.map(([f]) => `/${f}`));
  const declared = icons.map((i) => i.src);
  const undeclared = declared.filter((src) => !shipped.has(src));
  if (declared.length > 0 && undeclared.length === 0) {
    pass('every manifest icon src maps to a shipped file');
  } else {
    fail('every manifest icon src maps to a shipped file', `unshipped: ${undeclared.join(', ') || 'none declared'}`);
  }
}

async function checkIcon(file, size) {
  const res = await fetch(`${BASE}/${file}`);
  if (res.status !== 200) {
    fail(`${file} serves 200 from root`, `status ${res.status}`);
    return;
  }
  pass(`${file} serves 200 from root`);
  const ctype = res.headers.get('content-type') ?? '';
  if (ctype.includes('image/png')) {
    pass(`${file} content-type is image/png`);
  } else {
    // 200 + HTML here means the SPA fallback swallowed the path — not a
    // real icon. Caught both here and by the magic-byte check below.
    fail(`${file} content-type is image/png`, ctype);
  }
  const b = Buffer.from(await res.arrayBuffer());
  const sigOk = b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a';
  if (!sigOk) {
    fail(`${file} is a real PNG (magic bytes)`);
    return;
  }
  pass(`${file} is a real PNG (magic bytes)`);
  const w = b.readUInt32BE(16);
  const h = b.readUInt32BE(20);
  if (w === size && h === size) {
    pass(`${file} is exactly ${size}x${size}`);
  } else {
    fail(`${file} is exactly ${size}x${size}`, `got ${w}x${h}`);
  }
}

async function checkIndexHtml() {
  const res = await fetch(BASE);
  if (res.status !== 200) {
    fail('index.html serves 200', `status ${res.status}`);
    return;
  }
  const html = await res.text();
  const needs = [
    ['<link rel="manifest" href="/manifest.webmanifest"', 'manifest link'],
    ['<link rel="icon" href="/icon-192.png"', 'favicon link uses /icon-192.png'],
    ['<meta name="theme-color" content="#141414"', 'meta theme-color #141414'],
    ['viewport-fit=cover', 'viewport-fit=cover in viewport meta'],
  ];
  for (const [needle, label] of needs) {
    if (html.includes(needle)) pass(`index.html: ${label}`);
    else fail(`index.html: ${label}`, `missing '${needle}'`);
  }
}

try {
  await waitForServer();
  console.log('verify-s01: dev server up');
  await checkManifest();
  for (const [file, size] of ICON_FILES) await checkIcon(file, size);
  await checkIndexHtml();
} catch (err) {
  console.error(`FAIL ${err.message}`);
  process.exitCode = 1;
} finally {
  killTree();
}

if (failures.length > 0) {
  console.error(`verify-s01 FAILED: ${failures.length} failing check(s)`);
  process.exitCode = 1;
} else {
  console.log('verify-s01 passed: manifest, icons, and index.html wiring all serve as specified.');
}

function killTree() {
  if (vite.killed || vite.exitCode !== null) return;
  try {
    // Negative pid = signal the whole detached process group (npx + vite).
    process.kill(-vite.pid, 'SIGTERM');
  } catch {
    // Group already gone; fall back to direct kill in case the group id differs.
    try { vite.kill('SIGTERM'); } catch { /* already exited */ }
  }
}

// Never leave an orphaned vite holding port 3000, even on signals.
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(sig, () => { killTree(); process.exit(1); });
}
process.on('exit', killTree);
