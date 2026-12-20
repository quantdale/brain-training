#!/usr/bin/env node
/**
 * check-fast.mjs — fast, zero-dependency, CWD-independent local pre-flight and
 * focused inner-loop runner (Windows + POSIX).
 *
 * Usage:
 *   node scripts/check-fast.mjs [--all] [--json]
 *   node scripts/check-fast.mjs --file <path> [--file <path>...] [--test] [--json]
 *   node scripts/check-fast.mjs [--test] [--json] -- <path...>
 *   node scripts/check-fast.mjs --scripts-tests [--json]
 *   node scripts/check-fast.mjs --help
 *
 * Exit codes: 0 = pass, 1 = check failed, 2 = usage error.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MOBILE_DIR = path.join(REPO_ROOT, 'apps', 'mobile');
const SELF_TEST_REL = 'scripts/check-fast.test.mjs';
const DEFAULT_CONCURRENCY = 4;

const MOBILE_LINT_EXT_RE = /\.(?:ts|tsx|js|mjs|cjs)$/;
const MOBILE_TEST_FILE_RE = /(?:^|\/)(?:__tests__\/.+\.(?:test|spec)\.(?:ts|tsx|js|jsx)|[^/]+\.(?:test|spec)\.(?:ts|tsx|js|jsx))$/;

/**
 * Fast hermetic validator checks ordered slowest-first so bounded concurrency
 * minimizes wall-clock time while reporting deterministic check metadata.
 */
const DEFAULT_CHECKS = [
  { name: 'validate-provenance', args: ['scripts/validate-provenance.mjs', '--check'] },
  { name: 'validate-offline', args: ['scripts/validate-offline.mjs', '--check'] },
  { name: 'generate-spec-store', args: ['scripts/generate-spec-store.mjs', '--check'] },
  { name: 'generate-emblems', args: ['scripts/artwork/generate-emblems.mjs', '--check'] },
  { name: 'validate-repo-state', args: ['scripts/validate-repo-state.mjs'] },
  { name: 'generate-sfx', args: ['scripts/audio/generate-sfx.mjs', '--check'] },
  { name: 'generate-game-registry', args: ['scripts/generate-game-registry.mjs', '--check'] },
  { name: 'validate-runtime-qa-contract', args: ['scripts/qa/validate-runtime-qa-contract.mjs'] },
  { name: 'validate-workflows', args: ['scripts/validate-workflows.mjs'] },
  { name: 'validate-task-ownership', args: ['scripts/validate-task-ownership.cjs'] },
  { name: 'validate-affected', args: ['scripts/validate-affected.mjs', '--check-sync'] },
  { name: 'validate-expo-alignment', args: ['scripts/validate-expo-alignment.mjs'] },
];

const EXTRA_ALL_CHECKS = [
  { name: 'validate-secrets', args: ['scripts/validate-secrets.mjs', '--check'] },
  { name: 'validate-cli-contracts', args: ['scripts/certification/validate-cli-contracts.mjs'] },
];

function usageText() {
  return [
    'Usage:',
    '  node scripts/check-fast.mjs [--all] [--json]',
    '  node scripts/check-fast.mjs --file <path> [--file <path>...] [--test] [--json]',
    '  node scripts/check-fast.mjs [--test] [--json] -- <path...>',
    '  node scripts/check-fast.mjs --scripts-tests [--json]',
    '  node scripts/check-fast.mjs --help',
    '',
    'Options:',
    '  --all            Also run secret scan and CLI contract checks',
    '  --file <path>    Focused check for one path (repeatable; or pass paths after --)',
    '  --test           Run targeted Jest for passed or colocated mobile tests (with --file)',
    '  --scripts-tests  Run all scripts/**/*.test.mjs via node test runner',
    '  --json           Emit machine-readable JSON summary',
    '  --help           Show this help and exit 0',
  ].join('\n');
}

function usageError(message) {
  console.error(`${message}\n`);
  console.error(usageText());
  process.exit(2);
}

