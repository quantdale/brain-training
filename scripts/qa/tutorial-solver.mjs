export const SolveTier = Object.freeze({
  DERIVED: 'DERIVED',
  REVEAL_GUIDED: 'REVEAL_GUIDED',
  NAVIGATION: 'NAVIGATION',
});

export const SolverFamily = Object.freeze({
  NOTICE_CONTINUE: 'notice-continue',
  ARITHMETIC_KEYPAD: 'arithmetic-keypad',
  EQUATION_BUILD: 'equation-build',
  MISSING_OPERATOR: 'missing-operator',
  ORDER_BY_VALUE: 'order-by-value',
  REVEAL_CHOICE: 'reveal-choice',
  GRID_REBUILD: 'grid-rebuild',
  SEQUENCE_REPLAY: 'sequence-replay',
  BINARY_JUDGEMENT: 'binary-judgement',
  TIMED_TARGET: 'timed-target',
  NAVIGATE: 'navigate',
  WORD_ORDER: 'word-order',
  CODE_GUESS: 'code-guess',
});

export const GAME_SOLVER_SPECS = Object.freeze({
  'math-fast-math': {
    family: SolverFamily.ARITHMETIC_KEYPAD,
    derive: 'sum',
  },
  'math-equation-builder': {
    family: SolverFamily.EQUATION_BUILD,
  },
  'math-missing-operator': {
    family: SolverFamily.MISSING_OPERATOR,
  },
  'math-value-ordering': { family: SolverFamily.ORDER_BY_VALUE },
  'math-number-line-estimation': { family: SolverFamily.NAVIGATE },

  'speed-order-sweep': { family: SolverFamily.ORDER_BY_VALUE, order: 'ascending' },
  'memory-sequence-memory': { family: SolverFamily.SEQUENCE_REPLAY },
  'memory-running-order': {
    family: SolverFamily.SEQUENCE_REPLAY,
    demoStream: [0, 1, 2],
    recall: 2,
  },
  'logic-next-sequence': { family: SolverFamily.NAVIGATE },
  'logic-order-path': { family: SolverFamily.NAVIGATE },

  'memory-grid-recall': { family: SolverFamily.GRID_REBUILD },
  'memory-pair-recall': { family: SolverFamily.NAVIGATE },
  'attention-symbol-tracker': { family: SolverFamily.GRID_REBUILD },
  memory: { family: SolverFamily.GRID_REBUILD },
  'memory-pattern-tap-back': { family: SolverFamily.GRID_REBUILD },
  'attention-odd-one-out': { family: SolverFamily.GRID_REBUILD },
  'attention-visual-search': { family: SolverFamily.GRID_REBUILD },
  'attention-target-count': { family: SolverFamily.GRID_REBUILD },

  'language-context-fit': { family: SolverFamily.REVEAL_CHOICE },
  'language-word-match': { family: SolverFamily.REVEAL_CHOICE },
  'language-word-scramble': { family: SolverFamily.REVEAL_CHOICE },
  'language-sentence-builder': { family: SolverFamily.WORD_ORDER },
  'language-word-chain': { family: SolverFamily.REVEAL_CHOICE },
  'logic-deduction-table': { family: SolverFamily.REVEAL_CHOICE },
  'logic-code-cracker': { family: SolverFamily.CODE_GUESS },
  'logic-rule-grid': { family: SolverFamily.GRID_REBUILD },
  'flexibility-rule-flip': { family: SolverFamily.GRID_REBUILD },
  'flexibility-card-sort': { family: SolverFamily.GRID_REBUILD },
  'flexibility-cue-shift': { family: SolverFamily.GRID_REBUILD },
  'flexibility-task-switch': { family: SolverFamily.REVEAL_CHOICE },
  'flexibility-color-stroop': { family: SolverFamily.REVEAL_CHOICE },
  'spatial-fold-match': { family: SolverFamily.REVEAL_CHOICE },
  'spatial-transform-match': { family: SolverFamily.REVEAL_CHOICE },
  'spatial-coordinate-turn': { family: SolverFamily.NAVIGATE },
  'spatial-grid-nav': { family: SolverFamily.NAVIGATE },

  'spatial-mental-rotation': { family: SolverFamily.BINARY_JUDGEMENT },

  'speed-tap-rush': { family: SolverFamily.TIMED_TARGET },
  'speed-reaction-time': { family: SolverFamily.TIMED_TARGET },
  'speed-color-match': { family: SolverFamily.TIMED_TARGET },
  'speed-quick-compare': { family: SolverFamily.BINARY_JUDGEMENT },
  'attention-sustained-vigilance': { family: SolverFamily.TIMED_TARGET },

  'memory-prospective-cue': { family: SolverFamily.NAVIGATE },
});

