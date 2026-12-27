import { pickAdvanceControl } from './coverage-contract.mjs';

export const SELECTOR_RE = /(^|[.\-])(tile|card|option|options|word|choice|cell|item|node|target|target-card|number|operator|symbol|token|chip|response|digit|peg|pegs|guess|swatch|shape|glyph|block|row|slot|marker|cue|clue|question|command|commands|trigger|field|term|value|comparison|stimulus|pick|color|same|different|left|right|red|blue|green|yellow|purple|orange|[A-Z]|\+|\-|\*|\/)(\.\d+)?$/;

export const INFORMATIONAL_RE = /(^|[.\-])briefing-(chip|carrying|retired|new-title)([.\-]|$)/;

export function center(bounds) {
  return bounds ? [Math.round((bounds[0] + bounds[2]) / 2), Math.round((bounds[1] + bounds[3]) / 2)] : null;
}

export const ENTRY_RE = /(^|[.\-])(start|play|begin|go|ready)([.\-]|$)/;

function entryScore(k) {
  if (/briefing-(start|go)|^go$|^start$|^begin$|^play$/.test(k)) return 0;
  if (/start-(game|round|stream)|begin-(game|round|stream)/.test(k)) return 1;
  return 2;
}

export function chooseGameplayAction(controls, tappedThisRound) {
  const suffixes = Object.keys(controls);
  const has = (k) => controls[k] && center(controls[k].bounds);
  const feedbackUp = suffixes.some((s) => /^(round-result|round-failed|verdict|feedback)/.test(s));
  const keypadKeys = suffixes.filter((s) => /^(key|pad)[.\-]/.test(s) && controls[s].bounds);
  const selectors = suffixes.filter((s) => SELECTOR_RE.test(s) && !INFORMATIONAL_RE.test(s) && controls[s].bounds);
  const ordered = suffixes.filter((s) => /^(sequence|order)[.\-]/.test(s) && controls[s].bounds)
    .sort((a, b) => (Number(/\d+$/.exec(a)?.[0]) || 0) - (Number(/\d+$/.exec(b)?.[0]) || 0));

  if (feedbackUp) {
    const advance = pickAdvanceControl(controls);
    if (advance && has(advance)) {
      return { type: 'tap', target: advance, point: center(controls[advance].bounds) };
    }
  }
  if (keypadKeys.length) {
    const key = keypadKeys.find((k) => !tappedThisRound.has(k)) || keypadKeys[0];
    return { type: 'tap', target: key, point: center(controls[key].bounds) };
  }
  if (ordered.length) {
    const next = ordered.find((k) => !tappedThisRound.has(k));
    return next ? { type: 'tap', target: next, point: center(controls[next].bounds) } : null;
  }
  if (selectors.length) {
    const next = selectors.find((k) => !tappedThisRound.has(k)) || selectors[0];
    return { type: 'tap', target: next, point: center(controls[next].bounds) };
  }
  const advance = pickAdvanceControl(controls);
  if (advance && has(advance)) {
    return { type: 'tap', target: advance, point: center(controls[advance].bounds) };
  }
  const entries = suffixes
    .filter((s) => ENTRY_RE.test(s) && !/-lip$/.test(s) && controls[s].bounds)
    .sort((a, b) => entryScore(a) - entryScore(b) || a.length - b.length);
  if (entries.length) {
    return { type: 'tap', target: entries[0], point: center(controls[entries[0]].bounds) };
  }
  return null;
}
