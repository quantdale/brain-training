import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  LEVEL_SCHEMAS,
  SCORING_VERSION,
  SYLLOGISM_ADAPTIVE_LEVELS,
  SYLLOGISM_ADAPTIVE_START_LEVEL,
  TERM_TRIPLES,
  TERM_VENN_MASKS,
  buildTutorialRound,
  computeSessionSummary,
  computeSyllogismAdaptiveChallengeRating,
  createInitialLogicGateState,
  createSyllogismAdaptiveStaircase,
  difficultyConfigFor,
  evaluatePropositionOnMask,
  generateAdaptiveSyllogismRound,
  generateSyllogismSession,
  getSyllogismAdaptiveLevel,
  logicGateReducer,
  stepSyllogismAdaptiveStaircase,
  verifySyllogismFormally,
  type CategoricalProposition,
} from '../engine';
import { versionToNumber } from '../versions';

function maxConsecutiveIdentical(values: readonly boolean[]): number {
  let best = 0;
  let run = 0;
  let prev: boolean | null = null;
  for (const v of values) {
    if (v === prev) {
      run += 1;
    } else {
      run = 1;
      prev = v;
    }
    if (run > best) best = run;
  }
  return best;
}

/** Independent Boolean-domain verifier (empty term sets allowed) to verify zero existential ambiguity. */
function isBooleanDomainValid(
  p1: CategoricalProposition,
  p2: CategoricalProposition,
  conclusion: CategoricalProposition,
): boolean {
  for (let mask = 0; mask <= 255; mask += 1) {
    if (
      evaluatePropositionOnMask(p1, mask) &&
      evaluatePropositionOnMask(p2, mask) &&
      !evaluatePropositionOnMask(conclusion, mask)
    ) {
      return false;
    }
  }
  return true;
}

