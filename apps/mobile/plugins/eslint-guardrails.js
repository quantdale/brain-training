const fs = require("node:fs");
const path = require("node:path");
const {
  ACTIONABLE_DISALLOWED_GUIDANCE,
  GENERATED_FILE_RE,
  classifyComments,
} = require("../../../scripts/comment-policy.cjs");

const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");
const BUDGET_PATH = path.join(REPO_ROOT, ".agent", "comment-budget.json");
const TIMER_BUDGET_PATH = path.join(REPO_ROOT, ".agent", "timer-budget.json");
const EFFECT_BUDGET_PATH = path.join(REPO_ROOT, ".agent", "effect-budget.json");

const PURE_GAME_LOGIC_RE =
  /^apps\/mobile\/src\/games\/[^/]+\/(?:engine|generator|difficulty|scoring|reducer)\.ts$/;

const PURE_DOMAIN_LAYER_RE =
  /^apps\/mobile\/src\/(?:rating|mastery|streaks|achievements|quests|rewards|personalization|analytics|entitlements|cosmetics|workout|db|data-portability|sync)\/.+\.ts$/;

const RAW_TIMER_NAMES = new Set([
  "setTimeout",
  "setInterval",
  "requestAnimationFrame",
  "requestIdleCallback",
]);

const GLOBAL_TIMER_OBJECTS = new Set(["globalThis", "global", "window"]);

const budgetCache = new Map();

function loadBudgetMap(budgetPath) {
  try {
    const stat = fs.statSync(budgetPath);
    const cached = budgetCache.get(budgetPath);
    if (cached && stat.mtimeMs === cached.mtimeMs) {
      return cached.files;
    }
    const parsed = JSON.parse(fs.readFileSync(budgetPath, "utf8"));
    const files = parsed && typeof parsed.files === "object" ? parsed.files : {};
    budgetCache.set(budgetPath, { mtimeMs: stat.mtimeMs, files });
    return files;
  } catch {
    return {};
  }
}

function getRecordedBudget(budgetPath, relPath) {
  const budgetFiles = loadBudgetMap(budgetPath);
  return Object.prototype.hasOwnProperty.call(budgetFiles, relPath)
    ? budgetFiles[relPath]
    : 0;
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
        const recordedBudget = getRecordedBudget(BUDGET_PATH, relPath);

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

function resolveImportToRepoPosix(sourceValue, relPath) {
  if (typeof sourceValue !== "string") return null;
  if (sourceValue.startsWith("@/")) {
    return path.posix.normalize(`apps/mobile/src/${sourceValue.slice(2)}`);
  }
  if (sourceValue.startsWith(".")) {
    return path.posix.normalize(
      path.posix.join(path.posix.dirname(relPath), sourceValue),
    );
  }
  return null;
}

function isUnder(resolved, prefix) {
  return resolved === prefix || resolved.startsWith(`${prefix}/`);
}

function checkImportBoundary(context, node, sourceValue, relPath) {
  const resolved = resolveImportToRepoPosix(sourceValue, relPath);
  if (!resolved) return;

  if (
    !relPath.startsWith("apps/mobile/src/app/") &&
    !relPath.startsWith("apps/mobile/src/brio/")
  ) {
    if (
      isUnder(resolved, "apps/mobile/src/brio/screens") ||
      resolved === "apps/mobile/src/brio/data" ||
      resolved === "apps/mobile/src/brio/data.ts"
    ) {
      context.report({
        node,
        message:
          `Shell boundary: \`${sourceValue}\` imports Brio shell screen/data internals outside \`src/app/\` or \`src/brio/\`. Depend on \`@/brio/theme\`, \`@/brio/artwork\`, or injected props instead.`,
      });
      return;
    }
  }

  if (PURE_DOMAIN_LAYER_RE.test(relPath)) {
    for (const forbidden of [
      "apps/mobile/src/brio",
      "apps/mobile/src/app",
      "apps/mobile/src/components",
      "apps/mobile/src/games",
    ]) {
      if (isUnder(resolved, forbidden)) {
        context.report({
          node,
          message:
            `Pure domain boundary: \`${relPath}\` must not depend on UI/shell layer \`${sourceValue}\` (\`${forbidden}\`). Invert dependencies via typed interfaces in \`@/sdk\` or domain types.`,
        });
        return;
      }
    }
  }

  if (relPath.startsWith("apps/mobile/src/sdk/")) {
    if (!resolved.startsWith("apps/mobile/src/sdk/")) {
      context.report({
        node,
        message:
          `SDK purity (Constitution §11): import \`${sourceValue}\` escapes \`src/sdk/\` (resolves to \`${resolved}\`). Inject dependencies via typed interfaces instead.`,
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
        `Game module isolation (Constitution §11): import \`${sourceValue}\` crosses into another game module (\`${targetGameMatch[1]}\`). Move shared helpers into \`@/sdk\`.`,
    });
    return;
  }

  if (isUnder(resolved, "apps/mobile/src/registry")) {
    context.report({
      node,
      message:
        `Game module isolation (Constitution §11): games must not import registry modules (\`${sourceValue}\`). Plug into \`@/sdk\` instead.`,
    });
    return;
  }

  if (PURE_GAME_LOGIC_RE.test(relPath)) {
    for (const forbidden of [
      "apps/mobile/src/db",
      "apps/mobile/src/brio",
      "apps/mobile/src/app",
    ]) {
      if (isUnder(resolved, forbidden)) {
        context.report({
          node,
          message:
            `Pure game logic boundary: import \`${sourceValue}\` reaches into \`${forbidden}\`. Keep UI in \`screen.tsx\` and persistence in \`session.ts\` / \`studio-persist.ts\`.`,
        });
        return;
      }
    }
    if (
      isUnder(resolved, "apps/mobile/src/components") &&
      !isUnder(resolved, "apps/mobile/src/components/game-host")
    ) {
      context.report({
        node,
        message:
          `Pure game logic boundary: import \`${sourceValue}\` reaches into UI components (\`apps/mobile/src/components\`). Keep UI in \`screen.tsx\`.`,
      });
      return;
    }
  }
}

const moduleBoundariesRule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Enforce layered architectural import boundaries across SDK, pure domain engines, games, and Brio shell.",
    },
    schema: [],
  },
  create(context) {
    const relPath = toRepoRelPosix(context.filename);
    if (!relPath.startsWith("apps/mobile/src/")) {
      return {};
    }
    return {
      ImportDeclaration(node) {
        checkImportBoundary(context, node, node.source?.value, relPath);
      },
      ExportNamedDeclaration(node) {
        if (node.source) {
          checkImportBoundary(context, node, node.source.value, relPath);
        }
      },
      ExportAllDeclaration(node) {
        if (node.source) {
          checkImportBoundary(context, node, node.source.value, relPath);
        }
      },
      ImportExpression(node) {
        if (node.source && node.source.type === "Literal") {
          checkImportBoundary(context, node, node.source.value, relPath);
        }
      },
    };
  },
};

