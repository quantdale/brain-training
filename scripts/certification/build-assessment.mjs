#!/usr/bin/env node
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const EV = path.join(
  ROOT, 'openspec', 'changes', '076-f-final-product-certification', 'evidence',
);
const ROWS = path.join(EV, 'current-device');

const GAMES = [
  ['attention', 'attention-odd-one-out', '6.1'],
  ['attention', 'attention-sustained-vigilance', '6.2'],
  ['attention', 'attention-symbol-tracker', '6.3'],
  ['attention', 'attention-target-count', '—'],
  ['attention', 'attention-visual-search', '6.5'],
  ['flexibility', 'flexibility-card-sort', '—'],
  ['flexibility', 'flexibility-color-stroop', '7.2'],
  ['flexibility', 'flexibility-cue-shift', '—'],
  ['flexibility', 'flexibility-rule-flip', '—'],
  ['flexibility', 'flexibility-task-switch', '7.5'],
  ['language', 'language-context-fit', '8.1'],
  ['language', 'language-sentence-builder', '—'],
  ['language', 'language-word-chain', '8.3'],
  ['language', 'language-word-match', '8.4'],
  ['language', 'language-word-scramble', '8.5'],
  ['logic', 'logic-code-cracker', '9.1'],
  ['logic', 'logic-deduction-table', '—'],
  ['logic', 'logic-next-sequence', '—'],
  ['logic', 'logic-order-path', '—'],
  ['logic', 'logic-rule-grid', '—'],
  ['math', 'math-equation-builder', '10.1'],
  ['math', 'math-fast-math', '10.2'],
  ['math', 'math-missing-operator', '—'],
  ['math', 'math-number-line-estimation', '10.4'],
  ['math', 'math-value-ordering', '10.5'],
  ['memory', 'memory', '—'],
  ['memory', 'memory-grid-recall', '—'],
  ['memory', 'memory-pair-recall', '—'],
  ['memory', 'memory-pattern-tap-back', '—'],
  ['memory', 'memory-prospective-cue', '11.5'],
  ['memory', 'memory-running-order', '11.6'],
  ['memory', 'memory-sequence-memory', '—'],
  ['spatial', 'spatial-coordinate-turn', '—'],
  ['spatial', 'spatial-fold-match', '—'],
  ['spatial', 'spatial-grid-nav', '12.3'],
  ['spatial', 'spatial-mental-rotation', '—'],
  ['spatial', 'spatial-transform-match', '—'],
  ['speed', 'speed-color-match', '—'],
  ['speed', 'speed-order-sweep', '—'],
  ['speed', 'speed-quick-compare', '13.3'],
  ['speed', 'speed-reaction-time', '—'],
  ['speed', 'speed-tap-rush', '13.5'],
];

const MANUAL = path.join(ROWS, 'manual-review.json');

function gradedApk() {
  const seen = new Map();
  for (const [, id] of GAMES) {
    const f = path.join(ROWS, id, 'review.md');
    if (!existsSync(f)) continue;
    const m = /APK under test: `([0-9a-f]{64})`/.exec(readFileSync(f, 'utf8'));
    if (m) seen.set(m[1], (seen.get(m[1]) ?? 0) + 1);
  }
  if (seen.size === 0) return { apk: null, disagreement: [] };
  const best = [...seen.entries()].sort((a, b) => b[1] - a[1])[0][0];
  return { apk: best, disagreement: [...seen.keys()].filter((k) => k !== best) };
}

function expectedTitle(id) {
  const domains = ['attention', 'flexibility', 'language', 'logic', 'math', 'memory', 'spatial', 'speed'];
  const first = id.split('-')[0];
  const rest = domains.includes(first) ? id.slice(first.length + 1) : id;
  return rest.replace(/-/g, ' ');
}