function textOf(detail) {
  if (!detail || typeof detail !== 'object') return '';
  return String(detail.text || detail.desc || '').trim();
}

export function tappableControls(observation) {
  const details = (observation && observation.controlDetails) || {};
  return Object.keys(details);
}

function suffixesOf(observation) {
  const list = (observation && observation.controls) || [];
  return Array.isArray(list) ? list.slice() : [];
}

const CORRECT_RE = /\bcorrect\b\s*[:：]\s*(.*)$/i;
const WRONG_RE = /\bwrong\b/i;
const LOCKED_RE = /\blocked\b/i;

export function revealedCorrectText(detail) {
  const t = textOf(detail);
  const m = CORRECT_RE.exec(t);
  return m ? String(m[1]).trim() : null;
}

export function revealedCorrectControls(observation) {
  const details = (observation && observation.controlDetails) || {};
  const out = [];
  for (const key of Object.keys(details)) {
    if (revealedCorrectText(details[key]) !== null) out.push(key);
  }
  return out;
}

export function rejectedControls(observation) {
  const details = (observation && observation.controlDetails) || {};
  return Object.keys(details).filter((k) => {
    const t = textOf(details[k]);
    return WRONG_RE.test(t) || LOCKED_RE.test(t);
  });
}

export function numericValueOf(detail, key) {
  const t = textOf(detail);
  const numDesc = /(?:number|digit)\s*(\d+(?:\.\d+)?)/i.exec(t);
  if (numDesc) return Number(numDesc[1]);
  const bare = /^-?\d+(?:\.\d+)?$/.exec(t);
  if (bare) return Number(bare[0]);
  const suffixNum = /\.(\d+)$/.exec(String(key || ''));
  if (suffixNum) return Number(suffixNum[1]);
  return null;
}

export function readArithmetic(observation) {
  const d = (observation && observation.controlDetails) || {};
  const num = (k) => {
    const t = textOf(d[k]);
    const m = /^-?\d+$/.exec(t);
    return m ? Number(m[0]) : null;
  };
  const left = num('problem-left');
  const right = num('problem-right');
  const secondOp = d['problem-second-op'] ? textOf(d['problem-second-op']) : '';
  const secondOperand = d['problem-second-operand'] ? num('problem-second-operand') : null;
  const board = (observation && observation.boardValues) || [];
  const boardText = board.join(' ');
  const operator = ['+', '−', '-', '×', '÷'].find((op) => boardText.includes(` ${op} `) || boardText.startsWith(`${op} `)) || '+';
  return { left, right, operator, secondOp, secondOperand };
}

export function isTutorialSurface(observation) {
  const s = suffixesOf(observation);
  return s.includes('tutorial') || /^tutorial/.test(String((observation && observation.phase) || ''));
}

