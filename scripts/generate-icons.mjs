/**
 * M012/S01/T01 icon generator: renders the Uncster 'U' brand icon PNGs into
 * public/ using the project's chrome-for-testing binary + playwright-core
 * over CDP (same browser infrastructure as scripts/uat-run.mjs /
 * scripts/uat-capture.mjs — no new dependencies).
 *
 *   node scripts/generate-icons.mjs
 *
 * Art (DECIDED in the task plan): the letter 'U' in Monoton (the wordmark
 * font, --font-display) styled faithfully like the .neon-title wordmark —
 * white glyph with the layered pink neon glow on the #141414 page background.
 * The glow stack ratios are taken verbatim from .neon-title (44px wordmark,
 * 3/7/15/28/55px blurs over #ffffff, #ff007f ×2, #ff1493, #b30059) expressed
 * in em so they scale with the glyph. The maskable variants are the same art
 * with the glyph inset to 80% so it stays inside Android's circular safe
 * zone (inner 80% diameter).
 *
 * Why CDP + emulated viewport instead of `chrome --screenshot`:
 * headless=new clamps the real window (min width 500, height -87 for virtual
 * chrome), so small window sizes crop the art. An emulated 192x192 viewport
 * plus an exact screenshot clip gives dimensionally exact PNGs.
 *
 * The page auto-fits the glyph to a fixed fraction of the canvas using
 * canvas TextMetrics and REFUSES to render unless document.fonts.check
 * confirms real Monoton (a serif fallback would silently produce wrong art).
 * PNG signature + dimensions are re-checked after writing.
 */

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';

const CHROME_BIN =
  '/Users/orlorenz/chrome-for-testing/chrome/mac_arm-156.0.8078.47/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';

// Same playwright-core resolution as scripts/uat-capture.mjs (committed
// pattern): it is not a project dependency, it ships with the gsd-pi install.
const require = createRequire(
  '/opt/homebrew/lib/node_modules/@opengsd/gsd-pi/node_modules/',
);

const BG = '#141414';
const GLOW_LAYERS = [
  [0.068, '#ffffff'],
  [0.159, '#ff007f'],
  [0.341, '#ff007f'],
  [0.636, '#ff1493'],
  [1.25, '#b30059'],
];

// Variants: glyph width as a fraction of the canvas. Maskable = same art with
// the glyph inset ~20% (0.8x) for Android's circular safe zone.
const VARIANTS = [
  { file: 'icon-192.png', size: 192, target: 0.56 },
  { file: 'icon-512.png', size: 512, target: 0.56 },
  { file: 'icon-maskable-192.png', size: 192, target: 0.56 * 0.8 },
  { file: 'icon-maskable-512.png', size: 512, target: 0.56 * 0.8 },
];

async function fetchWithTimeout(url, ms, binary = false, userAgent = null) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(ms),
    headers: userAgent ? { 'User-Agent': userAgent } : {},
  });
  if (!res.ok) throw new Error(`fetch ${url} -> HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length === 0) throw new Error(`fetch ${url} -> empty body`);
  return binary ? buf : buf.toString('utf8');
}

/** Download the Monoton font (Google Fonts CSS -> single-file TTF URL). */
async function downloadMonoton(dir) {
  // No custom UA: Google Fonts then serves the legacy css with ONE
  // format('truetype') full-font URL (no unicode-range subsets — a subset
  // woff2 "loads" fine but can lack the 'U' glyph entirely, which silently
  // falls back to a serif fallback).
  const css = await fetchWithTimeout(
    'https://fonts.googleapis.com/css2?family=Monoton&display=swap',
    15_000,
  );
  const m = css.match(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+\.(?:ttf|otf))\)/);
  if (!m) throw new Error('Monoton CSS fetched but no truetype font URL found (malformed response)');
  const font = await fetchWithTimeout(m[1], 15_000, true);
  if (font.length < 20_000) {
    throw new Error(`downloaded Monoton font is suspiciously small (${font.length}B) — likely a subset without the 'U' glyph`);
  }
  const file = path.join(dir, 'monoton.ttf');
  writeFileSync(file, font);
  return file;
}

function iconHtml(fontDataUri) {
  const shadows = GLOW_LAYERS.map(([em, color]) => `0 0 ${em}em ${color}`).join(', ');
  // Auto-fit: measure 'U' at a 100px probe, scale so glyph width hits the
  // requested fraction of the canvas, then center the span. fit() runs after
  // the font is loaded so metrics are the real Monoton metrics, and it gates
  // on document.fonts.check — no render on fallback.
  return `<!doctype html>
<html><head><meta charset="utf-8"><style>
  @font-face { font-family: 'Monoton'; src: url(${fontDataUri}) format('truetype'); font-display: block; }
  html, body { margin: 0; padding: 0; background: ${BG}; }
  #stage { position: fixed; inset: 0; background: ${BG};
           display: flex; align-items: center; justify-content: center; }
  #glyph { font-family: 'Monoton'; font-weight: 400; color: #ffffff;
           line-height: 1; letter-spacing: 0; text-shadow: ${shadows};
           visibility: hidden; }