function structure(id) {
  const review = path.join(ROWS, id, 'review.md');
  if (!existsSync(review)) {
    return { ok: false, note: 'absent', reason: 'no current-device row yet' };
  }
  const text = readFileSync(review, 'utf8');
  if (/Controller review note: ABSENT/i.test(text)) {
    return { ok: false, note: 'absent', reason: 'controller produced no usable review note' };
  }
  if (/to be (filled|populated|recorded)|pending (execution|observation|review)|\[pending|\(pending|not yet (filled|recorded|observed)/i.test(text)) {
    return { ok: false, note: 'placeholder', reason: 'review note is an unfilled skeleton' };
  }
  const body = text.split(/## Controller state-review log/i)[1] ?? '';
  const required = ['Active Play Board', 'Scored Feedback', 'Pause', 'Final Result'];
  const missing = required.filter((h) => {
    const re = new RegExp(`##[^\\n]*${h.replace(/ /g, '\\s+')}[^\\n]*\\n([\\s\\S]{0,400})`, 'i');
    const seg = (body.match(re) ?? [])[1] ?? '';
    return seg.trim().length < 20;
  });
  if (missing.length > 0) {
    return { ok: false, note: 'present', reason: `states not evidenced: ${missing.join(', ')}` };
  }

  const fbMatch = body.match(/##[^\n]*Scored\s+Feedback[^\n]*\n([\s\S]*?)(?=\n##|$)/i);
  const fb = (fbMatch ?? [])[1] ?? '';
  if (!/["'\u201c\u201d].{2,120}["'\u201c\u201d]/.test(fb)) {
    return {
      ok: false,
      note: 'present',
      reason: 'scored feedback not evidenced - the Scored Feedback section contains no quoted correct/incorrect/timeout verdict',
    };
  }
  return { ok: true, note: 'present', reason: '' };
}

function classify(id, manual) {
  const s = structure(id);
  const m = manual[id];

  // INVARIANT: Fail closed first; a manual verdict must never promote a row lacking required states.
  if (!s.ok && (!m || m.status === 'PASS' || m.status === 'FIXED')) {
    return {
      status: 'NOT VALIDATED',
      reason: `${s.reason}${m ? ` (reviewer marked ${m.status} but the row does not evidence every required state)` : ''}`,
      note: s.note,
      identity: m ? m.identity : 'unreviewed',
    };
  }

  if (m) {
    return {
      status: m.status === 'N-A' ? 'N/A' : m.status,
      reason: m.note,
      note: s.note,
      identity: m.identity,
    };
  }

  return {
    status: 'NOT VALIDATED',
    reason: `structurally complete but not yet identity-verified by the reviewer for \`${expectedTitle(id)}\``,
    note: s.note,
    identity: 'pending-review',
  };
}

function loadManualVerdicts() {
  if (!existsSync(MANUAL)) return {};
  let raw;
  try {
    raw = readFileSync(MANUAL, 'utf8');
  } catch (error) {
    throw new Error(`cannot read manual review verdicts ${path.relative(ROOT, MANUAL)}: ${error.message}`);
  }
  try {
    const parsed = JSON.parse(raw);
    const verdicts = parsed?.verdicts;
    if (verdicts === null || typeof verdicts !== 'object') {
      throw new Error('expected an object at `.verdicts`');
    }
    return verdicts;
  } catch (error) {
    throw new Error(`malformed manual review verdicts ${path.relative(ROOT, MANUAL)}: ${error.message}`);
  }
}

const manualVerdicts = loadManualVerdicts();
const graded = gradedApk();

let terminalIdentity = null;
try {
  terminalIdentity = JSON.parse(readFileSync(path.join(EV, 'TERMINAL_IDENTITY.json'), 'utf8'));
} catch {
  terminalIdentity = null;
}

const rows = GAMES.map(([domain, id, parentTask]) => {
  const c = classify(id, manualVerdicts);
  return { domain, game: id, parentTask, ...c };
});

const counts = rows.reduce((a, r) => ({ ...a, [r.status]: (a[r.status] ?? 0) + 1 }), {});
const lines = [];
lines.push('# Current-device game assessment — 076-f');
lines.push('');
lines.push('**Tasks:** 3.21 (current-device rows for the 22 games whose parent redesign');
lines.push('tasks are already checked) and 3.22 (publish the one-row-per-game assessment).');
lines.push('');
lines.push('Generated by `node scripts/certification/build-assessment.mjs` from the filed');
lines.push('current-device rows. One row per registered game. **Only** `PASS`, `FIXED`,');
lines.push('`NOT VALIDATED` or justified `N/A` are used.');
lines.push('');
lines.push('## Rules applied');
lines.push('');
lines.push('- An intro screen, an unanswered board, or a filename is **never** counted as');
lines.push('  scored feedback. Scored feedback requires a quoted correct/incorrect/timeout');
lines.push('  verdict observed on the device.');
lines.push('- A controller note that is an unfilled skeleton is **not** a reviewed row.');
lines.push('- A note that describes a *different* game is **not** acceptance of this game.');
lines.push('- A historical frame never becomes a current-device row. The 22 games whose');
lines.push('  parent tasks are already checked get a fresh row here regardless — those');
lines.push('  existing checks are **not** treated as this review (task 3.21).');
lines.push('');
lines.push('## What artifact the rows were graded on');
lines.push('');
if (graded.apk === null) {
  lines.push('No filed current-device row records an APK, so no artifact is claimed for them.');
} else {
  lines.push(`Every filed row records **\`${graded.apk}\`** as its \`APK under test\`.`);
  lines.push('That is the APK these rows were graded on. It is **derived from the rows',
  );
  lines.push('themselves**, not hardcoded, and it is **not** a claim that it is the terminal');
  lines.push('APK.');
  const terminal = terminalIdentity?.terminalApkSha256;
  if (terminal && terminal !== graded.apk) {
    lines.push('');
    lines.push(`The terminal artifact for this change is **\`${terminal}\`**. No filed row was`);
    lines.push('graded on it, so **no row in this assessment is acceptance evidence for the');
    lines.push('terminal artifact.** Rows graded on another APK are retained as history and must');
    lines.push('be re-run on the terminal APK before a PASS is published.');
  } else if (terminal) {
    lines.push('');
    lines.push(`That **is** the terminal artifact \`${terminal}\` recorded in`);
    lines.push('`TERMINAL_IDENTITY.json`.');
  }
}
if (graded.disagreement.length > 0) {
  lines.push('');
  lines.push(`**Mixed-artifact rows detected:** ${graded.disagreement.length} other APK`);
  lines.push('hash(es) appear in the filed rows. A mixed-artifact evidence set is not a');
  lines.push('single-artifact certification and must be resolved.');
}
lines.push('');
lines.push('## Summary');
lines.push('');
lines.push(`| Status | Count |`);
lines.push(`| --- | --- |`);
for (const [k, v] of Object.entries(counts)) lines.push(`| ${k} | ${v} |`);
lines.push(`| **Total** | **${rows.length}** |`);
lines.push('');
lines.push('## Assessment');
lines.push('');
lines.push('| Domain | Game | Parent task | Identity | Review note | Status | Basis |');
lines.push('| --- | --- | --- | --- | --- | --- | --- |');
for (const r of rows) {
  lines.push(`| ${r.domain} | \`${r.game}\` | ${r.parentTask} | ${r.identity} | ${r.note} | **${r.status}** | ${r.reason} |`);
}
lines.push('');
lines.push('## What a NOT VALIDATED row means');
lines.push('');
lines.push('It means the check did not establish the required states. It is **not** a');
lines.push('claim that the game is broken, and **not** a pass. Per the change spec a');
lines.push('parent task is checked only when its own linked evidence satisfies it, so a');
lines.push('`NOT VALIDATED` row leaves the corresponding parent task unchecked.');
lines.push('');

writeFileSync(path.join(EV, 'ASSESSMENT.md'), `${lines.join('\n')}\n`, 'utf8');
writeFileSync(
  path.join(EV, 'assessment.json'),
  `${JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      apk: graded.apk,
      terminalApk: terminalIdentity?.terminalApkSha256 ?? null,
      terminalSource: terminalIdentity?.terminalSourceSha ?? null,
      mixedArtifactRows: graded.disagreement.length > 0,
      counts,
      rows,
    },
    null,
    2,
  )}\n`,
  'utf8',
);
console.log('assessment rows:', rows.length);
console.log('counts:', JSON.stringify(counts));
for (const r of rows.filter((x) => x.status === 'PASS')) console.log('  PASS', r.game);
