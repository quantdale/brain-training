#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MOBILE_DIR = path.join(REPO_ROOT, 'apps', 'mobile');
const DEFAULT_CONCURRENCY = 4;

const MOBILE_LINT_EXT_RE = /\.(?:ts|tsx|js|mjs|cjs)$/;

const DEFAULT_CHECKS = [
  { name: 'validate-provenance', args: ['scripts/validate-provenance.mjs', '--check'] },
  { name: 'validate-comments', args: ['scripts/validate-comments.mjs', '--check'] },
  { name: 'validate-guardrail-budgets', args: ['scripts/validate-guardrail-budgets.mjs', '--check'] },
  { name: 'validate-markdown', args: ['scripts/validate-markdown.mjs', '--check'] },
  { name: 'validate-budgets', args: ['scripts/validate-budgets.mjs', '--check'] },
  { name: 'validate-offline', args: ['scripts/validate-offline.mjs', '--check'] },
  { name: 'generate-spec-store', args: ['scripts/generate-spec-store.mjs', '--check'] },
  { name: 'generate-emblems', args: ['scripts/artwork/generate-emblems.mjs', '--check'] },
  { name: 'validate-repo-state', args: ['scripts/validate-repo-state.mjs'] },
  { name: 'generate-sfx', args: ['scripts/audio/generate-sfx.mjs', '--check'] },
  { name: 'generate-game-registry', args: ['scripts/generate-game-registry.mjs', '--check'] },
  { name: 'validate-runtime-qa-contract', args: ['scripts/qa/validate-runtime-qa-contract.mjs'] },
  { name: 'export-statecharts', args: ['scripts/qa/export-statecharts.mjs', '--check'] },
  { name: 'validate-workflows', args: ['scripts/validate-workflows.mjs'] },
  { name: 'validate-task-ownership', args: ['scripts/validate-task-ownership.cjs'] },
  { name: 'validate-affected', args: ['scripts/validate-affected.mjs', '--check-sync'] },
  { name: 'validate-expo-alignment', args: ['scripts/validate-expo-alignment.mjs'] },
];

const EXTRA_ALL_CHECKS = [
  { name: 'validate-secrets', args: ['scripts/validate-secrets.mjs', '--check'] },
  { name: 'validate-cli-contracts', args: ['scripts/certification/validate-cli-contracts.mjs'] },
];

function printUsage(toError = false) {
  if (toError) {
    console.error(`Usage:
  node scripts/check-fast.mjs [--all] [--json]
  node scripts/check-fast.mjs --file <path> [--file <path>...] [--json]
  node scripts/check-fast.mjs [--json] -- <path...>
  node scripts/check-fast.mjs --help

Options:
  --all            Also run secret scan and CLI contract checks
  --file <path>    Focused check for one path (repeatable; or pass paths after --)
  --json           Emit machine-readable JSON summary
  --help           Show this help and exit 0`);
  } else {
    console.log(`Usage:
  node scripts/check-fast.mjs [--all] [--json]
  node scripts/check-fast.mjs --file <path> [--file <path>...] [--json]
  node scripts/check-fast.mjs [--json] -- <path...>
  node scripts/check-fast.mjs --help

Options:
  --all            Also run secret scan and CLI contract checks
  --file <path>    Focused check for one path (repeatable; or pass paths after --)
  --json           Emit machine-readable JSON summary
  --help           Show this help and exit 0`);
  }
}

function usageError(message) {
  console.error(`${message}\n`);
  printUsage(true);
  process.exit(2);
}

function parseArgs(argv) {
  const opts = {
    help: false,
    json: false,
    all: false,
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

  return opts;
}

// SAFETY: Spawn child processes without a shell so Windows and POSIX argument handling stays injection-safe.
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

// INVARIANT: Resolve file paths to repo-root-relative POSIX paths regardless of caller CWD.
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

async function runFileLoop(rawFiles) {
  const uniquePaths = [...new Set(rawFiles.map(normalizeRepoPath).filter(Boolean))];
  const steps = [];
  let affected = null;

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

  const commentArgs = [
    'scripts/validate-comments.mjs',
    ...uniquePaths.flatMap((p) => ['--file', p]),
  ];
  const commentRes = await runProcess(process.execPath, commentArgs, { cwd: REPO_ROOT });
  steps.push({
    name: 'validate-comments',
    ok: commentRes.exitCode === 0,
    exitCode: commentRes.exitCode,
    elapsedMs: commentRes.elapsedMs,
    repro: formatReproNode(commentArgs),
    stdout: commentRes.stdout,
    stderr: commentRes.stderr,
  });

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

  return {
    files: uniquePaths,
    affected,
    lint: lintSummary,
    steps,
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
    printUsage(false);
    process.exit(0);
  }

  const t0 = performance.now();
  const hasFileMode = opts.files.length > 0;
  const runValidators = !hasFileMode || opts.all;

  const allSteps = [];
  const payload = {
    version: 1,
    ok: true,
    mode: hasFileMode
      ? (opts.all ? 'all+file' : 'file')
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
    fileLoopResult = await runFileLoop(opts.files);
    allSteps.push(...fileLoopResult.steps);
    payload.fileLoop = {
      files: fileLoopResult.files,
      areas: fileLoopResult.affected?.areas?.map((a) => ({ name: a.name, impact: a.impact, checks: a.checks })) ?? [],
      unmatched: fileLoopResult.affected?.unmatched ?? [],
      lint: fileLoopResult.lint,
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
