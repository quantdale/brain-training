#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BUDGETS_PATH = path.join(REPO_ROOT, '.agent', 'resource-budgets.json');

function printUsage(isError = false) {
  if (isError) {
    console.error(`Usage:
  node scripts/validate-budgets.mjs [--check] [--check-dist] [--report]
  node scripts/validate-budgets.mjs --self-test
  node scripts/validate-budgets.mjs --help

Options:
  --check       Validate static asset budgets from .agent/resource-budgets.json (default)
  --check-dist  Also validate exported web JS/CSS bundle budgets in apps/mobile/dist
  --report      Print measured bytes vs. ceilings as JSON
  --self-test   Run offline unit self-test for budget evaluation
  --help        Show this help and exit 0`);
  } else {
    console.log(`Usage:
  node scripts/validate-budgets.mjs [--check] [--check-dist] [--report]
  node scripts/validate-budgets.mjs --self-test
  node scripts/validate-budgets.mjs --help

Options:
  --check       Validate static asset budgets from .agent/resource-budgets.json (default)
  --check-dist  Also validate exported web JS/CSS bundle budgets in apps/mobile/dist
  --report      Print measured bytes vs. ceilings as JSON
  --self-test   Run offline unit self-test for budget evaluation
  --help        Show this help and exit 0`);
  }
}

function parseArgs(argv) {
  const opts = { help: false, selfTest: false, check: false, checkDist: false, report: false };
  for (const arg of argv) {
    if (arg === '--help') opts.help = true;
    else if (arg === '--self-test') opts.selfTest = true;
    else if (arg === '--check') opts.check = true;
    else if (arg === '--check-dist') opts.checkDist = true;
    else if (arg === '--report') opts.report = true;
    else {
      console.error(`${arg.startsWith('-') ? 'Unknown option' : 'Unexpected argument'}: ${arg}\n`);
      printUsage(true);
      process.exit(2);
    }
  }
  return opts;
}

function walkFiles(dir, extFilter, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, extFilter, out);
    } else if (entry.isFile()) {
      if (extFilter === '*' || entry.name.toLowerCase().endsWith(extFilter)) {
        out.push({ path: full, name: entry.name, bytes: fs.statSync(full).size });
      }
    }
  }
  return out;
}

export function evaluateAssetBudget(name, files, budget) {
  let totalBytes = 0;
  let maxBytes = 0;
  let maxFile = '';
  for (const file of files) {
    totalBytes += file.bytes;
    if (file.bytes > maxBytes) {
      maxBytes = file.bytes;
      maxFile = file.name;
    }
  }
  const failures = [];
  if (totalBytes > budget.maxTotalBytes) {
    failures.push(
      `${name}: total ${totalBytes} B exceeds ceiling ${budget.maxTotalBytes} B`,
    );
  }
  if (maxBytes > budget.maxFileBytes) {
    failures.push(
      `${name}: largest file '${maxFile}' (${maxBytes} B) exceeds ceiling ${budget.maxFileBytes} B`,
    );
  }
  return {
    name,
    count: files.length,
    totalBytes,
    maxTotalBytes: budget.maxTotalBytes,
    maxBytes,
    maxFileBytes: budget.maxFileBytes,
    maxFile,
    ok: failures.length === 0,
    failures,
  };
}

function runCheck(opts) {
  if (!fs.existsSync(BUDGETS_PATH)) {
    console.error(`Resource budgets check: FAIL (missing ${BUDGETS_PATH})`);
    process.exit(1);
  }
  const config = JSON.parse(fs.readFileSync(BUDGETS_PATH, 'utf8'));
  const results = [];
  const failures = [];

  for (const [name, budget] of Object.entries(config.assets ?? {})) {
    const absDir = path.join(REPO_ROOT, budget.dir);
    const files = walkFiles(absDir, budget.ext ?? '*');
    const res = evaluateAssetBudget(name, files, budget);
    results.push(res);
    failures.push(...res.failures);
  }

  let distResult = null;
  if (opts.checkDist && config.webDist) {
    const distDir = path.join(REPO_ROOT, config.webDist.dir);
    if (!fs.existsSync(distDir)) {
      failures.push(`webDist: missing build directory '${config.webDist.dir}' (run npm --prefix apps/mobile run build:web)`);
    } else {
      const jsBytes = walkFiles(distDir, '.js').reduce((sum, f) => sum + f.bytes, 0);
      const cssBytes = walkFiles(distDir, '.css').reduce((sum, f) => sum + f.bytes, 0);
      distResult = {
        jsBytes,
        maxJsBytes: config.webDist.maxJsBytes,
        cssBytes,
        maxCssBytes: config.webDist.maxCssBytes,
      };
      if (jsBytes > config.webDist.maxJsBytes) {
        failures.push(`webDist: JS bundle ${jsBytes} B exceeds ceiling ${config.webDist.maxJsBytes} B`);
      }
      if (cssBytes > config.webDist.maxCssBytes) {
        failures.push(`webDist: CSS bundle ${cssBytes} B exceeds ceiling ${config.webDist.maxCssBytes} B`);
      }
    }
  }

  if (opts.report) {
    console.log(JSON.stringify({ ok: failures.length === 0, assets: results, webDist: distResult }, null, 2));
  }

  if (failures.length > 0) {
    console.error('Resource budgets check: FAIL');
    for (const f of failures) console.error(`- ${f}`);
    process.exit(1);
  }

  if (!opts.report) {
    const totalKb = (results.reduce((s, r) => s + r.totalBytes, 0) / 1024).toFixed(1);
    console.log(`Resource budgets check: PASS (${results.length} asset buckets, ${totalKb} KB total)`);
  }
}

function runSelfTest() {
  const passRes = evaluateAssetBudget(
    'covers',
    [{ name: 'a.png', bytes: 1000 }, { name: 'b.png', bytes: 2000 }],
    { maxTotalBytes: 4000, maxFileBytes: 2500 },
  );
  const totalFail = evaluateAssetBudget(
    'covers',
    [{ name: 'a.png', bytes: 3000 }, { name: 'b.png', bytes: 2000 }],
    { maxTotalBytes: 4000, maxFileBytes: 4000 },
  );
  const fileFail = evaluateAssetBudget(
    'covers',
    [{ name: 'big.png', bytes: 3500 }],
    { maxTotalBytes: 4000, maxFileBytes: 2500 },
  );
  if (!passRes.ok || totalFail.ok || fileFail.ok) {
    console.error('Resource budgets self-test: FAIL');
    process.exit(1);
  }
  console.log('Resource budgets self-test: PASS (3 cases)');
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printUsage(false);
    process.exit(0);
  }
  if (opts.selfTest) {
    runSelfTest();
    process.exit(0);
  }
  runCheck(opts);
}

const isDirectRun =
  Boolean(process.argv[1]) &&
  (process.platform === 'win32'
    ? path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()
    : path.resolve(process.argv[1]) === fileURLToPath(import.meta.url));

if (isDirectRun) {
  main();
}
