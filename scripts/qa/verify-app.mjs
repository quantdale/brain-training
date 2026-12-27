#!/usr/bin/env node
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FEATURE_MAP_PATH = path.join(REPO_ROOT, 'scripts', 'qa', 'feature-map.json');
const DIST_DIR = path.join(REPO_ROOT, 'apps', 'mobile', 'dist');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.wasm': 'application/wasm',
  '.wav': 'audio/wav',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.ico': 'image/x-icon',
};

function printUsage(isError = false) {
  if (isError) {
    console.error(`Usage:
  node scripts/qa/verify-app.mjs --list
  node scripts/qa/verify-app.mjs --check-map
  node scripts/qa/verify-app.mjs --journey <id|all> [--url <http://...>] [--serve-dist] [--screenshot <dir>]
  node scripts/qa/verify-app.mjs --self-test
  node scripts/qa/verify-app.mjs --help

Options:
  --list              Print all features from scripts/qa/feature-map.json
  --check-map         Validate scripts/qa/feature-map.json schema and targets offline
  --journey <id|all>  Run headless Web Playwright verification for one feature or all features
  --url <url>         Target running Expo Web URL (default: auto-serve apps/mobile/dist with --serve-dist)
  --serve-dist        Start a temporary local static HTTP server over apps/mobile/dist
  --screenshot <dir>  Save proof screenshots per feature/viewport into <dir>
  --self-test         Run offline unit self-test for Feature Map validation
  --help              Show this help and exit 0`);
  } else {
    console.log(`Usage:
  node scripts/qa/verify-app.mjs --list
  node scripts/qa/verify-app.mjs --check-map
  node scripts/qa/verify-app.mjs --journey <id|all> [--url <http://...>] [--serve-dist] [--screenshot <dir>]
  node scripts/qa/verify-app.mjs --self-test
  node scripts/qa/verify-app.mjs --help

Options:
  --list              Print all features from scripts/qa/feature-map.json
  --check-map         Validate scripts/qa/feature-map.json schema and targets offline
  --journey <id|all>  Run headless Web Playwright verification for one feature or all features
  --url <url>         Target running Expo Web URL (default: auto-serve apps/mobile/dist with --serve-dist)
  --serve-dist        Start a temporary local static HTTP server over apps/mobile/dist
  --screenshot <dir>  Save proof screenshots per feature/viewport into <dir>
  --self-test         Run offline unit self-test for Feature Map validation
  --help              Show this help and exit 0`);
  }
}

function parseArgs(argv) {
  const opts = {
    help: false,
    list: false,
    checkMap: false,
    selfTest: false,
    serveDist: false,
    journey: null,
    url: null,
    screenshotDir: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help') opts.help = true;
    else if (arg === '--list') opts.list = true;
    else if (arg === '--check-map') opts.checkMap = true;
    else if (arg === '--self-test') opts.selfTest = true;
    else if (arg === '--serve-dist') opts.serveDist = true;
    else if (arg === '--journey') {
      const next = argv[i + 1];
      if (!next || next.startsWith('-')) {
        console.error('Missing feature id after --journey\n');
        printUsage(true);
        process.exit(2);
      }
      opts.journey = next;
      i += 1;
    } else if (arg === '--url') {
      const next = argv[i + 1];
      if (!next || next.startsWith('-')) {
        console.error('Missing URL after --url\n');
        printUsage(true);
        process.exit(2);
      }
      opts.url = next;
      i += 1;
    } else if (arg === '--screenshot') {
      const next = argv[i + 1];
      if (!next || next.startsWith('-')) {
        console.error('Missing directory after --screenshot\n');
        printUsage(true);
        process.exit(2);
      }
      opts.screenshotDir = next;
      i += 1;
    } else {
      console.error(`${arg.startsWith('-') ? 'Unknown option' : 'Unexpected argument'}: ${arg}\n`);
      printUsage(true);
      process.exit(2);
    }
  }
  return opts;
}

export function validateFeatureMapObject(doc) {
  const errors = [];
  if (!doc || typeof doc !== 'object' || !Array.isArray(doc.features) || doc.features.length === 0) {
    return ['feature-map must define a non-empty features array'];
  }
  const ids = new Set();
  for (const f of doc.features) {
    if (!f.id || typeof f.id !== 'string') errors.push('feature missing string id');
    else if (ids.has(f.id)) errors.push(`duplicate feature id '${f.id}'`);
    else ids.add(f.id);
    if (!f.route || typeof f.route !== 'string') errors.push(`feature '${f.id}' missing route`);
    if (!f.webPath || !String(f.webPath).startsWith('/')) errors.push(`feature '${f.id}' missing leading-slash webPath`);
    if (!Array.isArray(f.proofs) || f.proofs.length === 0) errors.push(`feature '${f.id}' must declare at least one proof`);
  }
  return errors;
}

function loadFeatureMap() {
  return JSON.parse(fs.readFileSync(FEATURE_MAP_PATH, 'utf8'));
}

function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const rawUrl = (req.url || '/').split('?')[0];
      const safeRel = path.posix.normalize(rawUrl).replace(/^(\.\.(\/|\\|$))+/, '');
      let target = path.join(rootDir, safeRel === '/' ? 'index.html' : safeRel);
      if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
        target = path.join(target, 'index.html');
      }
      if (!fs.existsSync(target)) {
        target = path.join(rootDir, 'index.html');
      }
      if (!fs.existsSync(target)) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(target).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream' });
      fs.createReadStream(target).pipe(res);
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        server,
        url: `http://127.0.0.1:${addr.port}`,
      });
    });
  });
}

