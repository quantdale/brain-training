#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import commentPolicy from './comment-policy.cjs';

const { ACTIONABLE_DISALLOWED_GUIDANCE, GENERATED_FILE_RE, classifyComments } = commentPolicy;

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BUDGET_PATH = path.join(REPO_ROOT, '.agent', 'comment-budget.json');
const GAMES_DIR = path.join(REPO_ROOT, 'apps', 'mobile', 'src', 'games');

const SCAN_ROOTS = [
  { dir: 'apps/mobile/src', exts: new Set(['.ts', '.tsx']) },
  { dir: 'apps/mobile/tests', exts: new Set(['.ts', '.tsx']) },
  { dir: 'apps/mobile/plugins', exts: new Set(['.js', '.mjs', '.cjs', '.ts']) },
  { dir: 'apps/mobile/scripts', exts: new Set(['.js', '.mjs', '.cjs', '.ts']) },
  { dir: 'scripts', exts: new Set(['.mjs', '.js', '.cjs']) },
];

const EXTRA_SINGLE_FILES = [
  'apps/mobile/eslint.config.js',
  'apps/mobile/metro.config.js',
];

const IGNORED_DIRS = new Set(['node_modules', 'dist', '.expo', '.git', 'build', 'android', 'ios']);

const REGEX_PRECEDING_KEYWORDS = new Set([
  'return',
  'throw',
  'case',
  'in',
  'instanceof',
  'typeof',
  'void',
  'delete',
  'new',
  'yield',
  'await',
  'of',
  'else',
  'do',
  'export',
  'default',
]);

const PAREN_STATEMENT_KEYWORDS = new Set(['if', 'while', 'for', 'with']);

const REGEX_PRECEDING_PUNCT = new Set([
  '(',
  '[',
  '{',
  ',',
  ';',
  ':',
  '=',
  '?',
  '!',
  '&',
  '|',
  '^',
  '~',
  '+',
  '-',
  '*',
  '%',
  '<',
  '>',
  '=>',
  '&&',
  '||',
  '??',
  '...',
  '/',
]);

const CHALLENGE_IDENTITY_REL_RE =
  /^(?:generator\.ts|engine\.ts|difficulty\.ts|scoring\.ts|content-validation\.ts|content\/.+\.ts)$/;

function toPosix(p) {
  return p.replaceAll('\\', '/');
}

function isIdentStart(ch) {
  return (
    (ch >= 'a' && ch <= 'z') ||
    (ch >= 'A' && ch <= 'Z') ||
    ch === '_' ||
    ch === '$' ||
    ch.charCodeAt(0) > 127
  );
}

function isIdentPart(ch) {
  return isIdentStart(ch) || (ch >= '0' && ch <= '9');
}