function parseArgs(argv) {
  const opts = {
    help: false,
    json: false,
    all: false,
    test: false,
    scriptsTests: false,
    files: [],
  };

  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--') {
      const rest = argv.slice(i + 1);
      if (rest.length === 0) {
        usageError('Expected at least one file path after --');
      }
      opts.files.push(...rest);
      break;
    }
    if (a === '--help') {
      opts.help = true;
    } else if (a === '--json') {
      opts.json = true;
    } else if (a === '--all') {
      opts.all = true;
    } else if (a === '--test') {
      opts.test = true;
    } else if (a === '--scripts-tests') {
      opts.scriptsTests = true;
    } else if (a === '--file') {
      const next = argv[i + 1];
      if (!next || next.startsWith('-')) {
        usageError('Missing path after --file');
      }
      opts.files.push(next);
      i += 1;
    } else if (a.startsWith('--file=')) {
      const val = a.slice('--file='.length);
      if (!val) {
        usageError('Missing path after --file=');
      }
      opts.files.push(val);
    } else if (a.startsWith('-')) {
      usageError(`Unknown option: ${a}`);
    } else {
      usageError(`Unexpected argument: ${a}`);
    }
  }

  if (!opts.help && opts.test && opts.files.length === 0) {
    usageError('Option --test requires at least one file via --file <path> or -- <path...>');
  }

  return opts;
}

/** Run a subprocess asynchronously without a shell (Windows + POSIX safe). */
function runProcess(command, args, { cwd = REPO_ROOT, env = process.env } = {}) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const child = spawn(command, args, {
      cwd,
      env,
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', (err) => {
      resolve({
        exitCode: 1,
        stdout,
        stderr: `${stderr}${err.message}\n`,
        elapsedMs: Math.round(performance.now() - t0),
      });
    });
    child.on('close', (code, signal) => {
      resolve({
        exitCode: code ?? (signal ? 1 : 0),
        stdout,
        stderr,
        elapsedMs: Math.round(performance.now() - t0),
      });
    });
  });
}