async function runJourney(opts) {
  const map = loadFeatureMap();
  const mapErrors = validateFeatureMapObject(map);
  if (mapErrors.length > 0) {
    console.error('Feature map invalid:', mapErrors.join('; '));
    process.exit(1);
  }

  const targets =
    opts.journey === 'all'
      ? map.features
      : map.features.filter((f) => f.id === opts.journey);
  if (targets.length === 0) {
    console.error(`Unknown journey id '${opts.journey}'. Use --list to inspect available features.`);
    process.exit(2);
  }

  let playwright;
  try {
    playwright = await import('playwright');
  } catch {
    console.error('Playwright is not installed in this environment (install playwright to run live --journey checks).');
    process.exit(1);
  }

  let serverHandle = null;
  let baseUrl = opts.url;
  if (!baseUrl) {
    if (!fs.existsSync(DIST_DIR)) {
      console.error('Missing ' + DIST_DIR + '. Build web export first (cd apps/mobile && npm run build:web) or pass --url.');
      process.exit(1);
    }
    serverHandle = await startStaticServer(DIST_DIR);
    baseUrl = serverHandle.url;
  }

  if (opts.screenshotDir) {
    fs.mkdirSync(opts.screenshotDir, { recursive: true });
  }

  const browser = await playwright.chromium.launch({ headless: true });
  const failures = [];
  try {
    const viewports = map.viewports ?? [{ name: 'phone-standard', width: 390, height: 844 }];
    for (const vp of viewports) {
      const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await context.newPage();
      const consoleErrors = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (err) => consoleErrors.push(String(err)));

      for (const feature of targets) {
        consoleErrors.length = 0;
        const url = `${baseUrl.replace(/\/$/, '')}${feature.webPath}`;
        await page.goto(url, { waitUntil: 'networkidle', timeout: 30_000 });
        await page.waitForTimeout(300);

        const metrics = await page.evaluate(() => {
          const imgs = Array.from(document.querySelectorAll('img'));
          const brokenImages = imgs.filter((img) => !img.complete || img.naturalWidth === 0).length;
          return {
            scrollWidth: document.documentElement.scrollWidth,
            clientWidth: document.documentElement.clientWidth,
            brokenImages,
            bodyTextLength: (document.body.innerText || '').trim().length,
          };
        });

        if (consoleErrors.length > 0) {
          failures.push(`${feature.id}@${vp.name}: console/page errors: ${consoleErrors.join(' | ')}`);
        }
        if (metrics.scrollWidth > metrics.clientWidth) {
          failures.push(`${feature.id}@${vp.name}: horizontal overflow (${metrics.scrollWidth} > ${metrics.clientWidth})`);
        }
        if (metrics.brokenImages > 0) {
          failures.push(`${feature.id}@${vp.name}: ${metrics.brokenImages} broken images`);
        }
        if (metrics.bodyTextLength === 0) {
          failures.push(`${feature.id}@${vp.name}: empty rendered body`);
        }
        if (opts.screenshotDir) {
          await page.screenshot({
            path: path.join(opts.screenshotDir, `${feature.id}-${vp.name}.png`),
          });
        }
      }
      await context.close();
    }
  } finally {
    await browser.close();
    if (serverHandle) {
      serverHandle.server.close();
    }
  }

  if (failures.length > 0) {
    console.error('verify-app: FAIL');
    for (const f of failures) console.error(`- ${f}`);
    process.exit(1);
  }
  console.log(`verify-app: PASS (${targets.length} features verified across ${(map.viewports ?? []).length || 1} viewports)`);
}

function runSelfTest() {
  const okErrors = validateFeatureMapObject({
    features: [{ id: 'a', route: 'index', webPath: '/', proofs: ['zero-console-errors'] }],
  });
  const badErrors = validateFeatureMapObject({
    features: [{ id: 'a', route: '', webPath: 'no-slash', proofs: [] }],
  });
  if (okErrors.length !== 0 || badErrors.length < 3) {
    console.error('verify-app self-test: FAIL');
    process.exit(1);
  }
  console.log('verify-app self-test: PASS (2 cases)');
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printUsage(false);
    process.exit(0);
  }
  if (opts.selfTest) {
    runSelfTest();
    process.exit(0);
  }
  if (opts.list) {
    const map = loadFeatureMap();
    for (const f of map.features) {
      console.log(`${f.id}\t${f.webPath}\t${f.name}\t[${f.proofs.join(', ')}]`);
    }
    process.exit(0);
  }
  if (opts.checkMap) {
    const map = loadFeatureMap();
    const errs = validateFeatureMapObject(map);
    if (errs.length > 0) {
      console.error('Feature map check: FAIL');
      for (const e of errs) console.error(`- ${e}`);
      process.exit(1);
    }
    console.log(`Feature map check: PASS (${map.features.length} features)`);
    process.exit(0);
  }
  if (opts.journey) {
    await runJourney(opts);
    process.exit(0);
  }
  printUsage(true);
  process.exit(2);
}

const isDirectRun =
  Boolean(process.argv[1]) &&
  (process.platform === 'win32'
    ? path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()
    : path.resolve(process.argv[1]) === fileURLToPath(import.meta.url));

if (isDirectRun) {
  void main();
}