export function extractComments(source, { isTsx = false } = {}) {
  const comments = [];
  const len = source.length;
  let i = 0;
  let line = 1;
  let lineStart = 0;

  let prevTokenType = 'start';
  let prevTokenValue = '';
  const parenStack = [];
  const templateBraceDepthStack = [];

  const advance = () => {
    const ch = source[i];
    i += 1;
    if (ch === '\n') {
      line += 1;
      lineStart = i;
    }
    return ch;
  };

  const canStartRegex = () => {
    if (prevTokenType === 'start') return true;
    if (prevTokenType === 'keyword') return REGEX_PRECEDING_KEYWORDS.has(prevTokenValue);
    if (prevTokenType === 'punct') {
      // INVARIANT: In TSX, `</Tag>` has `<` immediately followed by `/` and never starts a regex literal.
      if (isTsx && prevTokenValue === '<') return false;
      return REGEX_PRECEDING_PUNCT.has(prevTokenValue);
    }
    if (prevTokenType === 'close_paren') {
      return prevTokenValue === 'stmt_paren';
    }
    return false;
  };

  if (source.startsWith('#!')) {
    const startPos = 0;
    while (i < len && source[i] !== '\n') advance();
    comments.push({
      kind: 'shebang',
      raw: source.slice(startPos, i),
      text: source.slice(startPos + 2, i),
      start: startPos,
      end: i,
      line: 1,
      column: 0,
      hasCodeBeforeOnLine: false,
    });
  }

  const scanTemplateChunk = () => {
    while (i < len) {
      const ch = source[i];
      if (ch === '\\') {
        advance();
        if (i < len) advance();
      } else if (ch === '`') {
        advance();
        prevTokenType = 'literal';
        prevTokenValue = '`';
        return;
      } else if (ch === '$' && source[i + 1] === '{') {
        advance();
        advance();
        templateBraceDepthStack.push(0);
        prevTokenType = 'punct';
        prevTokenValue = '{';
        return;
      } else {
        advance();
      }
    }
  };

  while (i < len) {
    const ch = source[i];

    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\v') {
      advance();
      continue;
    }

    if (ch === '/' && source[i + 1] === '/') {
      const start = i;
      const startLine = line;
      const col = i - lineStart;
      const before = source.slice(lineStart, start);
      const hasCodeBeforeOnLine = /\S/.test(before);
      advance();
      advance();
      while (i < len && source[i] !== '\n') advance();
      const raw = source.slice(start, i);
      comments.push({
        kind: 'line',
        raw,
        text: raw.slice(2),
        start,
        end: i,
        line: startLine,
        column: col,
        hasCodeBeforeOnLine,
      });
      continue;
    }

    if (ch === '/' && source[i + 1] === '*') {
      const start = i;
      const startLine = line;
      const col = i - lineStart;
      const before = source.slice(lineStart, start);
      const hasCodeBeforeOnLine = /\S/.test(before);
      advance();
      advance();
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) {
        advance();
      }
      if (i < len) {
        advance();
        advance();
      }
      const raw = source.slice(start, i);
      comments.push({
        kind: 'block',
        raw,
        text: raw.endsWith('*/') ? raw.slice(2, -2) : raw.slice(2),
        start,
        end: i,
        line: startLine,
        column: col,
        hasCodeBeforeOnLine,
      });
      continue;
    }

    if (ch === "'" || ch === '"') {
      const quote = advance();
      while (i < len) {
        const c = source[i];
        if (c === '\\') {
          advance();
          if (i < len) advance();
        } else if (c === quote) {
          advance();
          break;
        } else if (c === '\n') {
          break;
        } else {
          advance();
        }
      }
      prevTokenType = 'literal';
      prevTokenValue = quote;
      continue;
    }

    if (ch === '`') {
      advance();
      scanTemplateChunk();
      continue;
    }

    if (ch === '/' && canStartRegex()) {
      let j = i + 1;
      let inClass = false;
      let closed = false;
      while (j < len) {
        const rc = source[j];
        if (rc === '\n' || rc === '\r') break;
        if (rc === '\\') {
          j += 2;
          continue;
        }
        if (rc === '[') {
          inClass = true;
          j += 1;
          continue;
        }
        if (rc === ']') {
          inClass = false;
          j += 1;
          continue;
        }
        if (rc === '/' && !inClass) {
          closed = true;
          j += 1;
          break;
        }
        j += 1;
      }
      if (closed) {
        while (i < j) advance();
        while (i < len && /[a-zA-Z]/.test(source[i])) advance();
        prevTokenType = 'literal';
        prevTokenValue = 'regex';
        continue;
      }
    }

    if (ch === '{') {
      advance();
      if (templateBraceDepthStack.length > 0) {
        templateBraceDepthStack[templateBraceDepthStack.length - 1] += 1;
      }
      prevTokenType = 'punct';
      prevTokenValue = '{';
      continue;
    }

    if (ch === '}') {
      advance();
      if (templateBraceDepthStack.length > 0) {
        const top = templateBraceDepthStack[templateBraceDepthStack.length - 1];
        if (top === 0) {
          templateBraceDepthStack.pop();
          scanTemplateChunk();
          continue;
        }
        templateBraceDepthStack[templateBraceDepthStack.length - 1] = top - 1;
      }
      prevTokenType = 'punct';
      prevTokenValue = '}';
      continue;
    }

    if (ch === '(') {
      const isStmtParen =
        prevTokenType === 'keyword' && PAREN_STATEMENT_KEYWORDS.has(prevTokenValue);
      parenStack.push(isStmtParen);
      advance();
      prevTokenType = 'punct';
      prevTokenValue = '(';
      continue;
    }

    if (ch === ')') {
      const wasStmtParen = parenStack.length > 0 ? parenStack.pop() : false;
      advance();
      prevTokenType = 'close_paren';
      prevTokenValue = wasStmtParen ? 'stmt_paren' : ')';
      continue;
    }

    if (ch === ']') {
      advance();
      prevTokenType = 'close_bracket';
      prevTokenValue = ']';
      continue;
    }

    if (isIdentStart(ch)) {
      const start = i;
      advance();
      while (i < len && isIdentPart(source[i])) advance();
      const word = source.slice(start, i);
      if (REGEX_PRECEDING_KEYWORDS.has(word) || PAREN_STATEMENT_KEYWORDS.has(word)) {
        prevTokenType = 'keyword';
      } else {
        prevTokenType = 'ident';
      }
      prevTokenValue = word;
      continue;
    }

    if (ch >= '0' && ch <= '9') {
      advance();
      while (i < len && /[0-9a-zA-Z_.]/.test(source[i])) advance();
      prevTokenType = 'literal';
      prevTokenValue = 'num';
      continue;
    }

    const two = source.slice(i, i + 2);
    const three = source.slice(i, i + 3);
    if (three === '...') {
      advance();
      advance();
      advance();
      prevTokenType = 'punct';
      prevTokenValue = '...';
      continue;
    }
    if (two === '++' || two === '--') {
      advance();
      advance();
      prevTokenType = 'incdec';
      prevTokenValue = two;
      continue;
    }
    if (two === '=>' || two === '&&' || two === '||' || two === '??') {
      advance();
      advance();
      prevTokenType = 'punct';
      prevTokenValue = two;
      continue;
    }

    advance();
    prevTokenType = 'punct';
    prevTokenValue = ch;
  }

  return comments;
}

export function classifyFileComments(relPath, source) {
  const normPath = toPosix(relPath);
  const isTsx = normPath.endsWith('.tsx');
  const rawComments = extractComments(source, { isTsx });
  return classifyComments(normPath, source, rawComments);
}

