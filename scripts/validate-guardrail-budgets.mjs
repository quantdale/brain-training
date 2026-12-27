#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TIMER_BUDGET_PATH = path.join(REPO_ROOT, '.agent', 'timer-budget.json');
const EFFECT_BUDGET_PATH = path.join(REPO_ROOT, '.agent', 'effect-budget.json');

const RAW_TIMER_RE =
  /(?:^|[^\w$.])(?:(?:globalThis|global|window)\.)?(?:setTimeout|setInterval|requestAnimationFrame|requestIdleCallback)\s*\(/g;
const RAW_USE_EFFECT_RE =
  /(?:^|[^\w$.])(?:React\.)?useEffect\s*\(/g;

function printUsage(isError = false) {
  if (isError) {
    console.error(`Usage:
  node scripts/validate-guardrail-budgets.mjs [--check]
  node scripts/validate-guardrail-budgets.mjs --ratchet
  node scripts/validate-guardrail-budgets.mjs --self-test
  node scripts/validate-guardrail-budgets.mjs --help

Options:
  --check      Verify raw-timer and useEffect counts stay within monotonic budgets (default)
  --ratchet    Lower .agent/timer-budget.json and .agent/effect-budget.json to current counts
  --self-test  Run offline unit self-test for pattern detection and monotonic comparison
  --help       Show this help and exit 0`);
  } else {
    console.log(`Usage:
  node scripts/validate-guardrail-budgets.mjs [--check]
  node scripts/validate-guardrail-budgets.mjs --ratchet
  node scripts/validate-guardrail-budgets.mjs --self-test
  node scripts/validate-guardrail-budgets.mjs --help

Options:
  --check      Verify raw-timer and useEffect counts stay within monotonic budgets (default)
  --ratchet    Lower .agent/timer-budget.json and .agent/effect-budget.json to current counts
  --self-test  Run offline unit self-test for pattern detection and monotonic comparison
  --help       Show this help and exit 0`);
  }
}

function parseArgs(argv) {
  const opts = { help: false, selfTest: false, check: false, ratchet: false };
  for (const arg of argv) {
    if (arg === '--help') opts.help = true;
    else if (arg === '--self-test') opts.selfTest = true;
    else if (arg === '--check') opts.check = true;
    else if (arg === '--ratchet') opts.ratchet = true;
    else {
      console.error(`${arg.startsWith('-') ? 'Unknown option' : 'Unexpected argument'}: ${arg}\n`);
      printUsage(true);
      process.exit(2);
    }
  }
  return opts;
}

function walkTsFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__') continue;
      walkTsFiles(full, out);
    } else if (entry.isFile() && /\.(?:ts|tsx)$/.test(entry.name) && !/\.generated\./.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

export function countMatches(source, regex) {
  regex.lastIndex = 0;
  let count = 0;
  while (regex.exec(source) !== null) {
    count += 1;
  }
  return count;
}

function scanScope(relDirs, regex) {
  const counts = {};
  for (const relDir of relDirs) {
    const absDir = path.join(REPO_ROOT, relDir);
    for (const full of walkTsFiles(absDir)) {
      const relPosix = path.relative(REPO_ROOT, full).replaceAll('\\', '/');
      const count = countMatches(fs.readFileSync(full, 'utf8'), regex);
      if (count > 0) {
        counts[relPosix] = count;
      }
    }
  }
  const sorted = {};
  for (const key of Object.keys(counts).sort()) {
    sorted[key] = counts[key];
  }
  return sorted;
}

function readJson(filePath) {
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function readGitJson(baseRef, relPosix) {
  try {
    const out = execFileSync('git', ['show', `${baseRef}:${relPosix}`], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return JSON.parse(out);
  } catch {
    return null;
  }
}

export function compareMonotonicBudgets(baseFiles, currentFiles, label) {
  const errors = [];
  for (const [file, count] of Object.entries(currentFiles)) {
    const prev = Object.prototype.hasOwnProperty.call(baseFiles, file) ? baseFiles[file] : 0;
    if (count > prev) {
      errors.push(`${label}: budget increased for '${file}' (${prev} -> ${count}); monotonic ratchets may only decrease.`);
    }
  }
  return errors;
}

function validateBucket(name, budgetPath, relBudgetPath, actualCounts, baseRef) {
  const errors = [];
  const budgetDoc = readJson(budgetPath);
  if (!budgetDoc || typeof budgetDoc.files !== 'object') {
    return [`${name}: missing or invalid ${relBudgetPath}`];
  }
  const budgetFiles = budgetDoc.files;

  for (const [file, count] of Object.entries(actualCounts)) {
    const allowed = Object.prototype.hasOwnProperty.call(budgetFiles, file) ? budgetFiles[file] : 0;
    if (count > allowed) {
      errors.push(`${name}: '${file}' has ${count} occurrences (budget: ${allowed}). Refactor to game-host primitives instead of adding new occurrences.`);
    }
  }

  for (const [file, allowed] of Object.entries(budgetFiles)) {
    if (allowed <= 0 || !Number.isInteger(allowed)) {
      errors.push(`${name}: '${file}' has non-positive/invalid budget ${allowed} in ${relBudgetPath}; run --ratchet.`);
    }
    if (!fs.existsSync(path.join(REPO_ROOT, file))) {
      errors.push(`${name}: '${file}' in ${relBudgetPath} no longer exists; run --ratchet.`);
    }
  }

  if (baseRef) {
    const baseDoc = readGitJson(baseRef, relBudgetPath);
    if (baseDoc && typeof baseDoc.files === 'object') {
      errors.push(...compareMonotonicBudgets(baseDoc.files, budgetFiles, name));
    }
  }

  return errors;
}

function writeRatchet(budgetPath, note, counts) {
  const doc = {
    schemaVersion: 1,
    note,
    files: counts,
  };
  fs.writeFileSync(budgetPath, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
}

function runRatchet() {
  const timerCounts = scanScope(['apps/mobile/src/games', 'apps/mobile/src/brio'], RAW_TIMER_RE);
  const effectCounts = scanScope(['apps/mobile/src/games', 'apps/mobile/src/brio/screens'], RAW_USE_EFFECT_RE);

  writeRatchet(
    TIMER_BUDGET_PATH,
    'Monotonic raw-timer ratchet for src/games/** and src/brio/**. Every unlisted file has hard budget 0; use useGameTimeout/useGameInterval/useGameDeadlineTimeout.',
    timerCounts,
  );
  writeRatchet(
    EFFECT_BUDGET_PATH,
    'Monotonic useEffect ratchet for src/games/** and src/brio/screens/**. Every unlisted file has hard budget 0; use useStudioReducer/useStudioSessionFinalize/useStudioFeedbackMotion/useStudioTutorialAutoOpen/useWebKeydown.',
    effectCounts,
  );

  const timerTotal = Object.values(timerCounts).reduce((a, b) => a + b, 0);
  const effectTotal = Object.values(effectCounts).reduce((a, b) => a + b, 0);
  console.log(
    `Guardrail budgets ratcheted: timers=${timerTotal} (${Object.keys(timerCounts).length} files), effects=${effectTotal} (${Object.keys(effectCounts).length} files)`,
  );
}

function runCheck() {
  const baseRef = process.env.GUARDRAIL_BUDGET_BASE_REF || '';
  const timerCounts = scanScope(['apps/mobile/src/games', 'apps/mobile/src/brio'], RAW_TIMER_RE);
  const effectCounts = scanScope(['apps/mobile/src/games', 'apps/mobile/src/brio/screens'], RAW_USE_EFFECT_RE);

  const errors = [
    ...validateBucket('timer-budget', TIMER_BUDGET_PATH, '.agent/timer-budget.json', timerCounts, baseRef),
    ...validateBucket('effect-budget', EFFECT_BUDGET_PATH, '.agent/effect-budget.json', effectCounts, baseRef),
  ];

  if (errors.length > 0) {
    console.error('Guardrail budgets check: FAIL');
    for (const e of errors) console.error(`- ${e}`);
    process.exit(1);
  }

  const timerTotal = Object.values(timerCounts).reduce((a, b) => a + b, 0);
  const effectTotal = Object.values(effectCounts).reduce((a, b) => a + b, 0);
  console.log(
    `Guardrail budgets check: PASS (timers=${timerTotal}, effects=${effectTotal})`,
  );
}

function runSelfTest() {
  const t1 = countMatches('setTimeout(() => {}, 10); window.setInterval(fn, 5);', RAW_TIMER_RE);
  const t2 = countMatches('useGameTimeout(true, fn, 10);', RAW_TIMER_RE);
  const e1 = countMatches('useEffect(() => {}, []); React.useEffect(() => {});', RAW_USE_EFFECT_RE);
  const e2 = countMatches('useStudioReducer(r, init);', RAW_USE_EFFECT_RE);
  const monoOk = compareMonotonicBudgets({ a: 5 }, { a: 3 }, 'test').length === 0;
  const monoBad = compareMonotonicBudgets({ a: 5 }, { a: 6 }, 'test').length === 1;
  const monoNew = compareMonotonicBudgets({}, { b: 1 }, 'test').length === 1;
  if (t1 !== 2 || t2 !== 0 || e1 !== 2 || e2 !== 0 || !monoOk || !monoBad || !monoNew) {
    console.error('Guardrail budgets self-test: FAIL');
    process.exit(1);
  }
  console.log('Guardrail budgets self-test: PASS (7 cases)');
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
  if (opts.ratchet) {
    runRatchet();
    process.exit(0);
  }
  runCheck();
}

const isDirectRun =
  Boolean(process.argv[1]) &&
  (process.platform === 'win32'
    ? path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()
    : path.resolve(process.argv[1]) === fileURLToPath(import.meta.url));

if (isDirectRun) {
  main();
}
