import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  FALSE_ALARM_PENALTY,
  GAME_ID,
  GLYPH_ADAPTIVE_LEVELS,
  GLYPH_ADAPTIVE_START_LEVEL,
  GLYPH_FAMILIES,
  TARGET_HIT_POINTS,
  computeGlyphAdaptiveChallengeRating,
  computeSessionSummary,
  createGlyphStaircase,
  createInitialGlyphSweepState,
  difficultyConfigFor,
  generateAdaptiveGlyphRound,
  generateGlyphSession,
  getGlyphAdaptiveLevel,
  glyphSweepReducer,
  stepGlyphAdaptiveStaircase,
  type GlyphRound,
  type GlyphSweepState,
} from '../engine';
import { SCORING_VERSION, versionToNumber } from '../versions';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function assertRoundInvariants(round: GlyphRound) {
  const totalCells = round.cols * round.rows;
  expect(round.rows).toBe(4);
  expect(round.cols === 4 || round.cols === 5).toBe(true);
  expect(round.tiles.length).toBe(totalCells);
  expect(round.timeLimitMs).toBeGreaterThanOrEqual(10_000);
  expect(round.targets.length === 1 || round.targets.length === 2).toBe(true);

  const familySet = new Set(round.family);
  const targetSet = new Set(round.targets);
  expect(targetSet.size).toBe(round.targets.length);
  for (const target of round.targets) {
    expect(familySet.has(target)).toBe(true);
  }

  let actualTargetTiles = 0;
  const targetCounts = new Map<string, number>();
  const distractorSeen = new Set<string>();

  for (let i = 0; i < round.tiles.length; i += 1) {
    const tile = round.tiles[i];
    expect(tile.index).toBe(i);
    expect(tile.row).toBe(Math.floor(i / round.cols));
    expect(tile.col).toBe(i % round.cols);
    expect(familySet.has(tile.glyph)).toBe(true);
    expect(tile.isTarget).toBe(targetSet.has(tile.glyph));

    if (tile.isTarget) {
      actualTargetTiles += 1;
      targetCounts.set(tile.glyph, (targetCounts.get(tile.glyph) ?? 0) + 1);
    } else {
      distractorSeen.add(tile.glyph);
    }
  }

  expect(actualTargetTiles).toBe(round.targetCount);
  for (const target of round.targets) {
    expect(targetCounts.get(target) ?? 0).toBeGreaterThanOrEqual(2);
  }
  const expectedDistractors = round.family.filter((g) => !targetSet.has(g));
  for (const distractor of expectedDistractors) {
    expect(distractorSeen.has(distractor)).toBe(true);
  }
}