export function navigationTarget(observation, { includeSkip = false } = {}) {
  const s = suffixesOf(observation);
  const order = includeSkip
    ? ['tutorial-skip', 'tutorial-demo-done', 'tutorial-done', 'tutorial-notice-continue', 'tutorial-demo-next', 'tutorial-next', 'tutorial-feedback-next', 'tutorial-retry']
    : ['tutorial-demo-done', 'tutorial-done', 'tutorial-notice-continue', 'tutorial-demo-next', 'tutorial-next', 'tutorial-feedback-next'];
  return order.find((k) => s.includes(k)) || null;
}

export const RUNNING_ORDER_LABELS = Object.freeze([
  'red circle', 'blue square', 'green triangle', 'orange star',
  'purple diamond', 'pink heart', 'cyan inverted triangle', 'indigo spade',
  'lime club', 'yellow cross', 'gray sun', 'teal arrowhead',
]);

const isAnswerLike = (key) =>
  /(^|\.)(digit|number|operator|op|tile|cell|card|option|choice|word|token|key|pad|swatch|color|shape)([.\-]|$)/.test(key)
  || /^tutorial-op\./.test(key)
  || /^(same|different)$/.test(key);

function solveOrderByValue(observation, ctx) {
  const s = suffixesOf(observation);
  const details = observation.controlDetails || {};
  const tokens = s
    .filter((k) => /(^|\.)token(\.|$)/.test(k) && !/verdict/.test(k))
    .map((k) => ({ key: k, value: numericValueOf(details[k], k) }))
    .filter((t) => t.value !== null);
  if (!tokens.length) return null;
  const ascending = ctx.spec.order !== 'descending';
  tokens.sort((a, b) => (ascending ? a.value - b.value : b.value - a.value));
  const next = tokens.find((t) => !ctx.tapped.has(t.key));
  if (!next) return null;
  return {
    action: 'tap',
    target: next.key,
    tier: SolveTier.DERIVED,
    reason: `ordered-by-value(${ascending ? 'ascending' : 'descending'}): ${next.key} has value ${next.value}; derived from the app's own numeric labels`,
  };
}

function solveArithmeticKeypad(observation, ctx) {
  const s = suffixesOf(observation);
  const digits = s.filter((k) => /^digit\.\d$/.test(k));
  const hasSubmit = s.includes('submit');
  if (!digits.length) return null;
  const { left, right, operator } = readArithmetic(observation);
  if (left === null || right === null) return null;

  const op = operator === '−' ? '-' : operator;
  let answer;
  if (op === '+') answer = left + right;
  else if (op === '-') answer = left - right;
  else if (op === '×') answer = left * right;
  else if (op === '÷') answer = right === 0 ? null : left / right;
  else answer = left + right;
  if (answer === null || !Number.isFinite(answer)) return null;

  const wanted = String(answer);
  const entered = ctx.enteredDigits || '';
  if (ctx.enteredDigits === wanted) {
    if (!hasSubmit) return null;
    return {
      action: 'tap',
      target: 'submit',
      tier: SolveTier.DERIVED,
      reason: `submitting derived answer ${wanted} (= ${left} ${op} ${right})`,
    };
  }
  const targetDigit = wanted[entered.length];
  const key = `digit.${targetDigit}`;
  if (!s.includes(key)) return null;
  return {
    action: 'tap',
    target: key,
    tier: SolveTier.DERIVED,
    reason: `enter digit ${targetDigit} of derived answer ${wanted} (= ${left} ${op} ${right})`,
  };
}

function solveMissingOperator(observation) {
  const s = suffixesOf(observation);
  const details = observation.controlDetails || {};
  const eq = textOf(details['tutorial-equation']);
  const ops = s.filter((k) => /^tutorial-op\./.test(k));
  if (!ops.length) return null;

  const m = /(-?\d+)[^\d-]+?(-?\d+)[^\d-]+?(-?\d+)/.exec(eq.replace(/\bquestion mark\b/gi, ' '));
  if (!m) return null;
  const [a, b, c] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const candidates = [
    { sym: '+', ok: a + b === c },
    { sym: '-', ok: a - b === c },
    { sym: '*', ok: b !== 0 && a * b === c },
    { sym: '/', ok: b !== 0 && a / b === c },
  ];
  const found = candidates.find((x) => x.ok);
  if (!found) return null;
  const key = `tutorial-op.${found.sym}`;
  if (!s.includes(key)) return null;
  return {
    action: 'tap',
    target: key,
    tier: SolveTier.DERIVED,
    reason: `solved operator '${found.sym}' from equation "${eq}" (${a} ? ${b} = ${c})`,
  };
}

