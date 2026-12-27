'use strict';

const ACTIONABLE_DISALLOWED_GUIDANCE =
  'Do not explain code or excuse workarounds with comments. Refactor into clear names/types, encode the constraint as a lint rule or test, or use an explicit `// INVARIANT:` / `// SAFETY:` tag (max 3 lines).';

const VALID_ESLINT_LINE_DISABLE_RE =
  /^\s*eslint-disable-(?:next-line|line)\s+([a-zA-Z0-9_@/-]+(?:\s*,\s*[a-zA-Z0-9_@/-]+)*)\s+--\s+\S/;
const ANY_ESLINT_DISABLE_RE = /^\s*eslint-disable(?:-next-line|-line)?(?:\s|$)/;
const FILE_ESLINT_DISABLE_RE = /^\s*eslint-disable(?:\s|$)/;
const VALID_ESLINT_ENABLE_RE =
  /^\s*eslint-enable(?:\s+[a-zA-Z0-9_@/-]+(?:\s*,\s*[a-zA-Z0-9_@/-]+)*)?\s*$/;
const VALID_TS_EXPECT_ERROR_RE = /^\s*@ts-expect-error\s+--\s+\S/;
const ANY_TS_EXPECT_ERROR_RE = /^\s*@ts-expect-error(?:\s|$)/;
const VALID_ISTANBUL_RE = /^\s*istanbul\s+ignore\s+\S[\s\S]*?\s+--\s+\S/;
const ANY_ISTANBUL_RE = /^\s*istanbul\s+ignore\b/;
const TRACKED_TODO_RE =
  /\b(?:TODO|FIXME|HACK|XXX)\s*\((?:#\d+|campaign-\d+|\d{3}[A-Z]?)\)\s*:\s*\S/;
const RAW_TODO_RE = /\b(?:TODO|FIXME|HACK|XXX)\b/;
const TRIPLE_SLASH_REF_RE = /^\/\/\/\s*<reference\s+[^>]+\/>\s*$/;
const GENERATED_BANNER_RE = /@generated\b|\bAUTO-GENERATED\b/;
const GENERATED_FILE_RE = /\.generated\.(?:ts|tsx|js|mjs|cjs)$/;

const UNSUPPRESSIBLE_ESLINT_RULES = new Set([
  'guardrails/no-slop-comments',
  'guardrails/module-boundaries',
  'no-restricted-imports',
  'no-restricted-globals',
  'no-restricted-syntax',
  'no-eval',
  'no-implied-eval',
  'no-new-func',
  'no-debugger',
  'no-console',
  '@typescript-eslint/no-explicit-any',
]);

const MAX_TAG_BLOCK_LINES = 3;
const MIN_TAG_REASON_CHARS = 10;

const COMMENTED_CODE_LINE_PATTERNS = [
  /^(?:import|export)\s+(?:type\s+)?(?:\{[^}]*\}|\*\s+as\s+\w+|\w+)\s+from\s+['"]/,
  /^(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*(?::[^=]+)?=\s*[^`]+;\s*$/,
  /^(?:async\s+)?function\s+[A-Za-z_$][\w$]*\s*\([^)]*\)\s*\{/,
  /^(?:if|for|while|switch)\s*\([^)]+\)\s*\{/,
  /^return\s+[^`;]+;\s*$/,
  /^(?:console\.(?:log|warn|error|debug)|throw\s+new\s+\w+)\s*\(/,
  /^<[A-Z][A-Za-z0-9]*(?:\s+[^>]*)?(?:\/>|>)\s*$/,
];

function normalizedCommentLines(kind, text) {
  if (kind === 'line') {
    return [text.trim()];
  }
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*\*?\s?/, '').trim())
    .filter((line) => line.length > 0);
}

function isCommentedOutCode(kind, raw, text) {
  if (kind === 'block' && raw.startsWith('/**')) {
    return false;
  }
  const lines = normalizedCommentLines(kind, text);
  if (lines.length === 0) return false;
  for (const line of lines) {
    if (COMMENTED_CODE_LINE_PATTERNS.some((re) => re.test(line))) {
      return true;
    }
  }
  if (kind === 'block' && lines.length >= 2) {
    const codeLikeCount = lines.filter(
      (line) =>
        /[;{}]$/.test(line) && !/^(?:Note|Example|Usage|See|Warning)\b/i.test(line),
    ).length;
    if (codeLikeCount >= 2 && codeLikeCount / lines.length >= 0.75) {
      return true;
    }
  }
  return false;
}

function immediatelyPrecedesExport(source, commentEnd) {
  return /^\s*export\b/.test(source.slice(commentEnd));
}

function findUnsuppressibleRule(ruleListText) {
  const rules = ruleListText
    .split(',')
    .map((r) => r.trim())
    .filter(Boolean);
  for (const rule of rules) {
    if (UNSUPPRESSIBLE_ESLINT_RULES.has(rule) || rule.startsWith('guardrails/')) {
      return rule;
    }
  }
  return null;
}

function classifyComments(relPath, source, comments) {
  const normPath = relPath.replaceAll('\\', '/');
  const isSdkSource =
    normPath.startsWith('apps/mobile/src/sdk/') && !/\.(?:test|spec)\./.test(normPath);

  const results = [];
  let prevTagContinuation = null;

  for (const comment of comments) {
    if (comment.kind === 'shebang') {
      prevTagContinuation = null;
      results.push({ comment, status: 'allowlisted', reason: 'shebang' });
      continue;
    }

    const body = comment.text;
    const trimmed = body.trim();
    const lines = normalizedCommentLines(comment.kind, body);
    const head = lines[0] ?? '';

    // INVARIANT: Hard-banned escape hatches run before allowlist checks so no tag can smuggle them.
    if (/@ts-ignore\b/.test(body)) {
      prevTagContinuation = null;
      results.push({
        comment,
        status: 'hard-ban',
        code: 'ts-ignore',
        message:
          'Never use `@ts-ignore` to silence TypeScript. Fix the underlying type, narrow the value, or use `// @ts-expect-error -- <reason>` if genuinely unavoidable.',
      });
      continue;
    }

    if (/@ts-nocheck\b/.test(body)) {
      prevTagContinuation = null;
      results.push({
        comment,
        status: 'hard-ban',
        code: 'ts-nocheck',
        message:
          'Never use `@ts-nocheck`. Fix the file type errors directly instead of disabling TypeScript.',
      });
      continue;
    }

    if (ANY_ESLINT_DISABLE_RE.test(trimmed)) {
      prevTagContinuation = null;
      if (FILE_ESLINT_DISABLE_RE.test(trimmed)) {
        results.push({
          comment,
          status: 'hard-ban',
          code: 'eslint-disable-file',
          message:
            'File- or block-wide `eslint-disable` is forbidden. Fix the underlying lint issue, or use a line-scoped directive with a reason: `// eslint-disable-next-line <rule> -- <reason>`.',
        });
        continue;
      }
      const validMatch = VALID_ESLINT_LINE_DISABLE_RE.exec(trimmed);
      if (!validMatch) {
        results.push({
          comment,
          status: 'hard-ban',
          code: 'eslint-disable',
          message:
            'Unscoped or unreasoned `eslint-disable`. Fix the underlying lint issue, or scope to an exact rule with a reason: `// eslint-disable-next-line <rule> -- <reason>`.',
        });
        continue;
      }
      const blockedRule = findUnsuppressibleRule(validMatch[1]);
      if (blockedRule) {
        results.push({
          comment,
          status: 'hard-ban',
          code: 'eslint-disable-guardrail',
          message:
            `Suppressing guardrail/architecture rule \`${blockedRule}\` is forbidden. Fix the root cause instead of silencing the guardrail.`,
        });
        continue;
      }
      results.push({ comment, status: 'allowlisted', reason: 'directive' });
      continue;
    }

    if (VALID_ESLINT_ENABLE_RE.test(trimmed)) {
      prevTagContinuation = null;
      results.push({
        comment,
        status: 'hard-ban',
        code: 'eslint-disable-file',
        message:
          'Block-scoped `eslint-enable` implies a forbidden block-wide `eslint-disable`. Remove it and fix the lint issue or use a line-scoped directive.',
      });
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

    const tagMatch = /^(INVARIANT|SAFETY):\s*(.*)$/.exec(head);
    if (tagMatch) {
      const tagKind = tagMatch[1].toLowerCase();
      const restText = [tagMatch[2], ...lines.slice(1)].join(' ').replace(/\s+/g, ' ').trim();
      if (restText.length < MIN_TAG_REASON_CHARS) {
        prevTagContinuation = null;
        results.push({
          comment,
          status: 'disallowed',
          message:
            `\`${tagMatch[1]}:\` tags must state the concrete invariant or safety constraint (at least ${MIN_TAG_REASON_CHARS} characters), not a stub.`,
        });
        continue;
      }
      if (comment.kind === 'block' && lines.length > MAX_TAG_BLOCK_LINES) {
        prevTagContinuation = null;
        results.push({
          comment,
          status: 'disallowed',
          message:
            `\`${tagMatch[1]}:\` block comments are capped at ${MAX_TAG_BLOCK_LINES} lines so prose cannot accumulate under an allowlisted tag. Distill to the core constraint.`,
        });
        continue;
      }
      prevTagContinuation =
        comment.kind === 'line' && !comment.hasCodeBeforeOnLine
          ? { kind: tagKind, line: comment.line, column: comment.column, count: 1 }
          : null;
      results.push({ comment, status: 'allowlisted', reason: tagKind });
      continue;
    }

    if (
      prevTagContinuation &&
      comment.kind === 'line' &&
      !comment.hasCodeBeforeOnLine &&
      comment.line === prevTagContinuation.line + 1 &&
      comment.column === prevTagContinuation.column
    ) {
      if (prevTagContinuation.count < MAX_TAG_BLOCK_LINES) {
        prevTagContinuation = {
          ...prevTagContinuation,
          line: comment.line,
          count: prevTagContinuation.count + 1,
        };
        results.push({ comment, status: 'allowlisted', reason: prevTagContinuation.kind });
        continue;
      }
      prevTagContinuation = null;
      results.push({
        comment,
        status: 'disallowed',
        message:
          `\`// INVARIANT:\` / \`// SAFETY:\` blocks are capped at ${MAX_TAG_BLOCK_LINES} consecutive lines so prose cannot accumulate under an allowlisted tag. Distill to the core constraint.`,
      });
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

    if (isCommentedOutCode(comment.kind, comment.raw, body)) {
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

module.exports = {
  ACTIONABLE_DISALLOWED_GUIDANCE,
  GENERATED_FILE_RE,
  MAX_TAG_BLOCK_LINES,
  MIN_TAG_REASON_CHARS,
  UNSUPPRESSIBLE_ESLINT_RULES,
  classifyComments,
};