function isRawTimerCall(node) {
  const callee = node.callee;
  if (!callee) return false;
  if (callee.type === "Identifier" && RAW_TIMER_NAMES.has(callee.name)) {
    return true;
  }
  if (
    callee.type === "MemberExpression" &&
    !callee.computed &&
    callee.object.type === "Identifier" &&
    GLOBAL_TIMER_OBJECTS.has(callee.object.name) &&
    callee.property.type === "Identifier" &&
    RAW_TIMER_NAMES.has(callee.property.name)
  ) {
    return true;
  }
  return false;
}

const noRawTimersRule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Ban raw imperative timers in games and Brio shell beyond the monotonic .agent/timer-budget.json ratchet.",
    },
    schema: [],
  },
  create(context) {
    const relPath = toRepoRelPosix(context.filename);
    if (
      !relPath.startsWith("apps/mobile/src/games/") &&
      !relPath.startsWith("apps/mobile/src/brio/")
    ) {
      return {};
    }
    const matches = [];
    return {
      CallExpression(node) {
        if (isRawTimerCall(node)) {
          matches.push(node);
        }
      },
      "Program:exit"() {
        const budget = getRecordedBudget(TIMER_BUDGET_PATH, relPath);
        if (matches.length <= budget) return;
        for (const node of matches.slice(budget)) {
          context.report({
            node,
            message:
              "Do not call raw timers (`setTimeout`/`setInterval`/`requestAnimationFrame`) in gameplay or Brio shell code — they bypass pause-freeze and monotonic-clock guarantees. Use `useGameTimeout`, `useGameInterval`, or `useGameDeadlineTimeout` from `@/components/game-host`.",
          });
        }
      },
    };
  },
};

function isUseEffectCall(node) {
  const callee = node.callee;
  if (!callee) return false;
  if (callee.type === "Identifier" && callee.name === "useEffect") {
    return true;
  }
  if (
    callee.type === "MemberExpression" &&
    !callee.computed &&
    callee.object.type === "Identifier" &&
    callee.object.name === "React" &&
    callee.property.type === "Identifier" &&
    callee.property.name === "useEffect"
  ) {
    return true;
  }
  return false;
}

const noRawUseEffectRule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Ban raw useEffect calls in games and Brio screens beyond the monotonic .agent/effect-budget.json ratchet.",
    },
    schema: [],
  },
  create(context) {
    const relPath = toRepoRelPosix(context.filename);
    if (
      !relPath.startsWith("apps/mobile/src/games/") &&
      !relPath.startsWith("apps/mobile/src/brio/screens/")
    ) {
      return {};
    }
    const matches = [];
    return {
      CallExpression(node) {
        if (isUseEffectCall(node)) {
          matches.push(node);
        }
      },
      "Program:exit"() {
        const budget = getRecordedBudget(EFFECT_BUDGET_PATH, relPath);
        if (matches.length <= budget) return;
        for (const node of matches.slice(budget)) {
          context.report({
            node,
            message:
              "Do not add raw `useEffect` in game or Brio screen code (nuanced effect hooks duplicate lifecycle bugs). Use `useStudioReducer`, `useStudioSessionFinalize`, `useStudioFeedbackMotion`, `useStudioTutorialAutoOpen`, or `useWebKeydown` from `@/components/game-host`.",
          });
        }
      },
    };
  },
};

module.exports = {
  rules: {
    "no-slop-comments": noSlopCommentsRule,
    "module-boundaries": moduleBoundariesRule,
    "no-raw-timers": noRawTimersRule,
    "no-raw-use-effect": noRawUseEffectRule,
  },
};