function solveGridRebuild(observation, ctx) {
  const s = suffixesOf(observation);
  const status = textOf((observation.controlDetails || {})['tutorial-demo-status']);

  const known = ctx.knownCorrect instanceof Set ? ctx.knownCorrect : new Set(ctx.knownCorrect || []);
  for (const k of revealedCorrectControls(observation)) known.add(k);

  const countMatch = /(\d+)\s*highlighted/i.exec(status);
  const targetCount = countMatch ? Number(countMatch[1]) : null;

  const retry = s.find((k) => /^tutorial-(demo-)?retry$/.test(k));
  const learnedEnough = targetCount !== null ? known.size >= targetCount : known.size > 0;

  if (!learnedEnough) {
    const cells = s.filter((k) => /(^|\.)(cell|tile|card)(\.\d+|\.\d+-\d+)$/.test(k) && !/verdict/.test(k));
    const fresh = cells.find((k) => !ctx.tapped.has(k));
    if (fresh) {
      return {
        action: 'tap',
        target: fresh,
        tier: SolveTier.REVEAL_GUIDED,
        reason: `probing '${fresh}' to learn the pattern from the app's own verdict`,
      };
    }
    return null;
  }

  if (retry && !ctx.retriedThisDemo) {
    return {
      action: 'tap',
      target: retry,
      tier: SolveTier.REVEAL_GUIDED,
      resetsTapped: true,
      knownCorrect: [...known],
      reason: `learned ${known.size} target cell(s); clearing the wrong picks before rebuilding`,
    };
  }

  const ordered = [...known].filter((k) => s.includes(k));
  const next = ordered.find((k) => !ctx.selectedAfterReset?.has?.(k) && !ctx.tapped.has(k)) || ordered.find((k) => !ctx.tapped.has(k));
  if (next) {
    return {
      action: 'tap',
      target: next,
      tier: SolveTier.REVEAL_GUIDED,
      reason: `selecting '${next}', a cell the app revealed as part of the pattern`,
    };
  }

  const done = s.find((k) => /^tutorial-(demo-done|done)$/.test(k));
  if (done) {
    return { action: 'tap', target: done, tier: SolveTier.NAVIGATION, reason: 'pattern rebuilt — acknowledge the completed demo' };
  }
  return null;
}

function solveRevealChoice(observation, ctx) {
  const s = suffixesOf(observation);
  const options = s.filter((k) => /^option\.\d+$/.test(k) || /^tutorial-option\.\d+$/.test(k));
  if (!options.length) return null;
  const details = observation.controlDetails || {};

  const revealed = options.filter((k) => revealedCorrectText(details[k]) !== null && !ctx.tapped.has(k));
  if (revealed.length) {
    return {
      action: 'tap',
      target: revealed[0],
      tier: SolveTier.REVEAL_GUIDED,
      reason: `app revealed '${revealed[0]}' as correct ("${textOf(details[revealed[0]])}") — selecting the revealed answer`,
    };
  }
  const usable = options.filter((k) => !LOCKED_RE.test(textOf(details[k])) && !WRONG_RE.test(textOf(details[k])));
  const target = usable.find((k) => !ctx.tapped.has(k));
  if (!target) return null;
  return {
    action: 'tap',
    target,
    tier: SolveTier.REVEAL_GUIDED,
    reason: `probing option '${target}' to obtain the app's correctness feedback`,
  };
}