function runAdaptiveReducerSession(
  seed: string,
  outcome: 'clean' | 'messy' | 'timeout',
): GlyphSweepState {
  let state = createInitialGlyphSweepState();
  state = glyphSweepReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = glyphSweepReducer(state, {
    type: 'start-session',
    sessionId: 'sim-glyph',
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
      now += round.timeLimitMs;
      state = glyphSweepReducer(state, { type: 'round-timeout', nowMs: now });
    } else {
      const distractors = round.tiles.filter((tile) => !tile.isTarget);
      const targets = round.tiles.filter((tile) => tile.isTarget);

      if (outcome === 'messy') {
        // Trigger 2 false alarms (fails adaptive pass threshold falseAlarms <= 1).
        now += 300;
        state = glyphSweepReducer(state, {
          type: 'tap-tile',
          tileId: distractors[0].id,
          nowMs: now,
        });
        now += 300;
        state = glyphSweepReducer(state, {
          type: 'tap-tile',
          tileId: distractors[1].id,
          nowMs: now,
        });
      }

      for (const targetTile of targets) {
        now += 400;
        state = glyphSweepReducer(state, {
          type: 'tap-tile',
          tileId: targetTile.id,
          nowMs: now,
        });
      }
    }

    expect(state.phase).toBe('feedback');
    now += 650;
    state = glyphSweepReducer(state, { type: 'advance-round', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('versions, families, and difficulty configs', () => {
    it('exports canonical scoring version and packed version numbers', () => {
      expect(SCORING_VERSION).toBe('1.0.0');
      expect(versionToNumber('1.0.0')).toBeGreaterThan(0);
      expect(versionToNumber(null)).toBe(0);
    });

    it('includes all 6 visual-confusion character families', () => {
      expect(GLYPH_FAMILIES).toEqual([
        ['p', 'q', 'b', 'd'],
        ['E', 'F', 'L', 'T'],
        ['C', 'G', 'O', 'Q'],
        ['M', 'N', 'W', 'V'],
        ['B', 'P', 'R', 'D'],
        ['S', '5', '8', '3'],
      ]);
    });

    it('defines valid finite configs for all 5 difficulty levels', () => {
      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(cfg.rounds).toBeGreaterThanOrEqual(6);
        expect(cfg.rounds).toBeLessThanOrEqual(8);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }

      expect(difficultyConfigFor('easy').rounds).toBe(6);
      expect(difficultyConfigFor('normal').rounds).toBe(7);
      expect(difficultyConfigFor('hard').rounds).toBe(8);
      expect(difficultyConfigFor('expert').rounds).toBe(8);
      expect(difficultyConfigFor('adaptive').rounds).toBe(7);
    });

    it('matches all 7 discrete adaptive staircase level parameters', () => {
      expect(GLYPH_ADAPTIVE_LEVELS).toHaveLength(7);
      expect(GLYPH_ADAPTIVE_START_LEVEL).toBe(2);
      expect(GLYPH_ADAPTIVE_LEVELS.map((l) => l.cols * l.rows)).toEqual([
        16, 16, 20, 20, 20, 20, 20,
      ]);
      expect(GLYPH_ADAPTIVE_LEVELS.map((l) => l.targetGlyphCount)).toEqual([
        1, 1, 1, 1, 2, 2, 2,
      ]);
      expect(GLYPH_ADAPTIVE_LEVELS.map((l) => l.targetInstances)).toEqual([
        4, 5, 5, 6, 6, 7, 8,
      ]);
      expect(GLYPH_ADAPTIVE_LEVELS.map((l) => l.timeLimitMs)).toEqual([
        14_000, 12_500, 13_000, 12_000, 13_500, 12_500, 11_500,
      ]);
      expect(GLYPH_ADAPTIVE_LEVELS.map((l) => l.challengeRating)).toEqual([
        0.16, 0.3, 0.46, 0.62, 0.76, 0.88, 1.0,
      ]);
    });
  });

  describe('deterministic generation & tablet invariants', () => {
    it('produces identical layouts for the same seed and distinct layouts for different seeds', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateGlyphSession('glyph-seed-1', level);
        const second = generateGlyphSession('glyph-seed-1', level);
        const other = generateGlyphSession('glyph-seed-2', level);

        expect(first).toEqual(second);
        expect(first.rounds.length).toBe(first.config.rounds);
        expect(first.rounds.map((r) => r.tiles.map((t) => t.glyph).join(''))).not.toEqual(
          other.rounds.map((r) => r.tiles.map((t) => t.glyph).join('')),
        );

        for (const round of first.rounds) {
          assertRoundInvariants(round);
        }
      }
    });

    it('satisfies tablet invariants across all 7 adaptive levels', () => {
      for (const lvl of GLYPH_ADAPTIVE_LEVELS) {
        const round = generateAdaptiveGlyphRound('lvl-tablet', lvl.level, lvl.level);
        expect(round.cols).toBe(lvl.cols);
        expect(round.rows).toBe(lvl.rows);
        expect(round.targets.length).toBe(lvl.targetGlyphCount);
        expect(round.targetCount).toBe(lvl.targetInstances);
        expect(round.timeLimitMs).toBe(lvl.timeLimitMs);
        assertRoundInvariants(round);
      }
    });

    it('cycles through all 6 character families without repeats in the first 6 rounds', () => {
      const session = generateGlyphSession('family-cycle-seed', 'easy');
      const families = session.rounds.map((r) => r.familyIndex);
      expect(new Set(families).size).toBe(GLYPH_FAMILIES.length);
    });
  });

  describe('2-up / 1-down adaptive staircase', () => {
    it('steps up after 2 consecutive clean/1-false-alarm passes and steps down on timeout or >=2 false alarms', () => {
      let sc = createGlyphStaircase(GLYPH_ADAPTIVE_START_LEVEL);
      expect(sc.level).toBe(2);

      // Pass #1 with 1 false alarm -> holds at level 2, consecutivePasses = 1
      sc = stepGlyphAdaptiveStaircase(sc, true, 1);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(1);

      // Pass #2 with 0 false alarms -> steps up to level 3
      sc = stepGlyphAdaptiveStaircase(sc, true, 0);
      expect(sc.level).toBe(3);
      expect(sc.consecutivePasses).toBe(0);

      // Completed but 2 false alarms -> counts as failure, steps down to level 2
      sc = stepGlyphAdaptiveStaircase(sc, true, 2);
      expect(sc.level).toBe(2);

      // Timeout -> steps down to level 1
      sc = stepGlyphAdaptiveStaircase(sc, false, 0);
      expect(sc.level).toBe(1);

      // Boundary clamping at 0 and 6
      let floorSc = createGlyphStaircase(0);
      floorSc = stepGlyphAdaptiveStaircase(floorSc, false, 0);
      expect(floorSc.level).toBe(0);

      let ceilSc = createGlyphStaircase(GLYPH_ADAPTIVE_LEVELS.length - 1);
      ceilSc = stepGlyphAdaptiveStaircase(ceilSc, true, 0);
      ceilSc = stepGlyphAdaptiveStaircase(ceilSc, true, 0);
      expect(ceilSc.level).toBe(GLYPH_ADAPTIVE_LEVELS.length - 1);
    });

    it('climbs into dual-target tiers on clean adaptive runs and drops on messy/timeout runs', () => {
      const clean = runAdaptiveReducerSession('adapt-glyph-9', 'clean');
      const messy = runAdaptiveReducerSession('adapt-glyph-9', 'messy');
      const timedOut = runAdaptiveReducerSession('adapt-glyph-9', 'timeout');

      expect(clean.phase).toBe('results');
      // 7 rounds starting at level 2: [2, 2, 3, 3, 4, 4, 5] -> finishes at settled level 5
      expect(clean.adaptiveLevelsHistory).toEqual([2, 2, 3, 3, 4, 4, 5]);
      expect(clean.staircase.level).toBe(5);
      expect(clean.rounds[4].targets.length).toBe(2);
      expect(clean.config.challengeRating).toBeGreaterThan(0.75);
      expect(clean.config.challengeRating).toBeLessThanOrEqual(1);

      expect(messy.phase).toBe('results');
      expect(messy.staircase.level).toBe(0);
      expect(messy.config.challengeRating).toBeLessThan(0.25);

      expect(timedOut.phase).toBe('results');
      expect(timedOut.staircase.level).toBe(0);
      expect(timedOut.config.challengeRating).toBe(
        computeGlyphAdaptiveChallengeRating(0, [2, 1, 0, 0, 0, 0, 0]),
      );
      expect(getGlyphAdaptiveLevel(0).cols).toBe(4);
    });
  });

  describe('reducer gameplay mechanics', () => {
    it('locks matching targets, ignores double-taps, and penalizes distractors without ending the round', () => {
      let state = createInitialGlyphSweepState();
      state = glyphSweepReducer(state, {
        type: 'start-session',
        sessionId: 'sess-1',
        startedAtMs: 0,
        nowMs: 1_000,
        seed: 'tap-rules',
      });

      const round = state.rounds[0];
      const targets = round.tiles.filter((tile) => tile.isTarget);
      const distractor = round.tiles.find((tile) => !tile.isTarget)!;

      // Tap first target -> locks in emerald
      state = glyphSweepReducer(state, {
        type: 'tap-tile',
        tileId: targets[0].id,
        nowMs: 1_400,
      });
      expect(state.foundTileIds).toEqual([targets[0].id]);
      expect(state.stats.score).toBe(TARGET_HIT_POINTS);
      expect(state.stats.hits).toBe(1);

      // Re-tap already-found target -> no-op
      const afterRetap = glyphSweepReducer(state, {
        type: 'tap-tile',
        tileId: targets[0].id,
        nowMs: 1_500,
      });
      expect(afterRetap).toBe(state);

      // Tap distractor -> coral flash + penalty, stays playing
      state = glyphSweepReducer(state, {
        type: 'tap-tile',
        tileId: distractor.id,
        nowMs: 1_700,
      });
      expect(state.phase).toBe('playing');
      expect(state.roundFalseAlarms).toBe(1);
      expect(state.wrongFlashTileId).toBe(distractor.id);
      expect(state.stats.falseAlarms).toBe(1);
      expect(state.stats.score).toBe(TARGET_HIT_POINTS - FALSE_ALARM_PENALTY);

      // Clear flash
      state = glyphSweepReducer(state, { type: 'clear-wrong-flash' });
      expect(state.wrongFlashTileId).toBeNull();

      // Tap remaining targets -> completes round immediately
      let now = 2_000;
      for (let i = 1; i < targets.length; i += 1) {
        now += 350;
        state = glyphSweepReducer(state, {
          type: 'tap-tile',
          tileId: targets[i].id,
          nowMs: now,
        });
      }
      expect(state.phase).toBe('feedback');
      expect(state.lastFeedback?.kind).toBe('completed');
      expect(state.stats.roundsCompleted).toBe(1);
      expect(state.stats.cleanRounds).toBe(0);
    });

    it('freezes round countdown on pause and restores remaining budget on resume', () => {
      let state = createInitialGlyphSweepState();
      state = glyphSweepReducer(state, {
        type: 'start-session',
        sessionId: 'sess-pause',
        startedAtMs: 0,
        nowMs: 1_000,
        seed: 'pause-seed',
      });
      const initialLimit = state.rounds[0].timeLimitMs;

      state = glyphSweepReducer(state, { type: 'pause', nowMs: 4_000 });
      expect(state.paused).toBe(true);
      expect(state.roundRemainingMs).toBe(initialLimit - 3_000);

      // Ticks while paused are ignored.
      const stillPaused = glyphSweepReducer(state, { type: 'tick', nowMs: 50_000 });
      expect(stillPaused).toBe(state);

      // Resume 20s later: deadline shifts forward preserving remaining budget.
      state = glyphSweepReducer(state, { type: 'resume', nowMs: 24_000 });
      expect(state.paused).toBe(false);
      expect(state.roundDeadlineMs).toBe(24_000 + (initialLimit - 3_000));
    });

    it('produces bounded normalized results for force-complete win and lose', () => {
      let state = createInitialGlyphSweepState();
      state = glyphSweepReducer(state, { type: 'select-difficulty', level: 'adaptive' });
      state = glyphSweepReducer(state, {
        type: 'start-session',
        sessionId: 'sess-force',
        startedAtMs: 0,
        nowMs: 1_000,
        seed: 'force-seed',
      });

      const win = glyphSweepReducer(state, { type: 'force-complete', outcome: 'win' });
      expect(win.phase).toBe('results');
      expect(win.forced).toBe(true);
      expect(
        computeSessionSummary(win.stats, win.config, win.forcedNormalized)
          .normalizedResult,
      ).toBe(0.96);

      const lose = glyphSweepReducer(state, { type: 'force-complete', outcome: 'lose' });
      expect(lose.phase).toBe('results');
      expect(lose.forced).toBe(true);
      expect(
        computeSessionSummary(lose.stats, lose.config, lose.forcedNormalized)
          .normalizedResult,
      ).toBe(0.14);
    });
  });
});
