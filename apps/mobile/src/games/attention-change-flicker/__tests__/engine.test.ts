import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  FLICKER_ADAPTIVE_LEVELS,
  FLICKER_ADAPTIVE_START_LEVEL,
  FLICKER_MASK_MS,
  GAME_ID,
  WRONG_TAP_PENALTY,
  areTilesEqual,
  areTilesVisiblyDifferent,
  computeFlickerAdaptiveChallengeRating,
  computeSessionSummary,
  createFlickerStaircase,
  createInitialFlickerWatchState,
  difficultyConfigFor,
  flickerWatchReducer,
  generateAdaptiveFlickerRound,
  generateFlickerSession,
  getFlickerAdaptiveLevel,
  isAsymmetricRotatableShape,
  resolveFlickerCycle,
  stepFlickerAdaptiveStaircase,
  type FlickerRound,
  type FlickerWatchState,
} from '../engine';
import { SCORING_VERSION, versionToNumber } from '../versions';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function assertRoundInvariants(round: FlickerRound) {
  const totalCells = round.gridSize * round.gridSize;
  expect(round.gridSize === 3 || round.gridSize === 4).toBe(true);
  expect(round.frameA.length).toBe(totalCells);
  expect(round.frameB.length).toBe(totalCells);
  expect(round.changedIndex).toBeGreaterThanOrEqual(0);
  expect(round.changedIndex).toBeLessThan(totalCells);
  expect(round.allowedChanges).toContain(round.changeKind);
  expect(round.maskMs).toBe(FLICKER_MASK_MS);
  expect(round.frameMs).toBeGreaterThanOrEqual(520);
  expect(round.roundLimitMs).toBeGreaterThanOrEqual(7_500);

  let diffCount = 0;
  for (let i = 0; i < totalCells; i += 1) {
    const a = round.frameA[i];
    const b = round.frameB[i];

    // Non-rotatable shapes never carry hidden rotation state.
    if (!isAsymmetricRotatableShape(a.shape)) {
      expect(a.rotationDeg).toBe(0);
    }
    if (!isAsymmetricRotatableShape(b.shape)) {
      expect(b.rotationDeg).toBe(0);
    }

    if (i === round.changedIndex) {
      diffCount += 1;
      expect(areTilesEqual(a, b)).toBe(false);
      expect(areTilesVisiblyDifferent(a, b)).toBe(true);

      if (round.changeKind === 'color-shape') {
        expect(b.shape).not.toBe(a.shape);
        expect(b.colorIndex).not.toBe(a.colorIndex);
        expect(b.hollow).toBe(a.hollow);
      } else if (round.changeKind === 'shape') {
        expect(b.shape).not.toBe(a.shape);
        expect(b.colorIndex).toBe(a.colorIndex);
        expect(b.hollow).toBe(a.hollow);
      } else if (round.changeKind === 'hollow') {
        expect(b.shape).toBe(a.shape);
        expect(b.colorIndex).toBe(a.colorIndex);
        expect(b.rotationDeg).toBe(a.rotationDeg);
        expect(b.hollow).toBe(!a.hollow);
      } else if (round.changeKind === 'rotation') {
        // Rotation changes must use an asymmetric rotatable shape so the turn visibly differs.
        expect(isAsymmetricRotatableShape(a.shape)).toBe(true);
        expect(b.shape).toBe(a.shape);
        expect(b.colorIndex).toBe(a.colorIndex);
        expect(b.hollow).toBe(a.hollow);
        const delta = (b.rotationDeg - a.rotationDeg + 360) % 360;
        expect(delta === 90 || delta === 180).toBe(true);
      }
    } else {
      expect(areTilesEqual(a, b)).toBe(true);
      expect(areTilesVisiblyDifferent(a, b)).toBe(false);
    }
  }

  expect(diffCount).toBe(1);
}