function solveSequenceReplay(observation, ctx) {
  const s = suffixesOf(observation);
  const pads = s.filter((k) => /(^|[.\-])(pad|tile|palette)\.\d+$/.test(k) && !/verdict/.test(k));
  if (!pads.length) return null;

  const stream = ctx.spec && ctx.spec.demoStream;
  const recall = ctx.spec && ctx.spec.recall;
  if (Array.isArray(stream) && recall) {
    const wantedIds = stream.slice(stream.length - recall);
    const labels = ctx.spec.symbolLabels || RUNNING_ORDER_LABELS;
    const remainingPads = pads.filter((k) => !ctx.tapped.has(k));
    const stepIndex = pads.length - remainingPads.length;
    const wantedId = wantedIds[stepIndex];
    if (wantedId === undefined) return null;
    const wantedLabel = labels[wantedId];
    const match = remainingPads.find((k) => textOf((observation.controlDetails || {})[k]).toLowerCase() === String(wantedLabel).toLowerCase());
    if (match) {
      return {
        action: 'tap',
        target: match,
        tier: SolveTier.DERIVED,
        reason: `replay ${stepIndex + 1}/${wantedIds.length}: '${wantedLabel}' — derived from TUTORIAL_DEMO_STREAM=${JSON.stringify(stream)} recall=${recall}`,
      };
    }
  }
  const revealed = revealedCorrectControls(observation).filter((k) => !ctx.tapped.has(k));
  const target = revealed[0] || pads.find((k) => !ctx.tapped.has(k));
  if (!target) return null;
  return {
    action: 'tap',
    target,
    tier: revealed.length ? SolveTier.REVEAL_GUIDED : SolveTier.REVEAL_GUIDED,
    reason: revealed.length
      ? `app marked '${target}' as correct — replaying it`
      : `replay '${target}' in the demo's required order`,
  };
}

const SAME_RE = /^tutorial-same$|^same$|^option\.(same|yes)$/i;
const DIFFERENT_RE = /^tutorial-different$|^different$|^option\.(different|no)$/i;

function solveBinaryJudgement(observation, ctx) {
  const s = suffixesOf(observation);
  const same = s.find((k) => SAME_RE.test(k));
  const different = s.find((k) => DIFFERENT_RE.test(k));
  if (!same && !different) return null;

  const details = observation.controlDetails || {};
  const targetShape = textOf(details['target.shape']);
  const candidateShape = textOf(details['candidate.shape']);

  const derive = deriveShapeJudgement(targetShape, candidateShape);
  if (derive !== null) {
    const target = derive ? same : different;
    if (target && !ctx.tapped.has(target)) {
      return {
        action: 'tap',
        target,
        tier: SolveTier.DERIVED,
        reason: `derived ${derive ? 'SAME' : 'DIFFERENT'} from the app's geometry descriptions`,
      };
    }
  }
  const status = textOf(details['tutorial-demo-status']);
  const saidTryAgain = /try again|not quite|wrong/i.test(status);
  const preferred = saidTryAgain && ctx.lastTapped === same ? different : same;
  const target = [preferred, preferred === same ? different : same].find((k) => k && !ctx.tapped.has(k));
  if (!target) return null;
  return {
    action: 'tap',
    target,
    tier: SolveTier.REVEAL_GUIDED,
    reason: `selected '${target}' using the demo's own correct/incorrect feedback`,
  };
}