/** Bounded-concurrency async map preserving input order. */
async function mapConcurrent(items, limit, worker) {
  const results = new Array(items.length);
  let nextIndex = 0;
  const workerCount = Math.min(limit, items.length);
  const runners = Array.from({ length: workerCount }, async () => {
    while (nextIndex < items.length) {
      const idx = nextIndex;
      nextIndex += 1;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
  return results;
}

function toPosix(p) {
  return p.replaceAll('\\', '/');
}

/**
 * Resolve a user-supplied file path into a normalized repo-root-relative POSIX
 * path regardless of caller CWD (repo root, apps/mobile, or external dir).
 */
function normalizeRepoPath(rawPath) {
  let abs = null;
  if (path.isAbsolute(rawPath)) {
    abs = path.resolve(rawPath);
  } else {
    const fromRepo = path.resolve(REPO_ROOT, rawPath);
    if (fs.existsSync(fromRepo)) {
      abs = fromRepo;
    } else {
      const fromCwd = path.resolve(process.cwd(), rawPath);
      if (fs.existsSync(fromCwd)) {
        abs = fromCwd;
      }
    }
  }
  if (abs) {
    const rel = path.relative(REPO_ROOT, abs);
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
      return toPosix(rel);
    }
  }
  let s = toPosix(rawPath);
  while (s.startsWith('./')) s = s.slice(2);
  while (s.endsWith('/')) s = s.slice(0, -1);
  return s;
}

function isMobileTestPath(repoRel) {
  return repoRel.startsWith('apps/mobile/') && MOBILE_TEST_FILE_RE.test(repoRel.slice('apps/mobile/'.length));
}

function isTestFileName(fileName) {
  return /\.(?:test|spec)\.(?:ts|tsx|js|jsx)$/.test(fileName);
}

function isStrictlyInsideDir(candidateDir, rootDir) {
  const rel = path.relative(rootDir, candidateDir);
  return Boolean(rel) && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

function collectTestsInTestsDir(testsDir, base, mobileDir) {
  const stemMatches = [];
  const dirMatches = [];
  if (!fs.existsSync(testsDir) || !fs.statSync(testsDir).isDirectory()) {
    return { exists: false, stemMatches, dirMatches };
  }
  for (const entry of fs.readdirSync(testsDir).sort()) {
    if (!isTestFileName(entry)) continue;
    const full = path.join(testsDir, entry);
    if (!fs.statSync(full).isFile()) continue;
    const mobileRel = toPosix(path.relative(mobileDir, full));
    dirMatches.push(mobileRel);
    if (entry.startsWith(`${base}.`)) {
      stemMatches.push(mobileRel);
    }
  }
  return { exists: true, stemMatches, dirMatches };
}

/**
 * Discover colocated Jest test files for a mobile source file:
 *   1. Exact or prefix stem match inside same dir or sibling `__tests__/`
 *   2. Fallback: all tests inside sibling `__tests__/` (e.g. game engine/screen)
 *   3. Nested feature subfolder fallback: when neither same-dir stem tests nor
 *      `<dir>/__tests__/` exist, check one parent directory up (`<parent>/__tests__/`)
 *      ONLY when `<parent>` is strictly inside `apps/mobile/src/` (never
 *      `apps/mobile/src` itself, avoiding global `apps/mobile/src/__tests__/`).
 */
export function discoverColocatedTests(repoRel, { repoRoot = REPO_ROOT } = {}) {
  const normalizedRel = toPosix(repoRel);
  if (!normalizedRel.startsWith('apps/mobile/')) return [];
  const mobileDir = path.join(repoRoot, 'apps', 'mobile');
  const mobileSrcDir = path.join(mobileDir, 'src');
  const abs = path.join(repoRoot, normalizedRel);
  const dir = path.dirname(abs);
  const base = path.basename(abs, path.extname(abs));
  const stemMatches = [];

  if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
    for (const entry of fs.readdirSync(dir).sort()) {
      if (!isTestFileName(entry)) continue;
      const full = path.join(dir, entry);
      if (!fs.statSync(full).isFile()) continue;
      if (entry.startsWith(`${base}.`)) {
        stemMatches.push(toPosix(path.relative(mobileDir, full)));
      }
    }
  }

  const testsDir = path.join(dir, '__tests__');
  const ownTests = collectTestsInTestsDir(testsDir, base, mobileDir);
  stemMatches.push(...ownTests.stemMatches);

  if (stemMatches.length > 0) return stemMatches;
  if (ownTests.dirMatches.length > 0) return ownTests.dirMatches;

  if (!ownTests.exists) {
    const parentDir = path.dirname(dir);
    if (isStrictlyInsideDir(parentDir, mobileSrcDir)) {
      const parentTests = collectTestsInTestsDir(path.join(parentDir, '__tests__'), base, mobileDir);
      if (parentTests.stemMatches.length > 0) return parentTests.stemMatches;
      if (parentTests.dirMatches.length > 0) return parentTests.dirMatches;
    }
  }

  return [];
}

// Recursively discover scripts/**/*.test.mjs excluding this runner's own test.
function discoverScriptTests(dirAbs = path.join(REPO_ROOT, 'scripts')) {
  const found = [];
  const stack = [dirAbs];
  while (stack.length > 0) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile() && entry.name.endsWith('.test.mjs')) {
        const rel = toPosix(path.relative(REPO_ROOT, full));
        if (rel !== SELF_TEST_REL) {
          found.push(rel);
        }
      }
    }
  }
  return found.sort();
}

function formatSeconds(ms) {
  return `${(ms / 1000).toFixed(2)}s`;
}

function formatReproNode(args) {
  return `node ${args.join(' ')}`;
}

async function runValidatorSuite(includeAll) {
  const checks = includeAll ? [...EXTRA_ALL_CHECKS, ...DEFAULT_CHECKS] : [...DEFAULT_CHECKS];
  const results = await mapConcurrent(checks, DEFAULT_CONCURRENCY, async (check) => {
    const res = await runProcess(process.execPath, check.args, { cwd: REPO_ROOT });
    return {
      name: check.name,
      ok: res.exitCode === 0,
      exitCode: res.exitCode,
      elapsedMs: res.elapsedMs,
      repro: formatReproNode(check.args),
      stdout: res.stdout,
      stderr: res.stderr,
    };
  });
  return results;
}

