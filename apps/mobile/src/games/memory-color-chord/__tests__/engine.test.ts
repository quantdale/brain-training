import { describe, expect, it } from '@jest/globals';
import { createRng, type DifficultyLevel } from '@/sdk';

import {
  CHIME_ADAPTIVE_LEVELS,
  CHIME_ADAPTIVE_START_LEVEL,
  CHIME_PADS,
  GAME_ID,
  SCORING_VERSION,
  chimeSequenceReducer,
  computeChimeAdaptiveChallengeRating,
  computePointsForCorrectRound,
  computeSessionSummary,
  createChimeStaircase,
  createEmptyStats,
  createInitialChimeSequenceState,
  difficultyConfigFor,
  generateAdaptiveChimeRound,
  generateChimeSequence,
  generateChimeSession,
  getChimeAdaptiveLevel,
  padsForCount,
  stepChimeStaircase,
  type ChimePadCount,
  type ChimeRound,
  type ChimeSequenceState,
} from '../engine';
import { versionToNumber } from '../versions';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function assertSequenceInvariants(
  sequence: readonly number[],
  expectedLength: number,
  padCount: ChimePadCount,
) {
  expect(sequence.length).toBe(expectedLength);
  for (let i = 0; i < sequence.length; i += 1) {
    const pad = sequence[i];
    expect(Number.isInteger(pad)).toBe(true);
    expect(pad).toBeGreaterThanOrEqual(0);
    expect(pad).toBeLessThan(padCount);
    if (i >= 2) {
      const isTripleRepeat = pad === sequence[i - 1] && pad === sequence[i - 2];
      expect(isTripleRepeat).toBe(false);
    }
  }
}

function assertRoundInvariants(round: ChimeRound) {
  expect(round.padCount === 4 || round.padCount === 6).toBe(true);
  expect(round.pulseMs).toBeGreaterThanOrEqual(360);
  expect(round.gapMs).toBeGreaterThanOrEqual(140);
  assertSequenceInvariants(round.sequence, round.sequenceLength, round.padCount);
}

function advanceShowingToInput(initial: ChimeSequenceState, startNow: number): {
  state: ChimeSequenceState;
  now: number;
} {
  let state = initial;
  let now = startNow;
  let guard = 0;
  while (state.phase === 'showing') {
    guard += 1;
    expect(guard).toBeLessThan(40);
    now += 200;
    state = chimeSequenceReducer(state, { type: 'pulse-step', nowMs: now });
  }
  expect(state.phase).toBe('input');
  return { state, now };
}