function solveWordOrder(observation, ctx) {
  const s = suffixesOf(observation);
  const details = observation.controlDetails || {};
  const tiles = s
    .filter((k) => /^tutorial-grid\.word\.\d+$/.test(k))
    .map((k) => ({ key: k, word: textOf(details[k]) }))
    .filter((t) => t.word !== '');
  if (!tiles.length) return null;

  const remaining = tiles.filter((t) => !ctx.tapped.has(t.key));
  if (!remaining.length) {
    const next = s.find((k) => /^tutorial-(demo-next|next|done)$/.test(k));
    return next
      ? { action: 'tap', target: next, tier: SolveTier.DERIVED, reason: `all tiles consumed — advance via '${next}'` }
      : null;
  }
  const chosen = orderWordsNaturally(remaining);
  return {
    action: 'tap',
    target: chosen.key,
    tier: SolveTier.REVEAL_GUIDED,
    reason: `assemble word order: next tile is '${chosen.word}' (${chosen.rule})`,
  };
}

function orderWordsNaturally(words) {
  const lower = (w) => w.word.toLowerCase();
  const DETERMINERS = /^(the|a|an|they|he|she|we|i|you|it)$/;
  const PREPOSITIONS = /^(at|in|on|to|for|with|by|of)$/;
  const CONJUNCTIONS = /^(and|but|or)$/;
  const rank = (w) => {
    const t = lower(w);
    if (DETERMINERS.test(t)) return 0;
    if (CONJUNCTIONS.test(t)) return 3;
    if (PREPOSITIONS.test(t)) return 2;
    return 1;
  };
  const sorted = words.slice().sort((a, b) => rank(a) - rank(b) || words.indexOf(a) - words.indexOf(b));
  const chosen = sorted[0];
  const RULE_BY_RANK = {
    0: 'subject/determiner first',
    2: 'preposition phrase',
    3: 'conjunction',
  };
  return {
    ...chosen,
    rule: RULE_BY_RANK[rank(chosen)] || 'verb/predicate after the subject',
  };
}

function solveCodeGuess(observation, ctx) {
  const s = suffixesOf(observation);
  const colors = s.filter((k) => /^color\.\d+$/.test(k));
  const pegs = s.filter((k) => /^guess-peg\.\d+$/.test(k));
  if (!colors.length) return null;
  const required = pegs.length || 3;
  const filled = (ctx.equation || []).length;
  if (filled < required) {
    const pick = colors[filled % colors.length];
    return {
      action: 'tap',
      target: pick,
      tier: SolveTier.REVEAL_GUIDED,
      reason: `fill guess peg ${filled + 1}/${required} with '${pick}' (secret code is not revealed to the player)`,
    };
  }
  const submit = s.find((k) => /^tutorial-submit$/.test(k));
  return submit
    ? { action: 'tap', target: submit, tier: SolveTier.REVEAL_GUIDED, reason: `${required} pegs filled — submit the guess for the app to judge` }
    : null;
}

function solveTimedTarget(observation, ctx) {
  const s = suffixesOf(observation);
  const remaining = /(\d+)\s*left/i.exec(textOf((observation.controlDetails || {})['tutorial-demo-status']));
  const repeatable = !!(remaining && Number(remaining[1]) > 0);
  const candidates = s.filter((k) => /(^|\.)(target|trigger|swatch|field)(\.\d+)?$/.test(k)
    && (repeatable || !ctx.tapped.has(k)));
  const target = candidates[0];
  if (!target) return null;
  const details = observation.controlDetails || {};
  const label = textOf(details.label).toLowerCase();
  if (label) {
    const match = s.find((k) => /^color-btn\./.test(k) && k.slice('color-btn.'.length).toLowerCase() === label);
    if (match) {
      return {
        action: 'tap',
        target: match,
        tier: SolveTier.DERIVED,
        reason: `matched label '${label}' to swatch '${match}' by name`,
      };
    }
  }
  return {
    action: 'tap',
    target,
    tier: SolveTier.DERIVED,
    reason: `the demo exposes '${target}' as the stimulus to respond to`,
  };
}