</style></head>
<body><div id="stage"><span id="glyph">U</span></div>
<script>
  const p = new URLSearchParams(location.search);
  const size = Number(p.get('size'));
  const target = Number(p.get('target'));
  const glyph = document.getElementById('glyph');
  function fit() {
    if (!document.fonts.check('100px Monoton')) {
      document.documentElement.dataset.font = 'missing';
      return;
    }
    document.documentElement.dataset.font = 'ok';
    const c = document.createElement('canvas').getContext('2d');
    c.font = '100px Monoton';
    const m = c.measureText('U');
    const px = (target * size * 100) / m.width;
    glyph.style.fontSize = px + 'px';
    glyph.style.visibility = 'visible';
  }
  document.fonts.load('100px Monoton').then(fit);
  document.fonts.ready.then(fit);
</script></body></html>`;
}

function pngDimensions(file) {
  const b = readFileSync(file);
  const sigOk = b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a';
  const w = sigOk ? b.readUInt32BE(16) : 0;
  const h = sigOk ? b.readUInt32BE(20) : 0;
  return { sigOk, w, h };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(cond, ms, label) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (await cond()) return;
    await sleep(300);
  }
  throw new Error(`generate-icons: timed out waiting for ${label}`);
}

/** Launch chrome-for-testing headless with a private CDP port; return the port. */
async function launchChrome(cdpDir) {
  const chrome = spawn(
    CHROME_BIN,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${cdpDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  const portFile = path.join(cdpDir, 'DevToolsActivePort');
  await waitFor(
    () => existsSync(portFile) && readFileSync(portFile, 'utf8').trim().length > 0,
    30_000,
    'chrome-for-testing CDP port file',
  );
  const cdpPort = Number(readFileSync(portFile, 'utf8').split('\n')[0]);
  await waitFor(
    async () => {
      try {
        const r = await fetch(`http://127.0.0.1:${cdpPort}/json/version`);
        return r.ok;
      } catch {
        return false;
      }
    },
    30_000,
    'chrome CDP endpoint',
  );
  return { chrome, cdpPort };
}

async function main() {
  const tmp = mkdtempSync(path.join(tmpdir(), 'harlequin-icons-'));
  const cdpDir = path.join(tmp, 'cdp');
  let chrome = null;
  try {
    const fontFile = await downloadMonoton(tmp);
    // Base64 data URI: the font face is fully embedded in the page.
    const fontDataUri = `data:font/ttf;base64,${readFileSync(fontFile).toString('base64')}`;
    const html = path.join(tmp, 'icon.html');
    writeFileSync(html, iconHtml(fontDataUri));
    console.log(`generate-icons: Monoton TTF (${readFileSync(fontFile).length}B) embedded in icon page`);

    const { chrome: proc, cdpPort } = await launchChrome(cdpDir);
    chrome = proc;
    console.log(`generate-icons: chrome-for-testing on CDP port ${cdpPort}`);

    const { chromium } = require('playwright-core');
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${cdpPort}`);
    const page = await browser.contexts()[0].newPage();

    for (const v of VARIANTS) {
      const out = path.join('public', v.file);
      await page.setViewportSize({ width: v.size, height: v.size });
      await page.goto(`file://${html}?size=${v.size}&target=${v.target}`);
      // Gate: real Monoton loaded AND the auto-fit has made the glyph visible.
      const fontState = await page.evaluate(
        () =>
          new Promise((resolve) => {
            const done = () =>
              resolve(document.documentElement.dataset.font === 'ok'
                ? 'ok'
                : document.documentElement.dataset.font === 'missing'
                  ? 'missing'
                  : 'pending');
            document.fonts.ready.then(() => setTimeout(done, 50));
            setTimeout(() => resolve('timeout'), 15_000);
          }),
      );
      if (fontState !== 'ok') {
        throw new Error(`Monoton did not load in headless chrome for ${v.file} (state: ${fontState})`);
      }
      await page.screenshot({ path: path.resolve(out), clip: { x: 0, y: 0, width: v.size, height: v.size } });
      const { sigOk, w, h } = pngDimensions(out);
      if (!sigOk || w !== v.size || h !== v.size) {
        throw new Error(`${v.file}: not a valid ${v.size}x${v.size} PNG (got ${w}x${h}, sig ${sigOk})`);
      }
      console.log(`generate-icons: wrote ${out} (${v.size}x${v.size} PNG verified)`);
    }
    await browser.close();
  } finally {
    chrome?.kill('SIGTERM');
    await sleep(500);
    try {
      rmSync(tmp, { recursive: true, force: true });
    } catch {
      /* best effort */
    }
  }
}

main().catch((err) => {
  console.error(`generate-icons FAILED: ${err.message}`);
  process.exitCode = 1;
});