async function runFileLoop(rawFiles, runTestsFlag) {
  const uniquePaths = [...new Set(rawFiles.map(normalizeRepoPath).filter(Boolean))];
  const steps = [];
  let affected = null;

  // 1. Impact-map affected-area check (strict)
  const affectedArgs = ['scripts/validate-affected.mjs', '--strict', '--json', ...uniquePaths];
  const affectedRes = await runProcess(process.execPath, affectedArgs, { cwd: REPO_ROOT });
  try {
    affected = JSON.parse(affectedRes.stdout);
  } catch {
    affected = null;
  }
  steps.push({
    name: 'validate-affected',
    ok: affectedRes.exitCode === 0,
    exitCode: affectedRes.exitCode,
    elapsedMs: affectedRes.elapsedMs,
    repro: `node scripts/validate-affected.mjs --strict ${uniquePaths.join(' ')}`,
    stdout: affectedRes.stdout,
    stderr: affectedRes.stderr,
  });

  // 2. Targeted ESLint directly on apps/mobile JS/TS files (Windows-safe)
  const mobileLintRel = uniquePaths
    .filter((p) => p.startsWith('apps/mobile/') && MOBILE_LINT_EXT_RE.test(p))
    .map((p) => p.slice('apps/mobile/'.length));

  let lintSummary = { skipped: true, files: [] };
  if (mobileLintRel.length > 0) {
    const eslintBin = path.join(MOBILE_DIR, 'node_modules', 'eslint', 'bin', 'eslint.js');
    if (!fs.existsSync(eslintBin)) {
      const step = {
        name: 'eslint',
        ok: false,
        exitCode: 1,
        elapsedMs: 0,
        repro: `cd apps/mobile && node node_modules/eslint/bin/eslint.js ${mobileLintRel.join(' ')}`,
        stdout: '',
        stderr: 'ESLint binary not found at apps/mobile/node_modules/eslint/bin/eslint.js (run npm ci in apps/mobile).\n',
      };
      steps.push(step);
      lintSummary = { skipped: false, files: mobileLintRel, ok: false, elapsedMs: 0 };
    } else {
      const lintRes = await runProcess(process.execPath, [eslintBin, ...mobileLintRel], { cwd: MOBILE_DIR });
      const step = {
        name: 'eslint',
        ok: lintRes.exitCode === 0,
        exitCode: lintRes.exitCode,
        elapsedMs: lintRes.elapsedMs,
        repro: `cd apps/mobile && node node_modules/eslint/bin/eslint.js ${mobileLintRel.join(' ')}`,
        stdout: lintRes.stdout,
        stderr: lintRes.stderr,
      };
      steps.push(step);
      lintSummary = { skipped: false, files: mobileLintRel, ok: step.ok, elapsedMs: step.elapsedMs };
    }
  }

  // 3. Targeted Jest when --test is set or when explicit test files are passed
  const explicitMobileTests = uniquePaths
    .filter(isMobileTestPath)
    .map((p) => p.slice('apps/mobile/'.length));
  const shouldRunJest = runTestsFlag || explicitMobileTests.length > 0;
  let jestSummary = { skipped: true, files: [] };

  if (shouldRunJest) {
    const resolvedSet = new Set(explicitMobileTests);
    if (runTestsFlag) {
      for (const p of uniquePaths) {
        if (!isMobileTestPath(p)) {
          for (const discovered of discoverColocatedTests(p)) {
            resolvedSet.add(discovered);
          }
        }
      }
    }
    const resolvedTests = [...resolvedSet];
    const missingExplicit = explicitMobileTests.filter((rel) => !fs.existsSync(path.join(MOBILE_DIR, rel)));

    if (missingExplicit.length > 0) {
      const step = {
        name: 'jest',
        ok: false,
        exitCode: 1,
        elapsedMs: 0,
        repro: `npm --prefix apps/mobile run test:ci -- ${resolvedTests.join(' ')} --no-coverage`,
        stdout: '',
        stderr: `Explicit test file(s) not found: ${missingExplicit.join(', ')}\n`,
      };
      steps.push(step);
      jestSummary = { skipped: false, files: resolvedTests, ok: false, elapsedMs: 0 };
    } else if (resolvedTests.length > 0) {
      const jestBin = path.join(MOBILE_DIR, 'node_modules', 'jest', 'bin', 'jest.js');
      const repro = `npm --prefix apps/mobile run test:ci -- ${resolvedTests.join(' ')} --no-coverage`;
      if (!fs.existsSync(jestBin)) {
        const step = {
          name: 'jest',
          ok: false,
          exitCode: 1,
          elapsedMs: 0,
          repro,
          stdout: '',
          stderr: 'Jest binary not found at apps/mobile/node_modules/jest/bin/jest.js (run npm ci in apps/mobile).\n',
        };
        steps.push(step);
        jestSummary = { skipped: false, files: resolvedTests, ok: false, elapsedMs: 0 };
      } else {
        const jestArgs = [jestBin, '--ci', '--maxWorkers=2', ...resolvedTests, '--no-coverage'];
        const jestRes = await runProcess(process.execPath, jestArgs, { cwd: MOBILE_DIR });
        const step = {
          name: 'jest',
          ok: jestRes.exitCode === 0,
          exitCode: jestRes.exitCode,
          elapsedMs: jestRes.elapsedMs,
          repro,
          stdout: jestRes.stdout,
          stderr: jestRes.stderr,
        };
        steps.push(step);
        jestSummary = { skipped: false, files: resolvedTests, ok: step.ok, elapsedMs: step.elapsedMs };
      }
    } else {
      jestSummary = { skipped: true, files: [], reason: 'no colocated mobile tests found' };
    }
  }

  return {
    files: uniquePaths,
    affected,
    lint: lintSummary,
    tests: jestSummary,
    steps,
  };
}