function solveEquationBuild(observation, ctx) {
  const s = suffixesOf(observation);
  const details = observation.controlDetails || {};
  const targetText = textOf(details.target);
  const target = Number(targetText);
  if (!Number.isFinite(target)) return null;
  const numbers = s.filter((k) => k === 'number' || /^number\.\d+$/.test(k))
    .map((k) => ({ key: k, value: numericValueOf(details[k], k) }))
    .filter((n) => n.value !== null);
  const ops = s.filter((k) => /^operator\./.test(k));
  if (!numbers.length) return null;

  const entered = ctx.equation || [];
  if (entered.length === 0) {
    const direct = numbers.find((n) => n.value === target);
    if (direct) {
      return {
        action: 'tap',
        target: direct.key,
        tier: SolveTier.DERIVED,
        reason: `'${direct.key}' alone equals the target ${target}`,
      };
    }
    const first = numbers.slice().sort((a, b) => b.value - a.value)[0];
    return {
      action: 'tap',
      target: first.key,
      tier: SolveTier.REVEAL_GUIDED,
      reason: `starting an expression with '${first.key}' (${first.value}) toward target ${target}`,
    };
  }
  if (s.includes('tutorial-submit')) {
    return {
      action: 'tap',
      target: 'tutorial-submit',
      tier: SolveTier.REVEAL_GUIDED,
      reason: 'submitting the staged expression for the app to judge',
    };
  }
  const next = numbers.find((n) => !ctx.tapped.has(n.key)) || ops.find((o) => !ctx.tapped.has(o));
  if (!next) return null;
  return {
    action: 'tap',
    target: next.key || next,
    tier: SolveTier.REVEAL_GUIDED,
    reason: 'extending the staged expression toward the target',
  };
}

function solveNavigate(observation, ctx) {
  const revealed = revealedCorrectControls(observation).filter((k) => !ctx.tapped.has(k));
  if (revealed.length) {
    return {
      action: 'tap',
      target: revealed[0],
      tier: SolveTier.REVEAL_GUIDED,
      reason: `app marked '${revealed[0]}' as correct`,
    };
  }
  const s = suffixesOf(observation);
  const answerLike = s.filter((k) => isAnswerLike(k) && !ctx.tapped.has(k) && !/verdict/.test(k));
  if (answerLike.length) {
    return {
      action: 'tap',
      target: answerLike[0],
      tier: SolveTier.REVEAL_GUIDED,
      reason: `probing '${answerLike[0]}' to obtain the app's feedback`,
    };
  }
  const nav = navigationTarget(observation);
  if (nav && !ctx.tapped.has(nav)) {
    return { action: 'tap', target: nav, tier: SolveTier.NAVIGATION, reason: `advance via '${nav}'` };
  }
  return null;
}

export function deriveShapeJudgement(targetDesc, candidateDesc) {
  const t = parseShape(targetDesc);
  const c = parseShape(candidateDesc);
  if (!t || !c) return null;
  if (t.cells.length === 0 || c.cells.length === 0) return null;
  for (let rot = 0; rot < 4; rot++) {
    if (sameCellSet(rotate(t, rot), c)) return true;
  }
  return false;
}

function parseShape(desc) {
  if (typeof desc !== 'string' || desc === '') return null;
  const dims = /(\d+)\s*rows?\s*by\s*(\d+)\s*columns?/i.exec(desc);
  if (!dims) return null;
  const rows = Number(dims[1]);
  const cols = Number(dims[2]);
  if (!rows || !cols) return null;
  const cells = [];
  const re = /row\s*(\d+)\s*column\s*(\d+)(?:,\s*color group\s*(\d+))?/gi;
  for (const m of desc.matchAll(re)) {
    cells.push({ r: Number(m[1]) - 1, c: Number(m[2]) - 1, g: Number(m[3] || 1) });
  }
  return { rows, cols, cells };
}

function rotate(shape, times) {
  let cells = shape.cells.map((x) => ({ ...x }));
  let { rows, cols } = shape;
  for (let i = 0; i < times; i++) {
    cells = cells.map((x) => ({ r: x.c, c: rows - 1 - x.r, g: x.g }));
    [rows, cols] = [cols, rows];
  }
  return { rows, cols, cells };
}