describe('Logic Gate engine — formal Venn syllogism solver & generator', () => {
  it('exposes canonical provenance versions, difficulty configs, and 6 adaptive levels', () => {
    expect(GAME_ID).toBe('logic-syllogism-check');
    expect(GAME_VERSION).toBe('1.0.0');
    expect(GENERATOR_VERSION).toBe('1.0.0');
    expect(SCORING_VERSION).toBe('1.0.0');
    expect(versionToNumber('1.0.0')).toBeGreaterThan(0);
    expect(TERM_TRIPLES.length).toBeGreaterThanOrEqual(18);

    const expectedRounds: Record<DifficultyLevel, number> = {
      easy: 10,
      normal: 12,
      hard: 14,
      expert: 16,
      adaptive: 12,
    };
    const levels: DifficultyLevel[] = ['easy', 'normal', 'hard', 'expert', 'adaptive'];
    for (const lvl of levels) {
      const cfg = difficultyConfigFor(lvl);
      expect(cfg.level).toBe(lvl);
      expect(cfg.rounds).toBe(expectedRounds[lvl]);
      expect(cfg.challengeRating).toBeGreaterThanOrEqual(0);
      expect(cfg.challengeRating).toBeLessThanOrEqual(1);
    }

    expect(SYLLOGISM_ADAPTIVE_LEVELS).toHaveLength(6);
    expect(SYLLOGISM_ADAPTIVE_START_LEVEL).toBe(2);
    expect(SYLLOGISM_ADAPTIVE_LEVELS.map((l) => l.roundTimeMs)).toEqual([
      12000, 11000, 10500, 10000, 9500, 8500,
    ]);
    expect(SYLLOGISM_ADAPTIVE_LEVELS.map((l) => l.challengeRating)).toEqual([
      0.16, 0.34, 0.5, 0.66, 0.82, 1.0,
    ]);
  });

  it('formally verifies classic valid syllogisms and catches classic fallacies via 255-mask Venn search', () => {
    // Valid Barbara: ALL A are B, ALL B are C -> ALL A are C
    const barbara = verifySyllogismFormally(
      { quantifier: 'ALL', subject: 0, predicate: 1 },
      { quantifier: 'ALL', subject: 1, predicate: 2 },
      { quantifier: 'ALL', subject: 0, predicate: 2 },
    );
    expect(barbara.valid).toBe(true);
    expect(barbara.satisfiablePremises).toBe(true);
    expect(barbara.counterexampleMask).toBeNull();
    expect(barbara.reason).toContain('Barbara');

    // Valid Celarent: ALL A are B, NO B are C -> NO A are C
    const celarent = verifySyllogismFormally(
      { quantifier: 'ALL', subject: 0, predicate: 1 },
      { quantifier: 'NO', subject: 1, predicate: 2 },
      { quantifier: 'NO', subject: 0, predicate: 2 },
    );
    expect(celarent.valid).toBe(true);

    // Valid Ferio: NO B are C, SOME A are B -> SOME A are NOT C
    const ferio = verifySyllogismFormally(
      { quantifier: 'NO', subject: 1, predicate: 2 },
      { quantifier: 'SOME', subject: 0, predicate: 1 },
      { quantifier: 'SOME_NOT', subject: 0, predicate: 2 },
    );
    expect(ferio.valid).toBe(true);

    // Invalid Exclusive Premises trap: NO A are B, NO B are C -> NO A are C
    const exclusiveTrap = verifySyllogismFormally(
      { quantifier: 'NO', subject: 0, predicate: 1 },
      { quantifier: 'NO', subject: 1, predicate: 2 },
      { quantifier: 'NO', subject: 0, predicate: 2 },
    );
    expect(exclusiveTrap.valid).toBe(false);
    expect(exclusiveTrap.counterexampleMask).not.toBeNull();
    expect(exclusiveTrap.reason.toLowerCase()).toContain('exclusive');

    // Invalid Undistributed Middle: ALL A are B, ALL C are B -> SOME A are C
    const undist = verifySyllogismFormally(
      { quantifier: 'ALL', subject: 0, predicate: 1 },
      { quantifier: 'ALL', subject: 2, predicate: 1 },
      { quantifier: 'SOME', subject: 0, predicate: 2 },
    );
    expect(undist.valid).toBe(false);
    expect(undist.counterexampleMask).not.toBeNull();
    expect(undist.reason.toLowerCase()).toContain('undistributed');

    // Contradictory premises: ALL A are B & NO A are B (with non-empty A) -> unsatisfiable -> not valid
    const contradictory = verifySyllogismFormally(
      { quantifier: 'ALL', subject: 0, predicate: 1 },
      { quantifier: 'NO', subject: 0, predicate: 1 },
      { quantifier: 'ALL', subject: 0, predicate: 2 },
    );
    expect(contradictory.satisfiablePremises).toBe(false);
    expect(contradictory.valid).toBe(false);
  });

  it('proves every curated schema across all 6 levels matches formal Venn + Boolean validity with valid countermodels', () => {
    expect(LEVEL_SCHEMAS).toHaveLength(6);

    for (let level = 0; level < LEVEL_SCHEMAS.length; level += 1) {
      const schemas = LEVEL_SCHEMAS[level];
      const validSchemas = schemas.filter((s) => s.expectedValid);
      const invalidSchemas = schemas.filter((s) => !s.expectedValid);
      expect(validSchemas.length).toBeGreaterThanOrEqual(4);
      expect(invalidSchemas.length).toBeGreaterThanOrEqual(4);

      for (const schema of schemas) {
        const result = verifySyllogismFormally(schema.p1, schema.p2, schema.conclusion);
        expect(result.satisfiablePremises).toBe(true);
        expect(result.valid).toBe(schema.expectedValid);
        // Zero existential-import ambiguity: Boolean validity agrees on every gameplay schema.
        expect(isBooleanDomainValid(schema.p1, schema.p2, schema.conclusion)).toBe(
          schema.expectedValid,
        );

        if (!result.valid) {
          const cm = result.counterexampleMask!;
          expect(cm).toBeGreaterThan(0);
          expect(cm & TERM_VENN_MASKS[0]).not.toBe(0);
          expect(cm & TERM_VENN_MASKS[1]).not.toBe(0);
          expect(cm & TERM_VENN_MASKS[2]).not.toBe(0);
          expect(evaluatePropositionOnMask(schema.p1, cm)).toBe(true);
          expect(evaluatePropositionOnMask(schema.p2, cm)).toBe(true);
          expect(evaluatePropositionOnMask(schema.conclusion, cm)).toBe(false);
        }
      }
    }
  });

  it('verifies both interactive tutorial rounds formally', () => {
    const step0 = buildTutorialRound(0);
    expect(step0.isValid).toBe(true);
    expect(step0.correctChoice).toBe('valid');
    expect(step0.verification.valid).toBe(true);

    const step1 = buildTutorialRound(1);
    expect(step1.isValid).toBe(false);
    expect(step1.correctChoice).toBe('invalid');
    expect(step1.verification.valid).toBe(false);
  });

  it('generates deterministic, balanced (~50/50) sessions with never 3+ identical answers in a row', () => {
    const seeds = ['alpha', 'beta', 'gamma', 'delta', '42', '2026', 'gate-7', 'astrolabe-9'];
    const difficulties: DifficultyLevel[] = ['easy', 'normal', 'hard', 'expert'];

    for (const diff of difficulties) {
      for (const seed of seeds) {
        const runA = generateSyllogismSession(seed, diff);
        const runB = generateSyllogismSession(seed, diff);
        expect(runA).toEqual(runB);
        expect(runA.rounds).toHaveLength(runA.config.rounds);

        const flags = runA.rounds.map((r) => r.isValid);
        const validCount = flags.filter(Boolean).length;
        expect(validCount).toBe(Math.floor(runA.config.rounds / 2));
        expect(maxConsecutiveIdentical(flags)).toBeLessThanOrEqual(2);

        for (const round of runA.rounds) {
          const check = verifySyllogismFormally(
            round.p1.proposition,
            round.p2.proposition,
            round.conclusion.proposition,
          );
          expect(check.valid).toBe(round.isValid);
          expect(round.correctChoice).toBe(check.valid ? 'valid' : 'invalid');
        }
      }
    }

    // Also verify adaptive round sequence respects anti-3-run and ~50/50 balance.
    for (const seed of seeds) {
      const history: boolean[] = [];
      let lastSchemaId: string | null = null;
      for (let i = 0; i < 12; i += 1) {
        const lvl = i % 6;
        const round = generateAdaptiveSyllogismRound(seed, i, lvl, history, lastSchemaId);
        expect(round.timeLimitMs).toBe(getSyllogismAdaptiveLevel(lvl).roundTimeMs);
        history.push(round.isValid);
        lastSchemaId = round.schemaId;
      }
      expect(maxConsecutiveIdentical(history)).toBeLessThanOrEqual(2);
      const validCount = history.filter(Boolean).length;
      expect(validCount).toBeGreaterThanOrEqual(4);
      expect(validCount).toBeLessThanOrEqual(8);
    }
  });

  it('runs a real 2-up / 1-down discrete adaptive staircase via @/sdk/adaptive', () => {
    let staircase = createSyllogismAdaptiveStaircase(SYLLOGISM_ADAPTIVE_START_LEVEL);
    expect(staircase.level).toBe(2);

    // 1st correct keeps level 2.
    staircase = stepSyllogismAdaptiveStaircase(staircase, true);
    expect(staircase.level).toBe(2);
    expect(staircase.consecutivePasses).toBe(1);

    // 2nd consecutive correct steps up 2 -> 3.
    staircase = stepSyllogismAdaptiveStaircase(staircase, true);
    expect(staircase.level).toBe(3);
    expect(staircase.consecutivePasses).toBe(0);

    // 1 miss steps down immediately 3 -> 2.
    staircase = stepSyllogismAdaptiveStaircase(staircase, false);
    expect(staircase.level).toBe(2);

    // Repeated misses clamp at 0.
    for (let i = 0; i < 6; i += 1) {
      staircase = stepSyllogismAdaptiveStaircase(staircase, false);
    }
    expect(staircase.level).toBe(0);

    // High vs low adaptive challenge ratings reflect settled tier.
    const highRating = computeSyllogismAdaptiveChallengeRating(5, [2, 2, 3, 3, 4, 4, 5, 5, 5, 5, 5, 5]);
    const lowRating = computeSyllogismAdaptiveChallengeRating(0, [2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(highRating).toBeGreaterThan(0.8);
    expect(highRating).toBeLessThanOrEqual(1);
    expect(lowRating).toBeLessThan(0.28);
    expect(lowRating).toBeGreaterThanOrEqual(0.16);
  });

  it('handles pause/resume clock freezing, timeouts, and adaptive progression in the reducer', () => {
    let state = createInitialLogicGateState();
    state = logicGateReducer(state, { type: 'select-difficulty', level: 'adaptive' });
    state = logicGateReducer(state, {
      type: 'start-session',
      sessionId: 'sess-1',
      startedAtMs: 1000,
      nowMs: 1000,
      seed: 'reducer-seed',
    });

    expect(state.phase).toBe('playing');
    expect(state.rounds).toHaveLength(1);
    const r0 = state.rounds[0];

    // Pause freezes remaining time.
    state = logicGateReducer(state, { type: 'pause', nowMs: 4000 });
    expect(state.paused).toBe(true);
    const frozen = state.roundRemainingMs;
    expect(frozen).toBe(r0.timeLimitMs - 3000);

    // Resume after 10 seconds preserves frozen remaining time.
    state = logicGateReducer(state, { type: 'resume', nowMs: 14000 });
    expect(state.paused).toBe(false);
    expect(state.roundDeadlineMs).toBe(14000 + frozen);

    // Answer correctly -> feedback phase, score increases.
    state = logicGateReducer(state, {
      type: 'answer',
      choice: r0.correctChoice,
      nowMs: 15000,
    });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.kind).toBe('correct');
    expect(state.stats.correctCount).toBe(1);
    expect(state.stats.score).toBeGreaterThan(0);

    // Advance generates next adaptive round dynamically.
    state = logicGateReducer(state, { type: 'advance-round', nowMs: 16000 });
    expect(state.phase).toBe('playing');
    expect(state.roundIndex).toBe(1);
    expect(state.rounds).toHaveLength(2);

    // Timeout steps staircase down from 2 -> 1.
    state = logicGateReducer(state, { type: 'round-timeout', nowMs: 40000 });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.kind).toBe('timeout');
    expect(state.staircase.level).toBe(1);

    const summary = computeSessionSummary(state.stats, state.config);
    expect(summary.accuracy).toBe(0.5);
    expect(summary.normalizedResult).toBeGreaterThan(0);
    expect(summary.normalizedResult).toBeLessThanOrEqual(1);
  });
});