function isInScopePath(relPath) {
  const norm = toPosix(relPath);
  if (GENERATED_FILE_RE.test(norm)) return false;
  for (const seg of norm.split('/')) {
    if (IGNORED_DIRS.has(seg)) return false;
  }
  if (EXTRA_SINGLE_FILES.includes(norm)) return true;
  const ext = path.extname(norm);
  return SCAN_ROOTS.some(
    (root) => (norm === root.dir || norm.startsWith(`${root.dir}/`)) && root.exts.has(ext),
  );
}

function collectInScopeFiles(rootDir = REPO_ROOT) {
  const files = [];
  const walk = (absDir, exts) => {
    if (!fs.existsSync(absDir)) return;
    for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      const full = path.join(absDir, entry.name);
      if (entry.isDirectory()) {
        walk(full, exts);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name);
        if (exts.has(ext) && !GENERATED_FILE_RE.test(entry.name)) {
          files.push(toPosix(path.relative(rootDir, full)));
        }
      }
    }
  };
  for (const { dir, exts } of SCAN_ROOTS) {
    walk(path.join(rootDir, ...dir.split('/')), exts);
  }
  for (const single of EXTRA_SINGLE_FILES) {
    if (fs.existsSync(path.join(rootDir, ...single.split('/')))) {
      files.push(single);
    }
  }
  return files.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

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

function loadBudget(budgetPath = BUDGET_PATH) {
  if (!fs.existsSync(budgetPath)) {
    return { exists: false, data: { schemaVersion: 1, policy: 'monotonic-ratchet', files: {} } };
  }
  const parsed = JSON.parse(fs.readFileSync(budgetPath, 'utf8'));
  if (!parsed || typeof parsed !== 'object' || typeof parsed.files !== 'object' || Array.isArray(parsed.files)) {
    throw new Error(`Malformed comment budget file: ${budgetPath}`);
  }
  return { exists: true, data: parsed };
}

export function validateBudgetIntegrity(budgetFiles, inScopeSet = null) {
  const issues = [];
  const keys = Object.keys(budgetFiles);
  let prev = null;
  for (const key of keys) {
    if (prev !== null && key < prev) {
      issues.push(`Budget keys are not lexicographically sorted near '${key}' (run --ratchet)`);
    }
    prev = key;
    const count = budgetFiles[key];
    if (!Number.isInteger(count) || count <= 0) {
      issues.push(`Budget entry '${key}' must be a positive integer, got ${JSON.stringify(count)}`);
    }
    if (!isInScopePath(key)) {
      issues.push(`Budget entry '${key}' is outside comment-check scope or generated`);
    }
    if (inScopeSet && !inScopeSet.has(key)) {
      issues.push(`Stale budget entry '${key}' references a deleted file (run --ratchet)`);
    }
  }
  return issues;
}

export function compareMonotonicBudget(baseFiles, currentFiles) {
  const regressions = [];
  for (const [file, currentCount] of Object.entries(currentFiles)) {
    const hasBase = Object.prototype.hasOwnProperty.call(baseFiles, file);
    const baseCount = hasBase ? baseFiles[file] : 0;
    if (currentCount > baseCount) {
      regressions.push({
        file,
        baseBudget: baseCount,
        currentBudget: currentCount,
        isAdded: !hasBase,
      });
    }
  }
  return regressions;
}

