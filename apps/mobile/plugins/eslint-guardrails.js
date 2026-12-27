const fs = require("node:fs");
const path = require("node:path");

const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");
const BUDGET_PATH = path.join(REPO_ROOT, ".agent", "comment-budget.json");

const VALID_ESLINT_DISABLE_RE =
  /^\s*eslint-disable(?:-next-line|-line)?\s+([a-zA-Z0-9_@/-]+(?:\s*,\s*[a-zA-Z0-9_@/-]+)*)\s+--\s+\S/;
const ANY_ESLINT_DISABLE_RE = /^\s*eslint-disable(?:-next-line|-line)?(?:\s|$)/;
const VALID_ESLINT_ENABLE_RE =
  /^\s*eslint-enable(?:\s+[a-zA-Z0-9_@/-]+(?:\s*,\s*[a-zA-Z0-9_@/-]+)*)?\s*$/;
const VALID_TS_EXPECT_ERROR_RE = /^\s*@ts-expect-error\s+--\s+\S/;
const ANY_TS_EXPECT_ERROR_RE = /^\s*@ts-expect-error(?:\s|$)/;
const VALID_ISTANBUL_RE = /^\s*istanbul\s+ignore\s+\S[\s\S]*?\s+--\s+\S/;
const ANY_ISTANBUL_RE = /^\s*istanbul\s+ignore\b/;
const TRACKED_TODO_RE =
  /\b(?:TODO|FIXME|HACK|XXX)\s*\((?:#\d+|campaign-\d+|\d{3}[A-Z]?)\)\s*:\s*\S/;
const RAW_TODO_RE = /\b(?:TODO|FIXME|HACK|XXX)\b/;
const TRIPLE_SLASH_REF_RE = /^\/\s*<reference\s+[^>]+\/>\s*$/;
const GENERATED_BANNER_RE = /@generated\b|\bAUTO-GENERATED\b/;
const GENERATED_FILE_RE = /\.generated\.(?:ts|tsx|js|mjs|cjs)$/;

const COMMENTED_CODE_LINE_PATTERNS = [
  /^(?:import|export)\s+(?:type\s+)?(?:\{[^}]*\}|\*\s+as\s+\w+|\w+)\s+from\s+['"]/,
  /^(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*(?::[^=]+)?=\s*[^`]+;\s*$/,
  /^(?:async\s+)?function\s+[A-Za-z_$][\w$]*\s*\([^)]*\)\s*\{/,
  /^(?:if|for|while|switch)\s*\([^)]+\)\s*\{/,
  /^return\s+[^`;]+;\s*$/,
  /^(?:console\.(?:log|warn|error|debug)|throw\s+new\s+\w+)\s*\(/,
  /^<[A-Z][A-Za-z0-9]*(?:\s+[^>]*)?(?:\/>|>)\s*$/,
];

const DISALLOWED_MESSAGE =
  "Do not explain code or excuse workarounds with comments. Refactor into clear names/types, encode the constraint as a lint rule or test, or use an explicit `// INVARIANT:` / `// SAFETY:` tag.";

let cachedBudget = null;
let cachedBudgetMtimeMs = -1;

function loadBudgetFiles() {
  try {
    const stat = fs.statSync(BUDGET_PATH);
    if (cachedBudget && stat.mtimeMs === cachedBudgetMtimeMs) {
      return cachedBudget;
    }
    const parsed = JSON.parse(fs.readFileSync(BUDGET_PATH, "utf8"));
    cachedBudget = parsed && typeof parsed.files === "object" ? parsed.files : {};
    cachedBudgetMtimeMs = stat.mtimeMs;
    return cachedBudget;
  } catch {
    return {};
  }
}

function toRepoRelPosix(filename) {
  if (!filename || filename === "<input>") return "";
  const abs = path.isAbsolute(filename) ? filename : path.resolve(filename);
  return path.relative(REPO_ROOT, abs).replaceAll("\\", "/");
}

function normalizedLines(comment) {
  if (comment.type === "Line") {
    return [comment.value.trim()];
  }
  return comment.value
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*\*?\s?/, "").trim())
    .filter((line) => line.length > 0);
}

function isCommentedOutCode(comment, rawText) {
  if (comment.type === "Block" && rawText.startsWith("/**")) {
    return false;
  }
  const lines = normalizedLines(comment);
  if (lines.length === 0) return false;
  for (const line of lines) {
    if (COMMENTED_CODE_LINE_PATTERNS.some((re) => re.test(line))) {
      return true;
    }
  }
  if (comment.type === "Block" && lines.length >= 2) {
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

function immediatelyPrecedesExport(text, commentEnd) {
  return /^\s*export\b/.test(text.slice(commentEnd));
}

const noSlopCommentsRule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Ban escape-hatch comments and enforce the allowlist-only comment policy.",
    },
    schema: [],
  },
  create(context) {
    return {
      Program() {
        const relPath = toRepoRelPosix(context.filename);
        if (GENERATED_FILE_RE.test(relPath)) return;

        const sourceCode = context.sourceCode;
        const fullText = sourceCode.getText();
        const comments = sourceCode.getAllComments();
        const isSdkSource =
          relPath.startsWith("apps/mobile/src/sdk/") &&
          !/\.(?:test|spec)\./.test(relPath);
        const budgetFiles = loadBudgetFiles();
        const recordedBudget = Object.prototype.hasOwnProperty.call(
          budgetFiles,
          relPath,
        )
          ? budgetFiles[relPath]
          : 0;

        const disallowedNodes = [];
        let prevTagContinuation = null;

        for (const comment of comments) {
          if (comment.type === "Shebang") {
            prevTagContinuation = null;
            continue;
          }

          const rawText = fullText.slice(comment.range[0], comment.range[1]);
          const body = comment.value;
          const trimmed = body.trim();
          const lines = normalizedLines(comment);
          const head = lines[0] ?? "";
          const lineNum = comment.loc.start.line;
          const colNum = comment.loc.start.column;
          const linePrefix = (sourceCode.lines[lineNum - 1] ?? "").slice(0, colNum);
          const hasCodeBeforeOnLine = /\S/.test(linePrefix);

          // INVARIANT: Hard-banned escape hatches run before allowlist checks so no tag can smuggle them.
          if (/@ts-ignore\b/.test(body)) {
            prevTagContinuation = null;
            context.report({
              loc: comment.loc,
              message:
                "Never use `@ts-ignore` to silence TypeScript. Fix the underlying type, narrow the value, or use `// @ts-expect-error -- <reason>` if genuinely unavoidable.",
            });
            continue;
          }

          if (/@ts-nocheck\b/.test(body)) {
            prevTagContinuation = null;
            context.report({
              loc: comment.loc,
              message:
                "Never use `@ts-nocheck`. Fix the file's type errors directly instead of disabling TypeScript.",
            });
            continue;
          }

          if (ANY_ESLINT_DISABLE_RE.test(trimmed)) {
            prevTagContinuation = null;
            if (!VALID_ESLINT_DISABLE_RE.test(trimmed)) {
              context.report({
                loc: comment.loc,
                message:
                  "Never use an unscoped or unreasoned `eslint-disable`. Fix the root cause, or scope it to an exact rule with a reason: `// eslint-disable-next-line <rule> -- <reason>`.",
              });
            }
            continue;
          }

          if (VALID_ESLINT_ENABLE_RE.test(trimmed)) {
            prevTagContinuation = null;
            continue;
          }

          if (ANY_TS_EXPECT_ERROR_RE.test(trimmed)) {
            prevTagContinuation = null;
            if (!VALID_TS_EXPECT_ERROR_RE.test(trimmed)) {
              context.report({
                loc: comment.loc,
                message:
                  "`@ts-expect-error` requires an explicit reason (`// @ts-expect-error -- <reason>`). Prefer fixing the underlying type instead.",
              });
            }
            continue;
          }

          if (ANY_ISTANBUL_RE.test(trimmed)) {
            prevTagContinuation = null;
            if (!VALID_ISTANBUL_RE.test(trimmed)) {
              disallowedNodes.push(comment);
            }
            continue;
          }

          if (RAW_TODO_RE.test(body) && !TRACKED_TODO_RE.test(body)) {
            prevTagContinuation = null;
            context.report({
              loc: comment.loc,
              message:
                "Do not leave untracked `TODO`/`FIXME`/`HACK`/`XXX` comments. Fix now, delete stale notes, or cite a tracked issue/campaign ID (`TODO(campaign-NNN): <why>`).",
            });
            continue;
          }

          if (comment.type === "Line" && TRIPLE_SLASH_REF_RE.test(body)) {
            prevTagContinuation = null;
            continue;
          }

          if (GENERATED_BANNER_RE.test(body)) {
            prevTagContinuation = null;
            continue;
          }

          if (/^INVARIANT:\s*\S/.test(head)) {
            prevTagContinuation =
              comment.type === "Line" && !hasCodeBeforeOnLine
                ? { line: lineNum, column: colNum }
                : null;
            continue;
          }

          if (/^SAFETY:\s*\S/.test(head)) {
            prevTagContinuation =
              comment.type === "Line" && !hasCodeBeforeOnLine
                ? { line: lineNum, column: colNum }
                : null;
            continue;
          }

          if (
            prevTagContinuation &&
            comment.type === "Line" &&
            !hasCodeBeforeOnLine &&
            lineNum === prevTagContinuation.line + 1 &&
            colNum === prevTagContinuation.column
          ) {
            prevTagContinuation = { line: lineNum, column: colNum };
            continue;
          }

          prevTagContinuation = null;

          if (
            isSdkSource &&
            comment.type === "Block" &&
            rawText.startsWith("/**") &&
            immediatelyPrecedesExport(fullText, comment.range[1])
          ) {
            continue;
          }

          if (isCommentedOutCode(comment, rawText)) {
            context.report({
              loc: comment.loc,
              message:
                "Do not leave commented-out code; Git preserves history. Delete the dead code block.",
            });
            continue;
          }

          disallowedNodes.push(comment);
        }

        if (disallowedNodes.length > recordedBudget) {
          const excess = disallowedNodes.slice(recordedBudget);
          for (const comment of excess) {
            context.report({
              loc: comment.loc,
              message: DISALLOWED_MESSAGE,
            });
          }
        }
      },
    };
  },
};

module.exports = {
  rules: {
    "no-slop-comments": noSlopCommentsRule,
  },
};