function sameCellSet(a, b) {
  if (a.cells.length !== b.cells.length) return false;
  const norm = (s) => {
    const minR = Math.min(...s.cells.map((x) => x.r));
    const minC = Math.min(...s.cells.map((x) => x.c));
    return s.cells
      .map((x) => `${x.r - minR},${x.c - minC},${x.g}`)
      .sort()
      .join('|');
  };
  return norm(a) === norm(b);
}

const FAMILY_SOLVERS = {
  [SolverFamily.NOTICE_CONTINUE]: solveNavigate,
  [SolverFamily.ARITHMETIC_KEYPAD]: solveArithmeticKeypad,
  [SolverFamily.EQUATION_BUILD]: solveEquationBuild,
  [SolverFamily.MISSING_OPERATOR]: solveMissingOperator,
  [SolverFamily.ORDER_BY_VALUE]: solveOrderByValue,
  [SolverFamily.REVEAL_CHOICE]: solveRevealChoice,
  [SolverFamily.GRID_REBUILD]: solveGridRebuild,
  [SolverFamily.SEQUENCE_REPLAY]: solveSequenceReplay,
  [SolverFamily.BINARY_JUDGEMENT]: solveBinaryJudgement,
  [SolverFamily.TIMED_TARGET]: solveTimedTarget,
  [SolverFamily.NAVIGATE]: solveNavigate,
  [SolverFamily.WORD_ORDER]: solveWordOrder,
  [SolverFamily.CODE_GUESS]: solveCodeGuess,
};

export function planTutorialStep(observation, state = {}) {
  if (!observation || typeof observation !== 'object') return null;
  const gameId = state.gameId || observation.gameId;
  const spec = state.spec || GAME_SOLVER_SPECS[gameId] || { family: SolverFamily.NAVIGATE };
  const ctx = {
    gameId,
    spec,
    tapped: state.tapped instanceof Set ? state.tapped : new Set(state.tapped || []),
    enteredDigits: state.enteredDigits || '',
    equation: state.equation || [],
    lastTapped: state.lastTapped || null,
    retriedThisDemo: state.retriedThisDemo === true,
    knownCorrect: state.knownCorrect instanceof Set ? state.knownCorrect : new Set(state.knownCorrect || []),
  };

  const nav = navigationTarget(observation);
  const s = suffixesOf(observation);

  // INVARIANT: Completion affordances always preempt demo interaction once the demo is satisfied.
  const COMPLETION_RE = /^tutorial-(demo-done|done|notice-continue|feedback-next)$/;
  if (nav && COMPLETION_RE.test(nav) && !ctx.tapped.has(nav)) {
    return { action: 'tap', target: nav, tier: SolveTier.NAVIGATION, reason: `demo complete — advance via '${nav}'` };
  }

  const demoStillActive = s.some((k) => /^tutorial-(retry|submit)$/.test(k))
    || (s.includes('tutorial-demo-status') && !nav);
  if (nav && !demoStillActive && !ctx.tapped.has(nav)) {
    return { action: 'tap', target: nav, tier: SolveTier.NAVIGATION, reason: `advance via '${nav}'` };
  }

  const solver = FAMILY_SOLVERS[spec.family] || solveNavigate;
  const plan = solver(observation, ctx);
  if (plan && plan.target && !s.includes(plan.target) && !(observation.controlDetails || {})[plan.target]) {
    return null;
  }
  return plan || null;
}

export function familyFor(gameId) {
  return (GAME_SOLVER_SPECS[gameId] || {}).family || SolverFamily.NAVIGATE;
}

// INVARIANT: Only SolveTier.DERIVED counts as knowledge-derived play; REVEAL_GUIDED never claims prior knowledge.
export function isDerivedTier(tier) {
  return tier === SolveTier.DERIVED;
}
