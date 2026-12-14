// Slice S02 verification: minimal service worker + production-gated registration.
// 1. public/sw.js exists with an empty fetch listener (installability only).
// 2. src/main.tsx registers it guarded by 'serviceWorker' in navigator && import.meta.env.PROD.
// 3. A production build emits sw.js at the dist root.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtempSync } from 'node:fs';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures++;
}

const root = resolve(import.meta.dirname, '..');

// 1. sw.js content: empty fetch listener, no respondWith, no cache usage.
const sw = readFileSync(join(root, 'public/sw.js'), 'utf8');
check("public/sw.js has install listener", sw.includes("addEventListener('install'"));
check("public/sw.js has activate listener", sw.includes("addEventListener('activate'"));
check("public/sw.js has fetch listener", /addEventListener\(['"]fetch['"]\s*,\s*\(\s*\)\s*=>\s*\{\s*\}\s*\)/.test(sw));
check("public/sw.js has no respondWith", !sw.includes('respondWith'));
check("public/sw.js has no caching", !/caches|Cache/.test(sw));

// 2. main.tsx guard.
const main = readFileSync(join(root, 'src/main.tsx'), 'utf8');
check("main.tsx guards with 'serviceWorker' in navigator", main.includes("'serviceWorker' in navigator"));
check("main.tsx guards with import.meta.env.PROD", main.includes('import.meta.env.PROD'));
check("main.tsx registers /sw.js", main.includes("register('/sw.js')"));
check("main.tsx catches registration errors (.catch)", main.includes('.catch('));
// Guard must be a single if so dev never registers.
const guardCount = (main.match(/serviceWorker' in navigator/g) || []).length;
check("main.tsx has exactly one guarded registration", guardCount === 1);

// 3. Production build emits sw.js at dist root (to a throwaway outDir, so we don't touch dist/).
const outDir = mkdtempSync(join(tmpdir(), 'verify-s02-'));
try {
  execFileSync('npx', ['vite', 'build', '--outDir', outDir, '--emptyOutDir'], {
    cwd: root,
    stdio: 'pipe',
  });
  check('production build emits sw.js at root', existsSync(join(outDir, 'sw.js')));
  check('production build emits manifest at root', existsSync(join(outDir, 'manifest.webmanifest')));
} finally {
  rmSync(outDir, { recursive: true, force: true });
}

console.log(failures === 0 ? 'verify-s02: ALL PASS' : `verify-s02: ${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);