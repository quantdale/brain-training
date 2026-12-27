#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const ALLOWED_ROOT_MARKDOWN = new Set([
  'AGENTS.md',
  'ONBOARDING.md',
  'README.md',
]);

const ALLOWED_APPS_MARKDOWN = new Set([
  'apps/mobile/AGENTS.md',
  'apps/mobile/README.md',
]);

const ALLOWED_SCRIPTS_MARKDOWN = new Set([
  'scripts/certification/README.md',
  'scripts/qa/README.md',
]);

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.expo',
  'dist',
  'android',
  'ios',
]);

function printUsage(isError = false) {
  if (isError) {
    console.error(`Usage:
  node scripts/validate-markdown.mjs [--check]
  node scripts/validate-markdown.mjs --self-test
  node scripts/validate-markdown.mjs --help

Options:
  --check      Verify no unsolicited Markdown files exist in code, script, or root surfaces (default)
  --self-test  Run offline unit self-test for policy matching
  --help       Show this help and exit 0`);
  } else {
    console.log(`Usage:
  node scripts/validate-markdown.mjs [--check]
  node scripts/validate-markdown.mjs --self-test
  node scripts/validate-markdown.mjs --help

Options:
  --check      Verify no unsolicited Markdown files exist in code, script, or root surfaces (default)
  --self-test  Run offline unit self-test for policy matching
  --help       Show this help and exit 0`);
  }
}

function parseArgs(argv) {
  const opts = { help: false, selfTest: false, check: false };
  for (const arg of argv) {
    if (arg === '--help') {
      opts.help = true;
    } else if (arg === '--self-test') {
      opts.selfTest = true;
    } else if (arg === '--check') {
      opts.check = true;
    } else {
      console.error(`${arg.startsWith('-') ? 'Unknown option' : 'Unexpected argument'}: ${arg}\n`);
      printUsage(true);
      process.exit(2);
    }
  }
  return opts;
}

export function classifyMarkdownPath(relPosix) {
  if (!relPosix.toLowerCase().endsWith('.md')) {
    return { allowed: true, reason: 'not-markdown' };
  }
  if (!relPosix.includes('/')) {
    return ALLOWED_ROOT_MARKDOWN.has(relPosix)
      ? { allowed: true, reason: 'root-allowlist' }
      : {
          allowed: false,
          reason: `Unsolicited root Markdown '${relPosix}'. Place durable docs under docs/ or state under .agent/.`,
        };
  }
  if (relPosix.startsWith('apps/')) {
    return ALLOWED_APPS_MARKDOWN.has(relPosix)
      ? { allowed: true, reason: 'apps-allowlist' }
      : {
          allowed: false,
          reason: `Unsolicited Markdown inside apps/: '${relPosix}'. Keep prose out of source/test trees; encode rules in ESLint or tests.`,
        };
  }
  if (relPosix.startsWith('scripts/')) {
    return ALLOWED_SCRIPTS_MARKDOWN.has(relPosix)
      ? { allowed: true, reason: 'scripts-allowlist' }
      : {
          allowed: false,
          reason: `Unsolicited Markdown inside scripts/: '${relPosix}'. Document flags via --help in the script itself.`,
        };
  }
  return { allowed: true, reason: 'approved-doc-root' };
}

function walkMarkdown(rootDir, subdir, out = []) {
  const start = subdir ? path.join(rootDir, subdir) : rootDir;
  if (!fs.existsSync(start)) return out;
  for (const entry of fs.readdirSync(start, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      if (!subdir) continue;
      walkMarkdown(rootDir, `${subdir}/${entry.name}`, out);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      const rel = subdir ? `${subdir}/${entry.name}` : entry.name;
      out.push(rel.replaceAll('\\', '/'));
    }
  }
  return out;
}

function runCheck() {
  const candidates = [
    ...walkMarkdown(REPO_ROOT, ''),
    ...walkMarkdown(REPO_ROOT, 'apps'),
    ...walkMarkdown(REPO_ROOT, 'scripts'),
  ].sort();

  const violations = [];
  for (const rel of candidates) {
    const verdict = classifyMarkdownPath(rel);
    if (!verdict.allowed) {
      violations.push(verdict.reason);
      continue;
    }
    const stat = fs.statSync(path.join(REPO_ROOT, rel));
    if (stat.size === 0) {
      violations.push(`Empty Markdown file: '${rel}'. Delete stale stub files.`);
    }
  }

  if (violations.length > 0) {
    console.error('Markdown hygiene check: FAIL');
    for (const v of violations) console.error(`- ${v}`);
    process.exit(1);
  }
  console.log(`Markdown hygiene check: PASS (${candidates.length} governed files verified)`);
}

function runSelfTest() {
  const cases = [
    ['README.md', true],
    ['AGENTS.md', true],
    ['UNSOLICITED_NOTES.md', false],
    ['apps/mobile/AGENTS.md', true],
    ['apps/mobile/src/games/math-ratio-mix/NOTES.md', false],
    ['apps/mobile/tests/README.md', false],
    ['scripts/qa/README.md', true],
    ['scripts/SCRATCH.md', false],
    ['docs/ARCHITECTURE.md', true],
    ['.agent/STATE.md', true],
  ];
  let failed = 0;
  for (const [rel, expected] of cases) {
    const actual = classifyMarkdownPath(rel).allowed;
    if (actual !== expected) {
      failed += 1;
      console.error(`markdown self-test FAILED for '${rel}': expected ${expected}, got ${actual}`);
    }
  }
  if (failed > 0) {
    process.exit(1);
  }
  console.log(`Markdown hygiene self-test: PASS (${cases.length} cases)`);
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
