#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BUDGET_PATH = path.join(REPO_ROOT, '.agent', 'comment-budget.json');

const SCAN_ROOTS = [
  { dir: 'apps/mobile/src', exts: new Set(['.ts', '.tsx']) },
  { dir: 'apps/mobile/tests', exts: new Set(['.ts', '.tsx']) },
  { dir: 'scripts', exts: new Set(['.mjs', '.js', '.cjs']) },
];

const IGNORED_DIRS = new Set(['node_modules', 'dist', '.expo', '.git', 'build', 'android', 'ios']);
const GENERATED_FILE_RE = /\.generated\.(?:ts|tsx|js|mjs|cjs)$/;

const ACTIONABLE_DISALLOWED_GUIDANCE =
  'Do not explain code or excuse workarounds with comments. Refactor into clear names/types, encode the constraint as a lint rule or test, or use an explicit `// INVARIANT:` / `// SAFETY:` tag.';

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

const VALID_ESLINT_DISABLE_RE =
  /^\s*eslint-disable(?:-next-line|-line)?\s+([a-zA-Z0-9_@/-]+(?:\s*,\s*[a-zA-Z0-9_@/-]+)*)\s+--\s+\S/;
const ANY_ESLINT_DISABLE_RE = /^\s*eslint-disable(?:-next-line|-line)?(?:\s|$)/;
const VALID_ESLINT_ENABLE_RE = /^\s*eslint-enable(?:\s+[a-zA-Z0-9_@/-]+(?:\s*,\s*[a-zA-Z0-9_@/-]+)*)?\s*$/;
const VALID_TS_EXPECT_ERROR_RE = /^\s*@ts-expect-error\s+--\s+\S/;
const ANY_TS_EXPECT_ERROR_RE = /^\s*@ts-expect-error(?:\s|$)/;
const VALID_ISTANBUL_RE = /^\s*istanbul\s+ignore\s+\S[\s\S]*?\s+--\s+\S/;
const ANY_ISTANBUL_RE = /^\s*istanbul\s+ignore\b/;
const TRACKED_TODO_RE = /\b(?:TODO|FIXME|HACK|XXX)\s*\((?:#\d+|campaign-\d+|\d{3}[A-Z]?)\)\s*:\s*\S/;
const RAW_TODO_RE = /\b(?:TODO|FIXME|HACK|XXX)\b/;
const TRIPLE_SLASH_REF_RE = /^\/\/\/\s*<reference\s+[^>]+\/>\s*$/;
const GENERATED_BANNER_RE = /@generated\b|\bAUTO-GENERATED\b/;

const COMMENTED_CODE_LINE_PATTERNS = [
  /^(?:import|export)\s+(?:type\s+)?(?:\{[^}]*\}|\*\s+as\s+\w+|\w+)\s+from\s+['"]/,
  /^(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*(?::[^=]+)?=\s*[^`]+;\s*$/,
  /^(?:async\s+)?function\s+[A-Za-z_$][\w$]*\s*\([^)]*\)\s*\{/,
  /^(?:if|for|while|switch)\s*\([^)]+\)\s*\{/,
  /^return\s+[^`;]+;\s*$/,
  /^(?:console\.(?:log|warn|error|debug)|throw\s+new\s+\w+)\s*\(/,
  /^<[A-Z][A-Za-z0-9]*(?:\s+[^>]*)?(?:\/>|>)\s*$/,
];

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

function normalizedCommentLines(comment) {
  if (comment.kind === 'line') {
    return [comment.text.trim()];
  }
  return comment.text
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*\*?\s?/, '').trim())
    .filter((l) => l.length > 0);
}

function isCommentedOutCode(comment) {
  if (comment.kind === 'block' && comment.raw.startsWith('/**')) {
    return false;
  }
  const lines = normalizedCommentLines(comment);
  if (lines.length === 0) return false;
  for (const line of lines) {
    if (COMMENTED_CODE_LINE_PATTERNS.some((re) => re.test(line))) {
      return true;
    }
  }
  if (comment.kind === 'block' && lines.length >= 2) {
    const codeLikeCount = lines.filter((l) =>
      /[;{}]$/.test(l) && !/^(?:Note|Example|Usage|See|Warning)\b/i.test(l),
    ).length;
    if (codeLikeCount >= 2 && codeLikeCount / lines.length >= 0.75) {
      return true;
    }
  }
  return false;
}

function immediatelyPrecedesExport(source, commentEnd) {
  const rest = source.slice(commentEnd);
  const match = /^\s*(export\b)/.exec(rest);
  return Boolean(match);
}

function firstNonEmptyLine(comment) {
  const lines = normalizedCommentLines(comment);
  return lines[0] ?? '';
}

export function classifyFileComments(relPath, source) {
  const normPath = toPosix(relPath);
  const isTsx = normPath.endsWith('.tsx');
  const isSdkSource =
    normPath.startsWith('apps/mobile/src/sdk/') && !/\.(?:test|spec)\./.test(normPath);
  const rawComments = extractComments(source, { isTsx });

  const results = [];
  let prevTagContinuation = null;

  for (const comment of rawComments) {
    if (comment.kind === 'shebang') {
      prevTagContinuation = null;
      results.push({ comment, status: 'allowlisted', reason: 'shebang' });
      continue;
    }

    const body = comment.text;
    const trimmed = body.trim();
    const head = firstNonEmptyLine(comment);

    // INVARIANT: Hard-banned escape hatches run before allowlist checks so no tag can smuggle them.
    if (/@ts-ignore\b/.test(body)) {
      prevTagContinuation = null;
      results.push({
        comment,
        status: 'hard-ban',
        code: 'ts-ignore',
        message:
          'Banned `@ts-ignore`. Fix the underlying type error or, if genuinely unavoidable, use `// @ts-expect-error -- <reason>`.',
      });
      continue;
    }

    if (/@ts-nocheck\b/.test(body)) {
      prevTagContinuation = null;
      results.push({
        comment,
        status: 'hard-ban',
        code: 'ts-nocheck',
        message: 'Banned `@ts-nocheck`. Fix the file type errors instead of disabling TypeScript.',
      });
      continue;
    }

    if (ANY_ESLINT_DISABLE_RE.test(trimmed)) {
      prevTagContinuation = null;
      if (VALID_ESLINT_DISABLE_RE.test(trimmed)) {
        results.push({ comment, status: 'allowlisted', reason: 'directive' });
      } else {
        results.push({
          comment,
          status: 'hard-ban',
          code: 'eslint-disable',
          message:
            'Unscoped or unreasoned `eslint-disable`. Fix the underlying lint issue, or scope to an exact rule with a reason: `// eslint-disable-next-line <rule> -- <reason>`.',
        });
      }
      continue;
    }

    if (VALID_ESLINT_ENABLE_RE.test(trimmed)) {
      prevTagContinuation = null;
      results.push({ comment, status: 'allowlisted', reason: 'directive' });
      continue;
    }

    if (ANY_TS_EXPECT_ERROR_RE.test(trimmed)) {
      prevTagContinuation = null;
      if (VALID_TS_EXPECT_ERROR_RE.test(trimmed)) {
        results.push({ comment, status: 'allowlisted', reason: 'directive' });
      } else {
        results.push({
          comment,
          status: 'hard-ban',
          code: 'ts-expect-error',
          message:
            'Unreasoned `@ts-expect-error`. Fix the type or provide a concrete reason: `// @ts-expect-error -- <reason>`.',
        });
      }
      continue;
    }

    if (ANY_ISTANBUL_RE.test(trimmed)) {
      prevTagContinuation = null;
      if (VALID_ISTANBUL_RE.test(trimmed)) {
        results.push({ comment, status: 'allowlisted', reason: 'directive' });
      } else {
        results.push({
          comment,
          status: 'disallowed',
          message:
            'Unreasoned `istanbul ignore` is disallowed. Provide an explicit reason: `/* istanbul ignore next -- <reason> */`.',
        });
      }
      continue;
    }

    if (RAW_TODO_RE.test(body) && !TRACKED_TODO_RE.test(body)) {
      prevTagContinuation = null;
      results.push({
        comment,
        status: 'hard-ban',
        code: 'todo-escape',
        message:
          'Raw `TODO`/`FIXME`/`HACK`/`XXX` escape hatch is forbidden. Resolve it now, delete stale prose, or reference a tracked issue/campaign ID (`TODO(campaign-NNN): <why>`).',
      });
      continue;
    }

    if (comment.kind === 'line' && TRIPLE_SLASH_REF_RE.test(comment.raw.trim())) {
      prevTagContinuation = null;
      results.push({ comment, status: 'allowlisted', reason: 'directive' });
      continue;
    }

    if (GENERATED_BANNER_RE.test(body)) {
      prevTagContinuation = null;
      results.push({ comment, status: 'allowlisted', reason: 'generated' });
      continue;
    }

    if (/^INVARIANT:\s*\S/.test(head)) {
      prevTagContinuation =
        comment.kind === 'line' && !comment.hasCodeBeforeOnLine
          ? { kind: 'invariant', line: comment.line, column: comment.column }
          : null;
      results.push({ comment, status: 'allowlisted', reason: 'invariant' });
      continue;
    }

    if (/^SAFETY:\s*\S/.test(head)) {
      prevTagContinuation =
        comment.kind === 'line' && !comment.hasCodeBeforeOnLine
          ? { kind: 'safety', line: comment.line, column: comment.column }
          : null;
      results.push({ comment, status: 'allowlisted', reason: 'safety' });
      continue;
    }

    if (
      prevTagContinuation &&
      comment.kind === 'line' &&
      !comment.hasCodeBeforeOnLine &&
      comment.line === prevTagContinuation.line + 1 &&
      comment.column === prevTagContinuation.column
    ) {
      prevTagContinuation = { ...prevTagContinuation, line: comment.line };
      results.push({ comment, status: 'allowlisted', reason: prevTagContinuation.kind });
      continue;
    }

    prevTagContinuation = null;

    if (
      isSdkSource &&
      comment.kind === 'block' &&
      comment.raw.startsWith('/**') &&
      immediatelyPrecedesExport(source, comment.end)
    ) {
      results.push({ comment, status: 'allowlisted', reason: 'sdk-jsdoc' });
      continue;
    }

    if (isCommentedOutCode(comment)) {
      results.push({
        comment,
        status: 'hard-ban',
        code: 'commented-code',
        message:
          'Commented-out code is forbidden (Git preserves history). Delete dead code instead of commenting it out.',
      });
      continue;
    }

    results.push({
      comment,
      status: 'disallowed',
      message: ACTIONABLE_DISALLOWED_GUIDANCE,
    });
  }

  return results;
}

function isInScopePath(relPath) {
  const norm = toPosix(relPath);
  if (GENERATED_FILE_RE.test(norm)) return false;
  for (const seg of norm.split('/')) {
    if (IGNORED_DIRS.has(seg)) return false;
  }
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

function isProvenanceProtectedGameFile(relPath) {
  const m = /^apps\/mobile\/src\/games\/[^/]+\/(.+)$/.exec(relPath);
  if (!m) return false;
  return CHALLENGE_IDENTITY_REL_RE.test(m[1]);
}

function bucketForPath(relPath) {
  if (relPath.startsWith('apps/mobile/src/games/')) {
    return isProvenanceProtectedGameFile(relPath)
      ? 'src/games (provenance-protected)'
      : 'src/games (non-provenance)';
  }
  if (relPath.startsWith('apps/mobile/src/brio/')) return 'src/brio';
  if (relPath.startsWith('apps/mobile/src/components/')) return 'src/components';
  if (relPath.startsWith('apps/mobile/src/app/')) return 'src/app';
  if (relPath.startsWith('apps/mobile/src/sdk/')) return 'src/sdk';
  if (relPath.startsWith('apps/mobile/src/')) return 'src/other';
  if (relPath.startsWith('apps/mobile/tests/')) return 'tests';
  if (relPath.startsWith('scripts/')) return 'scripts';
  return 'other';
}

export function evaluateFiles(fileEntries, budgetFiles) {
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
    const bucket = bucketForPath(relPath);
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
  node scripts/validate-comments.mjs [--check] [--json]
  node scripts/validate-comments.mjs --strict-ratchet [--json]
  node scripts/validate-comments.mjs --ratchet [--json]
  node scripts/validate-comments.mjs --inventory [--json]
  node scripts/validate-comments.mjs --file <path> [--file <path>...] [--json]
  node scripts/validate-comments.mjs --self-test
  node scripts/validate-comments.mjs --help`;
  if (toError) {
    console.error(`Usage:\n  node scripts/validate-comments.mjs [--check] [--strict-ratchet] [--ratchet] [--inventory] [--file <path>] [--json] [--self-test] [--help]`);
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
    else if (a === '--file') {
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
    '// @' + 'ts-expect-error',
    '// ' + 'TO' + 'DO: fix later',
    '// const dead = 123;',
  ].join('\n');
  const hardBanItems = classifyFileComments('apps/mobile/src/foo.ts', hardBanSrc);
  expect(
    hardBanItems.length === 6 && hardBanItems.every((x) => x.status === 'hard-ban'),
    'All 6 hard-ban escape hatches fail unconditionally',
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

  let targetRelPaths;
  if (opts.files.length > 0) {
    targetRelPaths = [...new Set(opts.files.map(normalizeRepoPath).filter(Boolean))].filter(
      (p) => isInScopePath(p) && fs.existsSync(path.join(REPO_ROOT, ...p.split('/'))),
    );
  } else {
    targetRelPaths = collectInScopeFiles(REPO_ROOT);
  }

  const fileEntries = targetRelPaths.map((relPath) => ({
    relPath,
    source: fs.readFileSync(path.join(REPO_ROOT, ...relPath.split('/')), 'utf8'),
  }));

  const budgetFiles = budgetInfo.data.files ?? {};
  const result = evaluateFiles(fileEntries, budgetFiles);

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
    const presentSet = new Set(targetRelPaths);

    for (const [file, prevBudget] of Object.entries(budgetFiles)) {
      if (!presentSet.has(file)) {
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

  const deletedStaleBudgetEntries =
    opts.files.length === 0
      ? Object.keys(budgetFiles).filter((f) => !targetRelPaths.includes(f))
      : [];

  const failed =
    result.hardBans.length > 0 ||
    result.budgetExceeded.length > 0 ||
    (opts.strictRatchet && (result.ratchetOpportunities.length > 0 || deletedStaleBudgetEntries.length > 0));

  if (opts.json) {
    console.log(
      JSON.stringify(
        {
          version: 1,
          ok: !failed,
          strictRatchet: opts.strictRatchet,
          filesScanned: result.telemetry.filesScanned,
          hardBans: result.hardBans,
          budgetExceeded: result.budgetExceeded,
          ratchetOpportunities: result.ratchetOpportunities,
          deletedStaleBudgetEntries,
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

  if (result.ratchetOpportunities.length > 0 || deletedStaleBudgetEntries.length > 0) {
    const totalSaved =
      result.ratchetOpportunities.reduce((s, r) => s + r.delta, 0) +
      deletedStaleBudgetEntries.reduce((s, f) => s + (budgetFiles[f] ?? 0), 0);
    const label = opts.strictRatchet ? 'FAIL (strict-ratchet)' : 'NOTICE';
    const out = opts.strictRatchet ? console.error : console.log;
    out(
      `validate-comments: ${label} — ${result.ratchetOpportunities.length + deletedStaleBudgetEntries.length} file(s) dropped below their recorded comment budget (-${totalSaved} comments). Run \`node scripts/validate-comments.mjs --ratchet\` to permanently lower .agent/comment-budget.json.`,
    );
  }

  if (failed) {
    console.error(
      `\nvalidate-comments: FAIL (${result.hardBans.length} hard-ban(s), ${result.budgetExceeded.length} budget overflow(s), ${result.telemetry.filesScanned} file(s) scanned)`,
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
