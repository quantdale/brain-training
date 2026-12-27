#!/usr/bin/env node
/**
 * Two-tier test runner for `apps/mobile` built on Node's native `node:test`.
 *
 * Usage (from `apps/mobile` or repository root):
 *   node apps/mobile/scripts/run-tests.mjs                 # Tier 1: fast inner-loop suite
 *   node apps/mobile/scripts/run-tests.mjs --smoke         # Tier 2: milestone smoke suite
 *   node apps/mobile/scripts/run-tests.mjs --all           # Tier 1 + Tier 2
 *   node apps/mobile/scripts/run-tests.mjs <file...>       # Targeted test file(s)
 *   node apps/mobile/scripts/run-tests.mjs --verbose       # Detailed spec reporter
 *   node apps/mobile/scripts/run-tests.mjs --help          # Print usage and exit 0
 *
 * Exit codes: 0 = pass, 1 = test failure, 2 = usage error.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const MOBILE_ROOT = path.resolve(SCRIPT_DIR, '..');
const UNIT_DIR = path.join(MOBILE_ROOT, 'tests', 'unit');
const SMOKE_DIR = path.join(MOBILE_ROOT, 'tests', 'smoke');
const REGISTER_URL = pathToFileURL(path.join(SCRIPT_DIR, 'test-register.mjs')).href;
const REPORTER_URL = pathToFileURL(path.join(SCRIPT_DIR, 'test-reporter.mjs')).href;

function usageText() {
  return [
    'Usage:',
    '  node scripts/run-tests.mjs [--unit | --smoke | --all] [--verbose] [--pattern <re>] [file...]',
    '  node scripts/run-tests.mjs --help',
    '',
    'Options:',
    '  --unit           Run Tier 1 fast inner-loop suite (default)',
    '  --smoke          Run Tier 2 milestone smoke suite (SQLite + integration)',
    '  --all            Run both Tier 1 and Tier 2 suites',
    '  --verbose        Use Node spec reporter instead of compact 1-line pass summary',
    '  --pattern <re>   Filter tests by name pattern (--test-name-pattern)',
    '  --help           Show this help and exit 0',
  ].join('\n');
}

function usageError(msg) {
  console.error(`${msg}\n`);
  console.error(usageText());
  process.exit(2);
}

function collectTestFiles(dir, suffix) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.name.endsWith(suffix)) {
        results.push(full);
      }
    }
  };
  walk(dir);
  return results.sort();
}

function resolveTargetFile(raw) {
  const candidates = [
    path.resolve(process.cwd(), raw),
    path.resolve(MOBILE_ROOT, raw),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  usageError(`Test file not found: ${raw}`);
}

function parseArgs(argv) {
  const opts = {
    tier: 'unit',
    verbose: false,
    pattern: null,
    files: [],
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg === '--unit') {
      opts.tier = 'unit';
    } else if (arg === '--smoke') {
      opts.tier = 'smoke';
    } else if (arg === '--all') {
      opts.tier = 'all';
    } else if (arg === '--verbose' || arg === '-v') {
      opts.verbose = true;
    } else if (arg === '--pattern') {
      const next = argv[i + 1];
      if (!next || next.startsWith('-')) {
        usageError('Missing regex after --pattern');
      }
      opts.pattern = next;
      i += 1;
    } else if (arg.startsWith('--pattern=')) {
      const val = arg.slice('--pattern='.length);
      if (!val) usageError('Missing regex after --pattern=');
      opts.pattern = val;
    } else if (arg.startsWith('-')) {
      usageError(`Unknown option: ${arg}`);
    } else {
      opts.files.push(arg);
    }
  }

  return opts;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(usageText());
    process.exit(0);
  }

  let files;
  if (opts.files.length > 0) {
    files = opts.files.map(resolveTargetFile);
  } else if (opts.tier === 'smoke') {
    files = collectTestFiles(SMOKE_DIR, '.smoke.test.ts');
  } else if (opts.tier === 'all') {
    files = [
      ...collectTestFiles(UNIT_DIR, '.test.ts'),
      ...collectTestFiles(SMOKE_DIR, '.smoke.test.ts'),
    ];
  } else {
    files = collectTestFiles(UNIT_DIR, '.test.ts');
  }

  if (files.length === 0) {
    console.error(`No test files matched for tier "${opts.tier}".`);
    process.exit(1);
  }

  const nodeArgs = [
    '--test',
    '--import',
    REGISTER_URL,
    '--test-reporter',
    opts.verbose ? 'spec' : REPORTER_URL,
  ];
  if (opts.pattern) {
    nodeArgs.push('--test-name-pattern', opts.pattern);
  }
  nodeArgs.push(...files);

  const res = spawnSync(process.execPath, nodeArgs, {
    cwd: MOBILE_ROOT,
    stdio: 'inherit',
    shell: false,
    windowsHide: true,
  });

  process.exit(res.status ?? 1);
}

main();
