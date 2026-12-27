const fs = require("node:fs");
const path = require("node:path");
const {
  ACTIONABLE_DISALLOWED_GUIDANCE,
  GENERATED_FILE_RE,
  classifyComments,
} = require("../../../scripts/comment-policy.cjs");

const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");
const BUDGET_PATH = path.join(REPO_ROOT, ".agent", "comment-budget.json");

const PURE_GAME_LOGIC_RE =
  /^apps\/mobile\/src\/games\/[^/]+\/(?:engine|generator|difficulty|scoring|reducer)\.ts$/;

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

function toPolicyComments(sourceCode, fullText) {
  return sourceCode.getAllComments().map((comment) => {
    const raw = fullText.slice(comment.range[0], comment.range[1]);
    const lineNum = comment.loc.start.line;
    const colNum = comment.loc.start.column;
    const linePrefix = (sourceCode.lines[lineNum - 1] ?? "").slice(0, colNum);
    const kind =
      comment.type === "Shebang"
        ? "shebang"
        : comment.type === "Line"
          ? "line"
          : "block";
    return {
      kind,
      raw,
      text: comment.value,
      start: comment.range[0],
      end: comment.range[1],
      line: lineNum,
      column: colNum,
      hasCodeBeforeOnLine: /\S/.test(linePrefix),
      node: comment,
    };
  });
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
        const policyComments = toPolicyComments(sourceCode, fullText);
        const classified = classifyComments(relPath, fullText, policyComments);

        const budgetFiles = loadBudgetFiles();
        const recordedBudget = Object.prototype.hasOwnProperty.call(
          budgetFiles,
          relPath,
        )
          ? budgetFiles[relPath]
          : 0;

        const disallowedItems = [];
        for (const item of classified) {
          if (item.status === "hard-ban") {
            context.report({
              loc: item.comment.node.loc,
              message: item.message,
            });
          } else if (item.status === "disallowed") {
            disallowedItems.push(item);
          }
        }

        if (disallowedItems.length > recordedBudget) {
          const excess = disallowedItems.slice(recordedBudget);
          for (const item of excess) {
            context.report({
              loc: item.comment.node.loc,
              message: item.message || ACTIONABLE_DISALLOWED_GUIDANCE,
            });
          }
        }
      },
    };
  },
};

function checkRelativeBoundary(context, node, sourceValue, relPath) {
  if (typeof sourceValue !== "string" || !sourceValue.startsWith(".")) {
    return;
  }
  const resolved = path.posix.normalize(
    path.posix.join(path.posix.dirname(relPath), sourceValue),
  );

  if (relPath.startsWith("apps/mobile/src/sdk/")) {
    if (!resolved.startsWith("apps/mobile/src/sdk/")) {
      context.report({
        node,
        message:
          `SDK purity (Constitution §11): relative import \`${sourceValue}\` escapes \`src/sdk/\` (resolves to \`${resolved}\`). Inject dependencies via typed interfaces instead.`,
      });
    }
    return;
  }

  const gameMatch = /^apps\/mobile\/src\/games\/([^/]+)\//.exec(relPath);
  if (!gameMatch) return;
  const ownGameId = gameMatch[1];

  const targetGameMatch = /^apps\/mobile\/src\/games\/([^/]+)(?:\/|$)/.exec(
    resolved,
  );
  if (targetGameMatch && targetGameMatch[1] !== ownGameId) {
    context.report({
      node,
      message:
        `Game module isolation (Constitution §11): relative import \`${sourceValue}\` crosses into another game module (\`${targetGameMatch[1]}\`). Move shared helpers into \`@/sdk\`.`,
    });
    return;
  }

  if (
    resolved === "apps/mobile/src/registry" ||
    resolved.startsWith("apps/mobile/src/registry/")
  ) {
    context.report({
      node,
      message:
        `Game module isolation (Constitution §11): games must not import registry modules via relative path \`${sourceValue}\`. Plug into \`@/sdk\` instead.`,
    });
    return;
  }

  if (PURE_GAME_LOGIC_RE.test(relPath)) {
    for (const forbidden of [
      "apps/mobile/src/db",
      "apps/mobile/src/brio",
      "apps/mobile/src/app",
    ]) {
      if (resolved === forbidden || resolved.startsWith(`${forbidden}/`)) {
        context.report({
          node,
          message:
            `Pure game logic boundary: relative import \`${sourceValue}\` reaches into \`${forbidden}\`. Keep UI in \`screen.tsx\` and persistence in \`session.ts\` / \`studio-persist.ts\`.`,
        });
        return;
      }
    }
  }
}

const moduleBoundariesRule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Prevent relative-path imports from bypassing SDK purity and game-module isolation boundaries.",
    },
    schema: [],
  },
  create(context) {
    const relPath = toRepoRelPosix(context.filename);
    if (
      !relPath.startsWith("apps/mobile/src/sdk/") &&
      !relPath.startsWith("apps/mobile/src/games/")
    ) {
      return {};
    }
    return {
      ImportDeclaration(node) {
        checkRelativeBoundary(context, node, node.source?.value, relPath);
      },
      ExportNamedDeclaration(node) {
        if (node.source) {
          checkRelativeBoundary(context, node, node.source.value, relPath);
        }
      },
      ExportAllDeclaration(node) {
        checkRelativeBoundary(context, node, node.source?.value, relPath);
      },
      ImportExpression(node) {
        if (node.source && node.source.type === "Literal") {
          checkRelativeBoundary(context, node, node.source.value, relPath);
        }
      },
    };
  },
};

module.exports = {
  rules: {
    "no-slop-comments": noSlopCommentsRule,
    "module-boundaries": moduleBoundariesRule,
  },
};