async function runScriptsTests() {
  const testFiles = discoverScriptTests();
  if (testFiles.length === 0) {
    return {
      files: [],
      step: {
        name: 'scripts-tests',
        ok: false,
        exitCode: 1,
        elapsedMs: 0,
        repro: 'node --test --test-concurrency=2 scripts/**/*.test.mjs',
        stdout: '',
        stderr: 'No scripts/**/*.test.mjs files discovered.\n',
      },
    };
  }
  const args = ['--test', '--test-concurrency=2', ...testFiles];
  const res = await runProcess(process.execPath, args, { cwd: REPO_ROOT });
  return {
    files: testFiles,
    step: {
      name: 'scripts-tests',
      ok: res.exitCode === 0,
      exitCode: res.exitCode,
      elapsedMs: res.elapsedMs,
      repro: formatReproNode(args),
      stdout: res.stdout,
      stderr: res.stderr,
    },
  };
}

function printFailures(failedSteps) {
  for (const step of failedSteps) {
    console.error(`\n[FAIL] ${step.name} (exit ${step.exitCode}, ${formatSeconds(step.elapsedMs)})`);
    console.error(`Repro: ${step.repro}`);
    if (step.stdout && step.stdout.trim()) {
      console.error('--- stdout ---');
      console.error(step.stdout.trimEnd());
    }
    if (step.stderr && step.stderr.trim()) {
      console.error('--- stderr ---');
      console.error(step.stderr.trimEnd());
    }
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(usageText());
    process.exit(0);
  }

  const t0 = performance.now();
  const hasFileMode = opts.files.length > 0;
  const runValidators = (!hasFileMode && !opts.scriptsTests) || opts.all;

  const allSteps = [];
  const payload = {
    version: 1,
    ok: true,
    mode: hasFileMode
      ? (opts.all ? 'all+file' : 'file')
      : opts.scriptsTests
        ? (opts.all ? 'all+scripts-tests' : 'scripts-tests')
        : (opts.all ? 'all' : 'default'),
    elapsedMs: 0,
    checks: [],
  };

  if (runValidators) {
    const validatorResults = await runValidatorSuite(opts.all);
    allSteps.push(...validatorResults);
    payload.checks.push(
      ...validatorResults.map((r) => ({
        name: r.name,
        ok: r.ok,
        exitCode: r.exitCode,
        elapsedMs: r.elapsedMs,
        repro: r.repro,
      })),
    );
  }

  let fileLoopResult = null;
  if (hasFileMode) {
    fileLoopResult = await runFileLoop(opts.files, opts.test);
    allSteps.push(...fileLoopResult.steps);
    payload.fileLoop = {
      files: fileLoopResult.files,
      areas: fileLoopResult.affected?.areas?.map((a) => ({ name: a.name, impact: a.impact, checks: a.checks })) ?? [],
      unmatched: fileLoopResult.affected?.unmatched ?? [],
      lint: fileLoopResult.lint,
      tests: fileLoopResult.tests,
    };
    payload.checks.push(
      ...fileLoopResult.steps.map((r) => ({
        name: r.name,
        ok: r.ok,
        exitCode: r.exitCode,
        elapsedMs: r.elapsedMs,
        repro: r.repro,
      })),
    );
  }

  let scriptsTestsResult = null;
  if (opts.scriptsTests) {
    scriptsTestsResult = await runScriptsTests();
    allSteps.push(scriptsTestsResult.step);
    payload.scriptsTests = {
      filesCount: scriptsTestsResult.files.length,
      ok: scriptsTestsResult.step.ok,
      elapsedMs: scriptsTestsResult.step.elapsedMs,
    };
    payload.checks.push({
      name: scriptsTestsResult.step.name,
      ok: scriptsTestsResult.step.ok,
      exitCode: scriptsTestsResult.step.exitCode,
      elapsedMs: scriptsTestsResult.step.elapsedMs,
      repro: scriptsTestsResult.step.repro,
    });
  }

  const failedSteps = allSteps.filter((s) => !s.ok);
  payload.ok = failedSteps.length === 0;
  payload.elapsedMs = Math.round(performance.now() - t0);

  if (opts.json) {
    console.log(JSON.stringify(payload, null, 2));
    process.exit(payload.ok ? 0 : 1);
  }

  if (fileLoopResult) {
    const areas = fileLoopResult.affected?.areas ?? [];
    if (areas.length > 0) {
      const areaNames = areas.map((a) => a.name).join(', ');
      console.log(`Affected (${areas.length}): ${areaNames}`);
      const seenChecks = new Set();
      for (const a of areas) {
        for (const c of a.checks) {
          if (!seenChecks.has(c)) {
            seenChecks.add(c);
            console.log(`  check: ${c}`);
          }
        }
      }
    }
    if (!fileLoopResult.lint.skipped) {
      console.log(
        `ESLint: ${fileLoopResult.lint.ok ? 'PASS' : 'FAIL'} (${fileLoopResult.lint.files.length} file${fileLoopResult.lint.files.length === 1 ? '' : 's'}, ${formatSeconds(fileLoopResult.lint.elapsedMs)})`,
      );
    }
    if (!fileLoopResult.tests.skipped) {
      console.log(
        `Jest: ${fileLoopResult.tests.ok ? 'PASS' : 'FAIL'} (${fileLoopResult.tests.files.length} file${fileLoopResult.tests.files.length === 1 ? '' : 's'}, ${formatSeconds(fileLoopResult.tests.elapsedMs)})`,
      );
    } else if (fileLoopResult.tests.reason) {
      console.log(`Jest: SKIP (${fileLoopResult.tests.reason})`);
    }
  }

  if (scriptsTestsResult && scriptsTestsResult.step.ok) {
    console.log(
      `Scripts tests: PASS (${scriptsTestsResult.files.length} files, ${formatSeconds(scriptsTestsResult.step.elapsedMs)})`,
    );
  }

  if (payload.ok) {
    const passedCount = allSteps.length;
    console.log(`check-fast: PASS (${passedCount}/${passedCount} checks, ${formatSeconds(payload.elapsedMs)})`);
    process.exit(0);
  }

  printFailures(failedSteps);
  console.error(
    `\ncheck-fast: FAIL (${failedSteps.length}/${allSteps.length} failed, ${formatSeconds(payload.elapsedMs)})`,
  );
  process.exit(1);
}

const isDirectRun =
  Boolean(process.argv[1]) &&
  (process.platform === 'win32'
    ? path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()
    : path.resolve(process.argv[1]) === fileURLToPath(import.meta.url));

if (isDirectRun) {
  main();
}