// SAFETY: Read base commit files via execFileSync without invoking a shell.
function readBudgetAtGitRef(baseRef) {
  try {
    execFileSync('git', ['rev-parse', '--verify', `${baseRef}^{commit}`], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch (err) {
    return {
      ok: false,
      error: `Unable to resolve comment-budget base ref ${JSON.stringify(baseRef)}: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
  let raw;
  try {
    raw = execFileSync('git', ['show', `${baseRef}:.agent/comment-budget.json`], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch {
    return { ok: true, missingAtBase: true, files: {} };
  }
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || typeof parsed.files !== 'object' || Array.isArray(parsed.files)) {
      return { ok: false, error: `Malformed .agent/comment-budget.json at base ref ${JSON.stringify(baseRef)}` };
    }
    return { ok: true, missingAtBase: false, files: parsed.files };
  } catch (err) {
    return {
      ok: false,
      error: `Unparseable .agent/comment-budget.json at base ref ${JSON.stringify(baseRef)}: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

function writeBudget(filesMap, budgetPath = BUDGET_PATH) {
  const sortedEntries = Object.entries(filesMap)
    .filter(([, count]) => count > 0)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const payload = {
    schemaVersion: 1,
    policy: 'monotonic-ratchet',
    files: Object.fromEntries(sortedEntries),
  };
  fs.mkdirSync(path.dirname(budgetPath), { recursive: true });
  fs.writeFileSync(budgetPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return payload;
}

function extractRelativeImports(sourceText) {
  const imports = [];
  const pattern = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"](\.\.?\/[^'"]+)['"]/g;
  let match;
  while ((match = pattern.exec(sourceText)) !== null) {
    imports.push(match[1]);
  }
  return imports;
}

function buildTransitiveProvenanceCache() {
  const cache = new Map();
  if (!fs.existsSync(GAMES_DIR)) return cache;
  const VERSION_METADATA_FILES = new Set(['versions.ts', 'game.json']);

  for (const entry of fs.readdirSync(GAMES_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const gameId = entry.name;
    const gameDir = path.join(GAMES_DIR, gameId);
    const readRel = (relPath) => {
      const full = path.join(gameDir, ...relPath.split('/'));
      return fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : null;
    };
    const resolveImportTarget = (fromRel, spec) => {
      const fromDir = path.dirname(fromRel);
      const joined = (fromDir === '.' ? spec : `${fromDir}/${spec}`).replaceAll('\\', '/');
      const segs = [];
      for (const part of joined.split('/')) {
        if (part === '' || part === '.') continue;
        if (part === '..') {
          if (segs.length === 0) return null;
          segs.pop();
        } else {
          segs.push(part);
        }
      }
      const base = segs.join('/');
      for (const cand of [
        base,
        `${base}.ts`,
        `${base}.tsx`,
        `${base}.json`,
        `${base}/index.ts`,
        `${base}/index.tsx`,
      ]) {
        if (readRel(cand) !== null) return cand;
      }
      return null;
    };

    const entries = [
      'generator.ts',
      'difficulty.ts',
      'scoring.ts',
      'engine.ts',
      'content/pack.json',
      'content-validation.ts',
    ];
    const contentDir = path.join(gameDir, 'content');
    if (fs.existsSync(contentDir)) {
      for (const f of fs.readdirSync(contentDir)) {
        if (f.endsWith('.ts')) entries.push(`content/${f}`);
      }
    }

    const visited = new Set();
    const queue = [...entries];
    while (queue.length > 0) {
      const rel = queue.shift();
      if (visited.has(rel)) continue;
      const content = readRel(rel);
      if (content === null) continue;
      visited.add(rel);
      if (rel.endsWith('.json')) continue;
      for (const spec of extractRelativeImports(content)) {
        const target = resolveImportTarget(rel, spec);
        if (target && !VERSION_METADATA_FILES.has(target) && !visited.has(target)) {
          queue.push(target);
        }
      }
    }
    cache.set(gameId, visited);
  }
  return cache;
}

function isProvenanceProtectedGameFile(relPath, transitiveCache) {
  const m = /^apps\/mobile\/src\/games\/([^/]+)\/(.+)$/.exec(relPath);
  if (!m) return false;
  const [, gameId, rel] = m;
  if (CHALLENGE_IDENTITY_REL_RE.test(rel)) return true;
  const transitiveSet = transitiveCache?.get(gameId);
  return Boolean(transitiveSet && transitiveSet.has(rel));
}

function bucketForPath(relPath, transitiveCache) {
  if (relPath.startsWith('apps/mobile/src/games/')) {
    return isProvenanceProtectedGameFile(relPath, transitiveCache)
      ? 'src/games (provenance-protected)'
      : 'src/games (non-provenance)';
  }
  if (relPath.startsWith('apps/mobile/src/brio/')) return 'src/brio';
  if (relPath.startsWith('apps/mobile/src/components/')) return 'src/components';
  if (relPath.startsWith('apps/mobile/src/app/')) return 'src/app';
  if (relPath.startsWith('apps/mobile/src/sdk/')) return 'src/sdk';
  if (relPath.startsWith('apps/mobile/src/')) return 'src/other';
  if (relPath.startsWith('apps/mobile/tests/')) return 'tests';
  if (relPath.startsWith('apps/mobile/plugins/') || relPath.startsWith('apps/mobile/scripts/') || EXTRA_SINGLE_FILES.includes(relPath)) {
    return 'mobile-tooling';
  }
  if (relPath.startsWith('scripts/')) return 'scripts';
  return 'other';
}

export function evaluateFiles(fileEntries, budgetFiles, { transitiveCache = null } = {}) {
  const hardBans = [];
  const budgetExceeded = [];
  const ratchetOpportunities = [];
  const countsByFile = {};
  const telemetry = {
    filesScanned: 0,
    totalComments: 0,
    allowlisted: 0,
    allowlistedByReason: {},
    disallowed: 0,
    hardBans: 0,
    byBucket: {},
  };

  for (const { relPath, source } of fileEntries) {
    telemetry.filesScanned += 1;
    const classified = classifyFileComments(relPath, source);
    const bucket = bucketForPath(relPath, transitiveCache);
    if (!telemetry.byBucket[bucket]) {
      telemetry.byBucket[bucket] = {
        files: 0,
        total: 0,
        allowlisted: 0,
        disallowed: 0,
        hardBans: 0,
      };
    }
    const bStats = telemetry.byBucket[bucket];
    bStats.files += 1;

    const disallowedItems = [];
    for (const item of classified) {
      telemetry.totalComments += 1;
      bStats.total += 1;
      if (item.status === 'allowlisted') {
        telemetry.allowlisted += 1;
        bStats.allowlisted += 1;
        telemetry.allowlistedByReason[item.reason] =
          (telemetry.allowlistedByReason[item.reason] ?? 0) + 1;
      } else if (item.status === 'hard-ban') {
        telemetry.hardBans += 1;
        bStats.hardBans += 1;
        hardBans.push({
          file: relPath,
          line: item.comment.line,
          code: item.code,
          message: item.message,
          snippet: item.comment.raw.split(/\r?\n/)[0].slice(0, 120),
        });
      } else {
        telemetry.disallowed += 1;
        bStats.disallowed += 1;
        disallowedItems.push(item);
      }
    }

    const disallowedCount = disallowedItems.length;
    countsByFile[relPath] = disallowedCount;
    const hasRecordedBudget = Object.prototype.hasOwnProperty.call(budgetFiles, relPath);
    const recordedBudget = hasRecordedBudget ? budgetFiles[relPath] : 0;

    if (disallowedCount > recordedBudget) {
      budgetExceeded.push({
        file: relPath,
        isNewFile: !hasRecordedBudget,
        recordedBudget,
        actual: disallowedCount,
        firstLines: disallowedItems.slice(0, 5).map((item) => ({
          line: item.comment.line,
          snippet: item.comment.raw.split(/\r?\n/)[0].slice(0, 100),
        })),
      });
    } else if (hasRecordedBudget && disallowedCount < recordedBudget) {
      ratchetOpportunities.push({
        file: relPath,
        recordedBudget,
        actual: disallowedCount,
        delta: recordedBudget - disallowedCount,
      });
    }
  }

  return {
    hardBans,
    budgetExceeded,
    ratchetOpportunities,
    countsByFile,
    telemetry,
  };
}

function printUsage(toError = false) {
  const msg = `Usage:
  node scripts/validate-comments.mjs [--check] [--base <ref>] [--json]
  node scripts/validate-comments.mjs --strict-ratchet [--base <ref>] [--json]
  node scripts/validate-comments.mjs --ratchet [--json]
  node scripts/validate-comments.mjs --inventory [--json]
  node scripts/validate-comments.mjs --file <path> [--file <path>...] [--json]
  node scripts/validate-comments.mjs --self-test
  node scripts/validate-comments.mjs --help`;
  if (toError) {
    console.error(`Usage:\n  node scripts/validate-comments.mjs [--check] [--strict-ratchet] [--ratchet] [--inventory] [--base <ref>] [--file <path>] [--json] [--self-test] [--help]`);
  } else {
    console.log(msg);
  }
}

function usageError(message) {
  console.error(`${message}\n`);
  printUsage(true);
  process.exit(2);
}

function parseArgs(argv) {
  const opts = {
    check: false,
    strictRatchet: false,
    ratchet: false,
    inventory: false,
    json: false,
    selfTest: false,
    help: false,
    base: process.env.COMMENT_BUDGET_BASE_REF || null,
    files: [],
  };

  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--help') opts.help = true;
    else if (a === '--check') opts.check = true;
    else if (a === '--strict-ratchet') opts.strictRatchet = true;
    else if (a === '--ratchet') opts.ratchet = true;
    else if (a === '--inventory') opts.inventory = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--self-test') opts.selfTest = true;
    else if (a === '--base') {
      const next = argv[i + 1];
      if (!next || next.startsWith('-')) usageError('Missing git ref after --base');
      opts.base = next;
      i += 1;
    } else if (a.startsWith('--base=')) {
      const val = a.slice('--base='.length);
      if (!val) usageError('Missing git ref after --base=');
      opts.base = val;
    } else if (a === '--file') {
      const next = argv[i + 1];
      if (!next || next.startsWith('-')) usageError('Missing path after --file');
      opts.files.push(next);
      i += 1;
    } else if (a.startsWith('--file=')) {
      const val = a.slice('--file='.length);
      if (!val) usageError('Missing path after --file=');
      opts.files.push(val);
    } else if (a.startsWith('-')) {
      usageError(`Unknown option: ${a}`);
    } else {
      usageError(`Unexpected argument: ${a}`);
    }
  }

  return opts;
}

function selfTest() {
  let pass = 0;
  let fail = 0;
  const expect = (cond, name) => {
    if (cond) pass += 1;
    else {
      fail += 1;
      console.error(`SELF-TEST FAIL: ${name}`);
    }
  };

  const urlSource = `const u = "https://example.com/a//b/*c*/"; const t = \`http://x/\${"/*not*/"}\`; const r = /[*?]\\/*/g;`;
  expect(extractComments(urlSource).length === 0, 'URLs, nested templates, and regexes produce 0 comments');

  const tsxSource = `export function C() { return <View><span>1 / 2</span></View>; }`;
  expect(extractComments(tsxSource, { isTsx: true }).length === 0, 'TSX closing tags and division produce 0 comments');

  const nestedTemplate = 'const x = `a ${/* real */ `b ${1 / 2} // fake`} c`; // real2';
  const nestedComments = extractComments(nestedTemplate);
  expect(nestedComments.length === 2, 'Nested template literal finds only real comments');

  const hardBanSrc = [
    '// @' + 'ts-ignore',
    '// @' + 'ts-nocheck',
    '// eslint-' + 'disable-next-line no-console',
    '/* eslint-' + 'disable react-hooks/exhaustive-deps -- file-wide block */',
    '// eslint-' + 'disable-next-line guardrails/no-slop-comments -- bypass attempt',
    '// eslint-' + 'disable-next-line no-restricted-imports -- bypass attempt',
    '// @' + 'ts-expect-error',
    '// ' + 'TO' + 'DO: fix later',
    '// const dead = 123;',
  ].join('\n');
  const hardBanItems = classifyFileComments('apps/mobile/src/foo.ts', hardBanSrc);
  expect(
    hardBanItems.length === 9 && hardBanItems.every((x) => x.status === 'hard-ban'),
    'All 9 hard-ban escape hatches fail unconditionally (including file-wide disable and guardrail suppression)',
  );
  const unreasonedIstanbul = classifyFileComments(
    'apps/mobile/src/foo.ts',
    '/* istanbul ' + 'ignore next */',
  );
  expect(
    unreasonedIstanbul.length === 1 && unreasonedIstanbul[0].status === 'disallowed',
    'Unreasoned istanbul ignore is disallowed on new/0-budget files',
  );

  const allowSrc = [
    '#!/usr/bin/env node',
    '// INVARIANT: monotonic clock prevents frame-rate drift',
    '// continuation line for the same invariant',
    '// SAFETY: fail closed when SQLite restore fails',
    '// eslint-disable-next-line react-hooks/exhaustive-deps -- explicit retry key',
    '// @ts-expect-error -- wasm asset resolved by metro.config.js',
    '/* istanbul ignore next -- defensive unreachable branch */',
    '/// <reference types="node" />',
  ].join('\n');
  const allowItems = classifyFileComments('scripts/sample.mjs', allowSrc);
  expect(
    allowItems.length === 8 && allowItems.every((x) => x.status === 'allowlisted'),
    'Allowlisted directives, shebang, INVARIANT, and SAFETY count as 0 toward budget',
  );

  const longTagSrc = [
    '// INVARIANT: line one explains the constraint',
    '// line two continues it',
    '// line three is the maximum allowed',
    '// line four exceeds the 3-line cap and must be disallowed',
  ].join('\n');
  const longTagItems = classifyFileComments('scripts/sample.mjs', longTagSrc);
  expect(
    longTagItems.slice(0, 3).every((x) => x.status === 'allowlisted') &&
      longTagItems[3].status === 'disallowed',
    'INVARIANT/SAFETY continuations are capped at 3 consecutive lines',
  );

  const stubTagSrc = '// INVARIANT: x';
  const stubTagItems = classifyFileComments('scripts/sample.mjs', stubTagSrc);
  expect(
    stubTagItems.length === 1 && stubTagItems[0].status === 'disallowed',
    'Short stub INVARIANT tag is rejected',
  );

  const sdkSrc = `/** Public API */\nexport function f() {}\n/** Internal helper */\nfunction g() {}`;
  const sdkItems = classifyFileComments('apps/mobile/src/sdk/sample.ts', sdkSrc);
  expect(
    sdkItems.length === 2 &&
      sdkItems[0].status === 'allowlisted' &&
      sdkItems[0].reason === 'sdk-jsdoc' &&
      sdkItems[1].status === 'disallowed',
    'SDK exported JSDoc is allowlisted while internal JSDoc is disallowed',
  );

  const evalRes = evaluateFiles(
    [
      { relPath: 'apps/mobile/src/new-file.ts', source: '// narrating comment\nexport const x = 1;' },
      { relPath: 'apps/mobile/src/legacy.ts', source: '// one\nexport const y = 2;' },
      { relPath: 'apps/mobile/src/regressed.ts', source: '// one\n// two\nexport const z = 3;' },
    ],
    {
      'apps/mobile/src/legacy.ts': 3,
      'apps/mobile/src/regressed.ts': 1,
    },
  );
  expect(evalRes.budgetExceeded.length === 2, 'New file with comment and regressed legacy file both fail');
  expect(evalRes.budgetExceeded.some((b) => b.file === 'apps/mobile/src/new-file.ts' && b.isNewFile), 'New file flagged with budget 0');
  expect(
    evalRes.ratchetOpportunities.length === 1 &&
      evalRes.ratchetOpportunities[0].file === 'apps/mobile/src/legacy.ts' &&
      evalRes.ratchetOpportunities[0].delta === 2,
    'Lowered legacy file detected as ratchet opportunity',
  );

  const monoRegressions = compareMonotonicBudget(
    { 'apps/mobile/src/a.ts': 5, 'apps/mobile/src/b.ts': 3 },
    { 'apps/mobile/src/a.ts': 6, 'apps/mobile/src/b.ts': 2, 'apps/mobile/src/c.ts': 1 },
  );
  expect(
    monoRegressions.length === 2 &&
      monoRegressions.some((r) => r.file === 'apps/mobile/src/a.ts' && r.baseBudget === 5 && r.currentBudget === 6) &&
      monoRegressions.some((r) => r.file === 'apps/mobile/src/c.ts' && r.isAdded),
    'Monotonic budget comparator detects inflated entries and newly added entries',
  );

  const integrityIssues = validateBudgetIntegrity(
    { 'apps/mobile/src/b.ts': 0, 'apps/mobile/src/a.ts': 2 },
    new Set(['apps/mobile/src/b.ts']),
  );
  expect(
    integrityIssues.length >= 3,
    'Budget integrity check rejects unsorted keys, non-positive counts, and stale deleted files',
  );

  console.log(`validate-comments self-test: ${pass} passed, ${fail} failed`);
  return fail === 0;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printUsage(false);
    process.exit(0);
  }
  if (opts.selfTest) {
    process.exit(selfTest() ? 0 : 1);
  }

  if (opts.ratchet && opts.files.length > 0) {
    usageError('--ratchet must scan the entire repository and cannot be combined with --file');
  }

  let budgetInfo;
  try {
    budgetInfo = loadBudget();
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }

  const allInScopeFiles = collectInScopeFiles(REPO_ROOT);
  const allInScopeSet = new Set(allInScopeFiles);

  let targetRelPaths;
  if (opts.files.length > 0) {
    targetRelPaths = [...new Set(opts.files.map(normalizeRepoPath).filter(Boolean))].filter(
      (p) => isInScopePath(p) && fs.existsSync(path.join(REPO_ROOT, ...p.split('/'))),
    );
  } else {
    targetRelPaths = allInScopeFiles;
  }

  const fileEntries = targetRelPaths.map((relPath) => ({
    relPath,
    source: fs.readFileSync(path.join(REPO_ROOT, ...relPath.split('/')), 'utf8'),
  }));

  const budgetFiles = budgetInfo.data.files ?? {};
  const transitiveCache = opts.inventory ? buildTransitiveProvenanceCache() : null;
  const result = evaluateFiles(fileEntries, budgetFiles, { transitiveCache });

  if (opts.inventory) {
    if (opts.json) {
      console.log(JSON.stringify({ version: 1, budgetExists: budgetInfo.exists, ...result.telemetry }, null, 2));
    } else {
      const t = result.telemetry;
      console.log(`Comment inventory (${t.filesScanned} files scanned):`);
      console.log(
        `  Total: ${t.totalComments} | Allowlisted: ${t.allowlisted} | Disallowed: ${t.disallowed} | Hard-bans: ${t.hardBans}`,
      );
      if (Object.keys(t.allowlistedByReason).length > 0) {
        console.log(`  Allowlisted breakdown: ${JSON.stringify(t.allowlistedByReason)}`);
      }
      console.log('  By directory:');
      for (const [bucket, stats] of Object.entries(t.byBucket).sort(([a], [b]) => a.localeCompare(b))) {
        console.log(
          `    ${bucket.padEnd(34)} files=${String(stats.files).padStart(4)} total=${String(stats.total).padStart(5)} allow=${String(stats.allowlisted).padStart(4)} disallowed=${String(stats.disallowed).padStart(5)} hardBans=${stats.hardBans}`,
        );
      }
    }
    process.exit(0);
  }

  if (opts.ratchet) {
    if (result.hardBans.length > 0) {
      console.error(`validate-comments --ratchet: REFUSED — ${result.hardBans.length} hard-banned comment(s) must be fixed first:`);
      for (const hb of result.hardBans.slice(0, 20)) {
        console.error(`  ${hb.file}:${hb.line} [${hb.code}] ${hb.message}`);
      }
      process.exit(1);
    }

    if (!budgetInfo.exists) {
      const written = writeBudget(result.countsByFile);
      const totalBudget = Object.values(written.files).reduce((s, n) => s + n, 0);
      const fileCount = Object.keys(written.files).length;
      if (opts.json) {
        console.log(JSON.stringify({ version: 1, initialized: true, filesWithBudget: fileCount, totalBudget }, null, 2));
      } else {
        console.log(
          `validate-comments: initialized .agent/comment-budget.json (${fileCount} files, ${totalBudget} disallowed comments)`,
        );
      }
      process.exit(0);
    }

    if (result.budgetExceeded.length > 0) {
      console.error(
        `validate-comments --ratchet: REFUSED — budgets are monotonic and can never increase or add new files (${result.budgetExceeded.length} file(s) exceeded):`,
      );
      for (const b of result.budgetExceeded.slice(0, 20)) {
        console.error(`  ${b.file}: actual=${b.actual} > budget=${b.recordedBudget}${b.isNewFile ? ' (new file — must be 0)' : ''}`);
      }
      process.exit(1);
    }

    const nextMap = {};
    let removedFiles = 0;
    let loweredFiles = 0;
    let loweredComments = 0;

    for (const [file, prevBudget] of Object.entries(budgetFiles)) {
      if (!allInScopeSet.has(file)) {
        removedFiles += 1;
        loweredComments += prevBudget;
        continue;
      }
      const actual = result.countsByFile[file] ?? 0;
      if (actual === 0) {
        removedFiles += 1;
        loweredComments += prevBudget;
      } else if (actual < prevBudget) {
        nextMap[file] = actual;
        loweredFiles += 1;
        loweredComments += prevBudget - actual;
      } else {
        nextMap[file] = prevBudget;
      }
    }

    const written = writeBudget(nextMap);
    const totalBudget = Object.values(written.files).reduce((s, n) => s + n, 0);
    if (opts.json) {
      console.log(
        JSON.stringify(
          {
            version: 1,
            ratcheted: true,
            removedFiles,
            loweredFiles,
            loweredComments,
            remainingFiles: Object.keys(written.files).length,
            remainingBudget: totalBudget,
          },
          null,
          2,
        ),
      );
    } else {
      console.log(
        `validate-comments --ratchet: PASS (lowered ${loweredComments} comments across ${loweredFiles} modified + ${removedFiles} cleaned/removed files; remaining: ${totalBudget} across ${Object.keys(written.files).length} files)`,
      );
    }
    process.exit(0);
  }

  if (!budgetInfo.exists) {
    console.error(
      'validate-comments: FAIL — .agent/comment-budget.json is missing. Run `node scripts/validate-comments.mjs --ratchet` to initialize or restore it.',
    );
    process.exit(1);
  }

  const integrityIssues =
    opts.files.length === 0 ? validateBudgetIntegrity(budgetFiles, allInScopeSet) : [];

  let monotonicError = null;
  let monotonicRegressions = [];
  if (opts.base && opts.files.length === 0) {
    const baseRes = readBudgetAtGitRef(opts.base);
    if (!baseRes.ok) {
      monotonicError = baseRes.error;
    } else if (!baseRes.missingAtBase) {
      monotonicRegressions = compareMonotonicBudget(baseRes.files, budgetFiles);
    }
  }

  const failed =
    result.hardBans.length > 0 ||
    result.budgetExceeded.length > 0 ||
    integrityIssues.length > 0 ||
    Boolean(monotonicError) ||
    monotonicRegressions.length > 0 ||
    (opts.strictRatchet && result.ratchetOpportunities.length > 0);

  if (opts.json) {
    console.log(
      JSON.stringify(
        {
          version: 1,
          ok: !failed,
          strictRatchet: opts.strictRatchet,
          base: opts.base,
          filesScanned: result.telemetry.filesScanned,
          hardBans: result.hardBans,
          budgetExceeded: result.budgetExceeded,
          integrityIssues,
          monotonicError,
          monotonicRegressions,
          ratchetOpportunities: result.ratchetOpportunities,
          telemetry: result.telemetry,
        },
        null,
        2,
      ),
    );
    process.exit(failed ? 1 : 0);
  }

  if (result.hardBans.length > 0) {
    console.error(`\nHard-banned comment escape hatch(es) found (${result.hardBans.length}):`);
    for (const hb of result.hardBans) {
      console.error(`  ${hb.file}:${hb.line} [${hb.code}] ${hb.snippet}`);
      console.error(`    Fix: ${hb.message}`);
    }
  }

  if (result.budgetExceeded.length > 0) {
    console.error(`\nComment budget exceeded (${result.budgetExceeded.length} file(s)):`);
    for (const b of result.budgetExceeded) {
      console.error(
        `  ${b.file}: disallowed=${b.actual}, budget=${b.recordedBudget}${b.isNewFile ? ' (new file must have 0 disallowed comments)' : ''}`,
      );
      for (const fl of b.firstLines) {
        console.error(`    line ${fl.line}: ${fl.snippet}`);
      }
      console.error(`    Fix: ${ACTIONABLE_DISALLOWED_GUIDANCE}`);
    }
  }

  if (integrityIssues.length > 0) {
    console.error(`\nComment budget schema/integrity issue(s) (${integrityIssues.length}):`);
    for (const issue of integrityIssues) {
      console.error(`  - ${issue}`);
    }
  }

  if (monotonicError) {
    console.error(`\nComment budget monotonic base check error: ${monotonicError}`);
  }

  if (monotonicRegressions.length > 0) {
    console.error(
      `\nMonotonic budget violation(s) relative to ${opts.base} (${monotonicRegressions.length} file(s)):`,
    );
    for (const reg of monotonicRegressions) {
      console.error(
        `  ${reg.file}: budget ${reg.baseBudget} -> ${reg.currentBudget}${reg.isAdded ? ' (new entry forbidden)' : ' (budget inflation forbidden)'}`,
      );
    }
    console.error(
      '  Fix: never increase or add entries to .agent/comment-budget.json; remove the disallowed comments instead.',
    );
  }

  if (result.ratchetOpportunities.length > 0) {
    const totalSaved = result.ratchetOpportunities.reduce((s, r) => s + r.delta, 0);
    const label = opts.strictRatchet ? 'FAIL (strict-ratchet)' : 'NOTICE';
    const out = opts.strictRatchet ? console.error : console.log;
    out(
      `validate-comments: ${label} — ${result.ratchetOpportunities.length} file(s) dropped below their recorded comment budget (-${totalSaved} comments). Run \`node scripts/validate-comments.mjs --ratchet\` to permanently lower .agent/comment-budget.json.`,
    );
  }

  if (failed) {
    console.error(
      `\nvalidate-comments: FAIL (${result.hardBans.length} hard-ban(s), ${result.budgetExceeded.length} budget overflow(s), ${integrityIssues.length} integrity issue(s), ${monotonicRegressions.length} monotonic regression(s), ${result.telemetry.filesScanned} file(s) scanned)`,
    );
    process.exit(1);
  }

  console.log(
    `validate-comments: PASS (${result.telemetry.filesScanned} files scanned, ${result.telemetry.disallowed} ratcheted disallowed, ${result.telemetry.allowlisted} allowlisted, 0 hard-bans)`,
  );
  process.exit(0);
}

const isDirectRun =
  Boolean(process.argv[1]) &&
  (process.platform === 'win32'
    ? path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()
    : path.resolve(process.argv[1]) === fileURLToPath(import.meta.url));

if (isDirectRun) {
  main();
}