function runAdaptiveReducerSession(seed: string, answerCorrectly: boolean): ChimeSequenceState {
  let state = createInitialChimeSequenceState();
  state = chimeSequenceReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = chimeSequenceReducer(state, {
    type: 'start-session',
    sessionId: 'sim-chime-session',
    startedAtMs: now,
    nowMs: now,
    seed,
  });

  const planned = state.config.rounds;
  for (let i = 0; i < planned; i += 1) {
    const round = state.rounds[state.roundIndex];
    expect(round).toBeDefined();
    assertRoundInvariants(round);

    const stepped = advanceShowingToInput(state, now);
    state = stepped.state;
    now = stepped.now;

    if (answerCorrectly) {
      for (const padId of round.sequence) {
        now += 180;
        state = chimeSequenceReducer(state, { type: 'press-pad', padId, nowMs: now });
      }
    } else {
      const wrongPad = (round.sequence[0] + 1) % round.padCount;
      now += 180;
      state = chimeSequenceReducer(state, { type: 'press-pad', padId: wrongPad, nowMs: now });
    }

    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.kind).toBe(answerCorrectly ? 'correct' : 'wrong');

    now += 800;
    state = chimeSequenceReducer(state, { type: 'advance-round', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('versions, pad catalog, and difficulty profiles', () => {
    it('exports packed version numbers, 6 distinct pads, and valid configs for all 5 levels', () => {
      expect(SCORING_VERSION).toBe('1.0.0');
      expect(versionToNumber('1.0.0')).toBeGreaterThan(0);

      expect(CHIME_PADS).toHaveLength(6);
      expect(new Set(CHIME_PADS.map((p) => p.shape)).size).toBe(6);
      expect(CHIME_PADS.map((p) => p.numeral)).toEqual(['1', '2', '3', '4', '5', '6']);
      expect(padsForCount(4)).toHaveLength(4);
      expect(padsForCount(6)).toHaveLength(6);

      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(cfg.rounds).toBeGreaterThanOrEqual(6);
        expect(cfg.rounds).toBeLessThanOrEqual(8);
        expect(cfg.padCount === 4 || cfg.padCount === 6).toBe(true);
        expect(cfg.startLength).toBeGreaterThanOrEqual(3);
        expect(cfg.maxLength).toBeGreaterThanOrEqual(cfg.startLength);
        expect(cfg.pulseMs).toBeGreaterThanOrEqual(360);
        expect(cfg.gapMs).toBeGreaterThanOrEqual(140);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }

      expect(difficultyConfigFor('easy').rounds).toBe(6);
      expect(difficultyConfigFor('normal').rounds).toBe(6);
      expect(difficultyConfigFor('hard').rounds).toBe(7);
      expect(difficultyConfigFor('expert').rounds).toBe(8);
      expect(difficultyConfigFor('adaptive').rounds).toBe(7);
    });
  });

  describe('deterministic chord generation with repeats allowed', () => {
    it('allows consecutive double repeats while never emitting 3+ identical consecutive taps', () => {
      let doubleRepeatCount = 0;

      for (let s = 0; s < 200; s += 1) {
        const rng = createRng(`chime-stress-${s}`);
        const padCount: ChimePadCount = s % 2 === 0 ? 4 : 6;
        const length = 3 + (s % 6);
        const seq = generateChimeSequence(rng, length, padCount);
        assertSequenceInvariants(seq, length, padCount);

        for (let i = 1; i < seq.length; i += 1) {
          if (seq[i] === seq[i - 1]) {
            doubleRepeatCount += 1;
          }
        }
      }

      // Consecutive repeats must naturally appear across 200 seeded draws.
      expect(doubleRepeatCount).toBeGreaterThan(20);
    });

    it('produces identical sessions for the same seed and distinct sessions for different seeds', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateChimeSession('chime-seed-a', level);
        const second = generateChimeSession('chime-seed-a', level);
        const other = generateChimeSession('chime-seed-b', level);

        expect(first).toEqual(second);
        expect(first.rounds.length).toBe(first.config.rounds);
        expect(first.rounds.map((r) => r.sequence.join(''))).not.toEqual(
          other.rounds.map((r) => r.sequence.join('')),
        );

        for (const round of first.rounds) {
          assertRoundInvariants(round);
        }
      }
    });

    it('generates deterministic single adaptive rounds matching tier padCount and pacing', () => {
      const r0a = generateAdaptiveChimeRound('adapt-seed', 0, CHIME_ADAPTIVE_START_LEVEL);
      const r0b = generateAdaptiveChimeRound('adapt-seed', 0, CHIME_ADAPTIVE_START_LEVEL);
      expect(r0a).toEqual(r0b);
      expect(r0a.padCount).toBe(4);
      expect(r0a.sequenceLength).toBe(5);
      expect(r0a.pulseMs).toBe(480);
      expect(r0a.gapMs).toBe(180);
      assertRoundInvariants(r0a);

      const lvl3 = generateAdaptiveChimeRound('adapt-seed', 2, 3);
      expect(lvl3.padCount).toBe(6);
      expect(lvl3.sequenceLength).toBe(5);
      assertRoundInvariants(lvl3);

      const lvl6 = generateAdaptiveChimeRound('adapt-seed', 6, 6);
      expect(lvl6.padCount).toBe(6);
      expect(lvl6.sequenceLength).toBe(8);
      expect(lvl6.pulseMs).toBe(360);
      expect(lvl6.gapMs).toBe(140);
      assertRoundInvariants(lvl6);
    });
  });

  describe('real 7-level 2-up / 1-down adaptive staircase', () => {
    it('matches the exact 7-tier table and 2-up/1-down transition rules', () => {
      expect(CHIME_ADAPTIVE_LEVELS).toEqual([
        { level: 0, padCount: 4, sequenceLength: 3, pulseMs: 600, gapMs: 220, challengeRating: 0.16 },
        { level: 1, padCount: 4, sequenceLength: 4, pulseMs: 540, gapMs: 200, challengeRating: 0.3 },
        { level: 2, padCount: 4, sequenceLength: 5, pulseMs: 480, gapMs: 180, challengeRating: 0.46 },
        { level: 3, padCount: 6, sequenceLength: 5, pulseMs: 460, gapMs: 170, challengeRating: 0.62 },
        { level: 4, padCount: 6, sequenceLength: 6, pulseMs: 420, gapMs: 160, challengeRating: 0.76 },
        { level: 5, padCount: 6, sequenceLength: 7, pulseMs: 390, gapMs: 150, challengeRating: 0.88 },
        { level: 6, padCount: 6, sequenceLength: 8, pulseMs: 360, gapMs: 140, challengeRating: 1.0 },
      ]);
      expect(getChimeAdaptiveLevel(-3).level).toBe(0);
      expect(getChimeAdaptiveLevel(99).level).toBe(6);

      let s = createChimeStaircase(2);
      s = stepChimeStaircase(s, true);
      expect(s.level).toBe(2);
      expect(s.consecutivePasses).toBe(1);

      s = stepChimeStaircase(s, true);
      expect(s.level).toBe(3);
      expect(s.consecutivePasses).toBe(0);

      s = stepChimeStaircase(s, false);
      expect(s.level).toBe(2);
      expect(s.consecutivePasses).toBe(0);

      let floor = createChimeStaircase(0);
      floor = stepChimeStaircase(floor, false);
      expect(floor.level).toBe(0);

      let ceiling = createChimeStaircase(6);
      ceiling = stepChimeStaircase(ceiling, true);
      ceiling = stepChimeStaircase(ceiling, true);
      expect(ceiling.level).toBe(6);
    });

    it('climbs from 4 pads to 6 pads on high accuracy and drops on low accuracy', () => {
      const high = runAdaptiveReducerSession('adaptive-chime-7', true);
      const low = runAdaptiveReducerSession('adaptive-chime-7', false);

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');

      expect(high.adaptiveLevel).toBe(5);
      expect(low.adaptiveLevel).toBe(0);

      // High run starts at 4 pads (level 2) and scales to 6 pads (level 3+).
      expect(high.rounds[0].padCount).toBe(4);
      expect(high.rounds[high.rounds.length - 1].padCount).toBe(6);
      expect(high.rounds[high.rounds.length - 1].sequenceLength).toBeGreaterThan(
        low.rounds[low.rounds.length - 1].sequenceLength,
      );
      expect(high.stats.maxChainCleared).toBe(7);
      expect(high.stats.perfectRounds).toBe(7);
      expect(low.stats.maxChainCleared).toBe(0);
      expect(low.stats.perfectRounds).toBe(0);

      // Live challengeRating is dynamically computed and diverges sharply.
      expect(high.config.challengeRating).toBeGreaterThan(0.75);
      expect(high.config.challengeRating).toBeLessThanOrEqual(1);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(0.16);
      expect(low.config.challengeRating).toBeLessThan(0.25);
      expect(high.config.challengeRating).toBeGreaterThan(low.config.challengeRating);

      expect(computeChimeAdaptiveChallengeRating(6, [2, 3, 4, 5, 6])).toBeGreaterThan(0.85);
      expect(computeChimeAdaptiveChallengeRating(0, [2, 1, 0, 0, 0])).toBeLessThan(0.25);
    });
  });

  describe('reducer mechanics, immediate miss, pause safety, and scoring bounds', () => {
    it('immediately ends round on wrong pad, ignores out-of-range pads, and preserves recall timing across pause/resume', () => {
      let state = createInitialChimeSequenceState();
      state = chimeSequenceReducer(state, {
        type: 'start-session',
        sessionId: 'pause-chime',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'chime-pause',
      });

      const showDone = advanceShowingToInput(state, 1_000);
      state = showDone.state;
      const inputOpenAt = showDone.now;
      const round0 = state.rounds[0];

      // Out-of-range pad (pad 4 on a 4-pad round) is ignored.
      const beforeInvalid = state;
      state = chimeSequenceReducer(state, {
        type: 'press-pad',
        padId: 4,
        nowMs: inputOpenAt + 120,
      });
      expect(state).toBe(beforeInvalid);

      // Pause 450ms into input, ignore presses while paused, resume 25s later.
      state = chimeSequenceReducer(state, { type: 'pause', nowMs: inputOpenAt + 450 });
      expect(state.paused).toBe(true);
      const pausedSnap = state;
      state = chimeSequenceReducer(state, {
        type: 'press-pad',
        padId: round0.sequence[0],
        nowMs: inputOpenAt + 900,
      });
      expect(state).toBe(pausedSnap);

      state = chimeSequenceReducer(state, { type: 'resume', nowMs: inputOpenAt + 25_450 });
      expect(state.paused).toBe(false);

      // Complete round 0 cleanly.
      let now = inputOpenAt + 25_450;
      for (const padId of round0.sequence) {
        now += 100;
        state = chimeSequenceReducer(state, { type: 'press-pad', padId, nowMs: now });
      }
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('correct');
      expect(state.lastFeedback?.recallMs).toBe(450 + round0.sequence.length * 100);
      expect(state.stats.perfectRounds).toBe(1);
      expect(state.stats.maxChainCleared).toBe(round0.sequenceLength);

      // Advance to round 1, match step 0, then tap wrong pad on step 1 -> immediate miss.
      state = chimeSequenceReducer(state, { type: 'advance-round', nowMs: now + 700 });
      const round1Show = advanceShowingToInput(state, now + 700);
      state = round1Show.state;
      const round1 = state.rounds[1];

      state = chimeSequenceReducer(state, {
        type: 'press-pad',
        padId: round1.sequence[0],
        nowMs: round1Show.now + 150,
      });
      expect(state.phase).toBe('input');

      const wrongPad = (round1.sequence[1] + 1) % round1.padCount;
      state = chimeSequenceReducer(state, {
        type: 'press-pad',
        padId: wrongPad,
        nowMs: round1Show.now + 300,
      });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('wrong');
      expect(state.lastFeedback?.expectedPadId).toBe(round1.sequence[1]);
      expect(state.lastFeedback?.wrongPadId).toBe(wrongPad);
      expect(state.lastFeedback?.failedAtStep).toBe(1);
    });

    it('awards 6-pad bonus and keeps normalizedResult strictly within [0, 1]', () => {
      const fourPadRound: ChimeRound = {
        index: 0,
        padCount: 4,
        sequenceLength: 5,
        pulseMs: 480,
        gapMs: 180,
        sequence: [0, 2, 2, 1, 3],
      };
      const sixPadRound: ChimeRound = {
        ...fourPadRound,
        padCount: 6,
        sequence: [0, 4, 4, 2, 5],
      };

      expect(
        computePointsForCorrectRound(sixPadRound, 2) - computePointsForCorrectRound(fourPadRound, 2),
      ).toBe(35);

      const cfg = difficultyConfigFor('hard');
      const cases = [
        computeSessionSummary(createEmptyStats(), cfg),
        computeSessionSummary(
          {
            ...createEmptyStats(),
            roundsPlayed: cfg.rounds,
            perfectRounds: cfg.rounds,
            maxChainCleared: cfg.maxLength,
            stepsMatched: cfg.rounds * cfg.maxLength,
            totalSteps: cfg.rounds * cfg.maxLength,
            bestStreak: cfg.rounds,
          },
          cfg,
        ),
        computeSessionSummary(
          {
            ...createEmptyStats(),
            roundsPlayed: cfg.rounds,
            perfectRounds: 0,
            missedRounds: cfg.rounds,
            stepsMatched: 0,
            totalSteps: cfg.rounds * cfg.startLength,
          },
          cfg,
        ),
        computeSessionSummary(createEmptyStats(), cfg, 1.4),
        computeSessionSummary(createEmptyStats(), cfg, -0.3),
      ];

      for (const summary of cases) {
        expect(Number.isFinite(summary.normalizedResult)).toBe(true);
        expect(summary.normalizedResult).toBeGreaterThanOrEqual(0);
        expect(summary.normalizedResult).toBeLessThanOrEqual(1);
      }

      expect(cases[0].normalizedResult).toBe(0);
      expect(cases[1].normalizedResult).toBeCloseTo(1, 10);
      expect(cases[2].normalizedResult).toBe(0);
      expect(cases[3].normalizedResult).toBe(1);
      expect(cases[4].normalizedResult).toBe(0);
    });
  });
});