function runAdaptiveReducerSession(
  seed: string,
  outcome: 'clean' | 'wrong' | 'timeout',
): FlickerWatchState {
  let state = createInitialFlickerWatchState();
  state = flickerWatchReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = flickerWatchReducer(state, {
    type: 'start-session',
    sessionId: 'sim-flicker',
    startedAtMs: now,
    nowMs: now,
    seed,
  });

  const planned = state.config.rounds;
  for (let i = 0; i < planned; i += 1) {
    const round = state.rounds[state.roundIndex];
    expect(round).toBeDefined();
    assertRoundInvariants(round);

    if (outcome === 'timeout') {
      now += round.roundLimitMs;
      state = flickerWatchReducer(state, { type: 'round-timeout', nowMs: now });
    } else if (outcome === 'clean') {
      now += round.frameMs + round.maskMs + 220;
      state = flickerWatchReducer(state, {
        type: 'tap-tile',
        tileIndex: round.changedIndex,
        nowMs: now,
      });
    } else {
      const wrongIdx = (round.changedIndex + 1) % round.frameA.length;
      now += 650;
      state = flickerWatchReducer(state, {
        type: 'tap-tile',
        tileIndex: wrongIdx,
        nowMs: now,
      });
    }

    expect(state.phase).toBe('feedback');
    now += 800;
    state = flickerWatchReducer(state, { type: 'advance-round', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('versions and difficulty configs', () => {
    it('exports canonical scoring version and packed version numbers', () => {
      expect(SCORING_VERSION).toBe('1.0.0');
      expect(versionToNumber('1.0.0')).toBeGreaterThan(0);
      expect(versionToNumber(null)).toBe(0);
    });

    it('defines valid finite configs for all 5 difficulty levels', () => {
      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(cfg.maskMs).toBe(FLICKER_MASK_MS);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }

      expect(difficultyConfigFor('easy').rounds).toBe(8);
      expect(difficultyConfigFor('normal').rounds).toBe(10);
      expect(difficultyConfigFor('hard').rounds).toBe(12);
      expect(difficultyConfigFor('expert').rounds).toBe(12);
      expect(difficultyConfigFor('adaptive').rounds).toBe(10);
    });

    it('matches all 7 discrete adaptive staircase level parameters (0..6)', () => {
      expect(FLICKER_ADAPTIVE_LEVELS).toHaveLength(7);
      expect(FLICKER_ADAPTIVE_START_LEVEL).toBe(2);
      expect(FLICKER_ADAPTIVE_LEVELS.map((l) => l.gridSize)).toEqual([
        3, 3, 3, 3, 4, 4, 4,
      ]);
      expect(FLICKER_ADAPTIVE_LEVELS.map((l) => l.changeTier)).toEqual([
        'dual-feature',
        'dual-feature',
        'single-feature',
        'single-feature',
        'rotation',
        'rotation',
        'rotation',
      ]);
      expect(FLICKER_ADAPTIVE_LEVELS[0].frameMs).toBe(820);
      expect(FLICKER_ADAPTIVE_LEVELS[6].frameMs).toBe(520);
      expect(FLICKER_ADAPTIVE_LEVELS[0].roundLimitMs).toBe(12_000);
      expect(FLICKER_ADAPTIVE_LEVELS[6].roundLimitMs).toBe(7_500);
      expect(FLICKER_ADAPTIVE_LEVELS[0].challengeRating).toBe(0.22);
      expect(FLICKER_ADAPTIVE_LEVELS[6].challengeRating).toBe(0.94);

      for (let i = 1; i < FLICKER_ADAPTIVE_LEVELS.length; i += 1) {
        expect(FLICKER_ADAPTIVE_LEVELS[i].frameMs).toBeLessThan(
          FLICKER_ADAPTIVE_LEVELS[i - 1].frameMs,
        );
        expect(FLICKER_ADAPTIVE_LEVELS[i].roundLimitMs).toBeLessThan(
          FLICKER_ADAPTIVE_LEVELS[i - 1].roundLimitMs,
        );
        expect(FLICKER_ADAPTIVE_LEVELS[i].challengeRating).toBeGreaterThan(
          FLICKER_ADAPTIVE_LEVELS[i - 1].challengeRating,
        );
      }
    });
  });

  describe('deterministic generation & single-cell change invariants', () => {
    it('guarantees exact 1-cell diff and determinism across all 5 difficulties', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateFlickerSession('flicker-seed-1', level);
        const second = generateFlickerSession('flicker-seed-1', level);
        const other = generateFlickerSession('flicker-seed-2', level);

        expect(first).toEqual(second);
        expect(first.rounds.length).toBe(first.config.rounds);
        expect(first.rounds.map((r) => r.changedIndex)).not.toEqual(
          other.rounds.map((r) => r.changedIndex),
        );

        for (const round of first.rounds) {
          assertRoundInvariants(round);
        }
      }
    });

    it('guarantees exact 1-cell diff and asymmetric rotation visibility across all 7 adaptive tiers and 50 seeds', () => {
      let rotationChecks = 0;
      for (const lvl of FLICKER_ADAPTIVE_LEVELS) {
        for (let s = 0; s < 50; s += 1) {
          const round = generateAdaptiveFlickerRound(`flicker-inv-${s}`, s % 10, lvl.level);
          expect(round.gridSize).toBe(lvl.gridSize);
          expect(round.frameMs).toBe(lvl.frameMs);
          expect(round.roundLimitMs).toBe(lvl.roundLimitMs);
          assertRoundInvariants(round);

          if (round.changeKind === 'rotation') {
            rotationChecks += 1;
            const tileA = round.frameA[round.changedIndex];
            const tileB = round.frameB[round.changedIndex];
            expect(tileA.shape).toBe('triangle');
            expect(tileB.shape).toBe('triangle');
            expect(tileA.rotationDeg).not.toBe(tileB.rotationDeg);
          }
        }
      }
      expect(rotationChecks).toBeGreaterThan(50);
    });
  });

  describe('flicker cycle timing & adaptive staircase', () => {
    it('cycles deterministically through Frame A -> Mask -> Frame B -> Mask -> Frame A', () => {
      const frameMs = 700;
      const maskMs = 160;
      // Cycle length = 2 * 700 + 2 * 160 = 1720ms
      expect(resolveFlickerCycle(0, frameMs, maskMs)).toEqual({
        displayFrame: 'frame-a',
        flickerCycles: 1,
      });
      expect(resolveFlickerCycle(699, frameMs, maskMs)).toEqual({
        displayFrame: 'frame-a',
        flickerCycles: 1,
      });
      expect(resolveFlickerCycle(700, frameMs, maskMs)).toEqual({
        displayFrame: 'mask',
        flickerCycles: 1,
      });
      expect(resolveFlickerCycle(859, frameMs, maskMs)).toEqual({
        displayFrame: 'mask',
        flickerCycles: 1,
      });
      expect(resolveFlickerCycle(860, frameMs, maskMs)).toEqual({
        displayFrame: 'frame-b',
        flickerCycles: 1,
      });
      expect(resolveFlickerCycle(1560, frameMs, maskMs)).toEqual({
        displayFrame: 'mask',
        flickerCycles: 1,
      });
      expect(resolveFlickerCycle(1720, frameMs, maskMs)).toEqual({
        displayFrame: 'frame-a',
        flickerCycles: 2,
      });
    });

    it('steps up on 2 consecutive spots and steps down immediately on wrong tap or timeout', () => {
      let sc = createFlickerStaircase(FLICKER_ADAPTIVE_START_LEVEL);
      expect(sc.level).toBe(2);

      sc = stepFlickerAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(1);

      sc = stepFlickerAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(3);
      expect(sc.consecutivePasses).toBe(0);

      sc = stepFlickerAdaptiveStaircase(sc, false);
      expect(sc.level).toBe(2);

      // Floor and ceiling clamps
      let floorSc = createFlickerStaircase(0);
      floorSc = stepFlickerAdaptiveStaircase(floorSc, false);
      expect(floorSc.level).toBe(0);

      let ceilSc = createFlickerStaircase(FLICKER_ADAPTIVE_LEVELS.length - 1);
      ceilSc = stepFlickerAdaptiveStaircase(ceilSc, true);
      ceilSc = stepFlickerAdaptiveStaircase(ceilSc, true);
      expect(ceilSc.level).toBe(FLICKER_ADAPTIVE_LEVELS.length - 1);
    });

    it('climbs into 4×4 rotation tiers on clean runs and drops to level 0 on misses/timeouts', () => {
      const clean = runAdaptiveReducerSession('adapt-flicker-9', 'clean');
      const wrong = runAdaptiveReducerSession('adapt-flicker-9', 'wrong');
      const timedOut = runAdaptiveReducerSession('adapt-flicker-9', 'timeout');

      expect(clean.phase).toBe('results');
      // 10 rounds starting at level 2: [2, 2, 3, 3, 4, 4, 5, 5, 6, 6] -> settled 6
      expect(clean.adaptiveLevelsHistory).toEqual([2, 2, 3, 3, 4, 4, 5, 5, 6, 6]);
      expect(clean.staircase.level).toBe(6);
      expect(clean.rounds[0].gridSize).toBe(3);
      expect(clean.rounds[4].gridSize).toBe(4);
      expect(clean.rounds[8].changeKind).toBe('rotation');
      expect(clean.config.challengeRating).toBeGreaterThan(0.8);
      expect(clean.config.challengeRating).toBeLessThanOrEqual(0.94);

      const cleanSummary = computeSessionSummary(clean.stats, clean.config);
      expect(cleanSummary.accuracy).toBe(1);
      expect(cleanSummary.meanSpottingMs).toBeGreaterThan(0);
      expect(cleanSummary.meanFlickerCycles).toBe(1);
      expect(cleanSummary.normalizedResult).toBeGreaterThan(0.8);

      expect(wrong.phase).toBe('results');
      expect(wrong.staircase.level).toBe(0);
      expect(wrong.config.challengeRating).toBeLessThan(0.28);
      expect(computeSessionSummary(wrong.stats, wrong.config).accuracy).toBe(0);

      expect(timedOut.phase).toBe('results');
      expect(timedOut.staircase.level).toBe(0);
      expect(timedOut.config.challengeRating).toBe(
        computeFlickerAdaptiveChallengeRating(0, [2, 1, 0, 0, 0, 0, 0, 0, 0, 0]),
      );
      expect(getFlickerAdaptiveLevel(0).gridSize).toBe(3);
    });
  });

  describe('reducer lifecycle, pause/resume & QA hooks', () => {
    it('tracks spotting time, flicker cycles, wrong-tap penalties, and rewards faster cycles', () => {
      let state = createInitialFlickerWatchState();
      state = flickerWatchReducer(state, { type: 'select-difficulty', level: 'normal' });
      state = flickerWatchReducer(state, {
        type: 'start-session',
        sessionId: 'sess-1',
        startedAtMs: 0,
        nowMs: 1_000,
        seed: 'flicker-cycle-test',
      });

      const round0 = state.rounds[0];
      // Tick into mask and then Frame B
      state = flickerWatchReducer(state, { type: 'tick', nowMs: 1_000 + round0.frameMs });
      expect(state.displayFrame).toBe('mask');

      state = flickerWatchReducer(state, {
        type: 'tick',
        nowMs: 1_000 + round0.frameMs + round0.maskMs + 10,
      });
      expect(state.displayFrame).toBe('frame-b');
      expect(state.flickerCycles).toBe(1);

      // Tap changed tile quickly in cycle 1
      const fastState = flickerWatchReducer(state, {
        type: 'tap-tile',
        tileIndex: round0.changedIndex,
        nowMs: 1_000 + round0.frameMs + round0.maskMs + 80,
      });
      expect(fastState.phase).toBe('feedback');
      expect(fastState.lastFeedback?.kind).toBe('correct');
      expect(fastState.lastFeedback?.flickerCycles).toBe(1);

      // Compare against spotting much later (cycle 3) -> lower speed/cycle bonus
      const slowNow = 1_000 + (2 * round0.frameMs + 2 * round0.maskMs) * 2 + 200;
      const slowState = flickerWatchReducer(state, {
        type: 'tap-tile',
        tileIndex: round0.changedIndex,
        nowMs: slowNow,
      });
      expect(slowState.lastFeedback?.flickerCycles).toBe(3);
      expect(fastState.lastFeedback!.pointsEarned).toBeGreaterThan(
        slowState.lastFeedback!.pointsEarned,
      );

      // Advance to round 1 and tap a wrong tile -> deducts WRONG_TAP_PENALTY and enters feedback
      state = flickerWatchReducer(fastState, { type: 'advance-round', nowMs: 3_000 });
      expect(state.phase).toBe('playing');
      expect(state.roundIndex).toBe(1);
      const round1 = state.rounds[1];
      const scoreBeforeMiss = state.stats.score;
      const wrongIndex = (round1.changedIndex + 1) % round1.frameA.length;

      state = flickerWatchReducer(state, {
        type: 'tap-tile',
        tileIndex: wrongIndex,
        nowMs: 3_900,
      });
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('wrong');
      expect(state.lastFeedback?.tappedIndex).toBe(wrongIndex);
      expect(state.lastFeedback?.changedIndex).toBe(round1.changedIndex);
      expect(state.stats.wrongTaps).toBe(1);
      expect(state.stats.score).toBe(Math.max(0, scoreBeforeMiss - WRONG_TAP_PENALTY));
      expect(state.stats.streak).toBe(0);
    });

    it('freezes flicker display phase and countdown on pause and resumes without drift', () => {
      let state = createInitialFlickerWatchState();
      state = flickerWatchReducer(state, {
        type: 'start-session',
        sessionId: 'sess-pause',
        startedAtMs: 0,
        nowMs: 1_000,
        seed: 'pause-flicker',
      });
      const round0 = state.rounds[0];

      // Advance into Frame B
      const atFrameB = 1_000 + round0.frameMs + round0.maskMs + 50;
      state = flickerWatchReducer(state, { type: 'tick', nowMs: atFrameB });
      expect(state.displayFrame).toBe('frame-b');

      state = flickerWatchReducer(state, { type: 'pause', nowMs: atFrameB });
      expect(state.paused).toBe(true);
      const frozenElapsed = state.roundElapsedMs;
      const frozenRemaining = state.roundRemainingMs;

      // Ticks while paused do not mutate state or advance flicker phase
      const ignored = flickerWatchReducer(state, { type: 'tick', nowMs: atFrameB + 30_000 });
      expect(ignored).toBe(state);

      // Resume 25s later -> deadline & start anchor shift cleanly preserving elapsed/remaining
      const resumeAt = atFrameB + 25_000;
      state = flickerWatchReducer(state, { type: 'resume', nowMs: resumeAt });
      expect(state.paused).toBe(false);
      expect(state.roundDeadlineMs).toBe(resumeAt + frozenRemaining);
      expect(state.roundStartedAtMs).toBe(resumeAt - frozenElapsed);
      expect(state.displayFrame).toBe('frame-b');
    });

    it('supports force-complete win/lose and persistence lifecycle actions', () => {
      let state = createInitialFlickerWatchState();
      state = flickerWatchReducer(state, { type: 'select-difficulty', level: 'adaptive' });
      state = flickerWatchReducer(state, {
        type: 'start-session',
        sessionId: 'sess-force',
        startedAtMs: 0,
        nowMs: 1_000,
        seed: 'force-flicker',
      });

      const win = flickerWatchReducer(state, { type: 'force-complete', outcome: 'win' });
      expect(win.phase).toBe('results');
      expect(win.forced).toBe(true);
      expect(
        computeSessionSummary(win.stats, win.config, win.forcedNormalized).normalizedResult,
      ).toBe(0.96);

      const lose = flickerWatchReducer(state, { type: 'force-complete', outcome: 'lose' });
      expect(lose.phase).toBe('results');
      expect(lose.forced).toBe(true);
      expect(
        computeSessionSummary(lose.stats, lose.config, lose.forcedNormalized).normalizedResult,
      ).toBe(0.14);

      const started = flickerWatchReducer(win, { type: 'persist-started' });
      expect(started.persistState).toBe('started');
      const ok = flickerWatchReducer(started, {
        type: 'persist-succeeded',
        xp: 45,
        coins: 12,
      });
      expect(ok.persistState).toBe('succeeded');
      expect(ok.persistedXp).toBe(45);
      expect(ok.persistedCoins).toBe(12);

      const failed = flickerWatchReducer(started, {
        type: 'persist-failed',
        xp: 40,
        error: 'disk full',
      });
      expect(failed.persistState).toBe('failed');
      expect(failed.lastError).toBe('disk full');
    });
  });
});
