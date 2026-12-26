import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  BOARD_VIEWBOX_WIDTH,
  GAME_ID,
  NODE_SIZE,
  NODE_TAP_POINTS,
  TRAIL_ADAPTIVE_LEVELS,
  TRAIL_ADAPTIVE_START_LEVEL,
  WRONG_TAP_PENALTY,
  buildTrailLabels,
  computeSessionSummary,
  computeTrailAdaptiveChallengeRating,
  createInitialStarlightTrailState,
  createTrailStaircase,
  difficultyConfigFor,
  generateAdaptiveTrailRound,
  generateTrailSession,
  getTrailAdaptiveLevel,
  starlightTrailReducer,
  stepTrailAdaptiveStaircase,
  trailModeBadgeLabel,
  type StarlightTrailState,
  type TrailRound,
} from '../engine';
import { SCORING_VERSION, versionToNumber } from '../versions';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function assertRoundInvariants(round: TrailRound) {
  expect(round.nodes.length).toBe(round.nodeCount);
  expect(round.timeLimitMs).toBeGreaterThanOrEqual(10_000);
  expect(round.cols).toBe(4);
  expect(round.rows === 3 || round.rows === 4).toBe(true);

  const expectedLabels = buildTrailLabels(round.mode, round.nodeCount);
  expect(round.nodes.map((n) => n.label)).toEqual(expectedLabels);

  const occupiedCells = new Set<string>();
  const half = NODE_SIZE / 2;
  for (let i = 0; i < round.nodes.length; i += 1) {
    const a = round.nodes[i];
    expect(a.orderIndex).toBe(i);
    const cellKey = `${a.col}:${a.row}`;
    expect(occupiedCells.has(cellKey)).toBe(false);
    occupiedCells.add(cellKey);

    // Never clips outside the board viewBox.
    expect(a.x).toBeGreaterThanOrEqual(half);
    expect(a.x).toBeLessThanOrEqual(BOARD_VIEWBOX_WIDTH - half);
    expect(a.y).toBeGreaterThanOrEqual(half);
    expect(a.y).toBeLessThanOrEqual(round.boardHeight - half);

    // Guaranteed non-overlapping clearance between every pair of 48×48 dp nodes.
    for (let j = i + 1; j < round.nodes.length; j += 1) {
      const b = round.nodes[j];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      expect(dist).toBeGreaterThanOrEqual(NODE_SIZE + 8);
    }
  }
}

function runAdaptiveReducerSession(
  seed: string,
  outcome: 'clean' | 'messy' | 'timeout',
): StarlightTrailState {
  let state = createInitialStarlightTrailState();
  state = starlightTrailReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = starlightTrailReducer(state, {
    type: 'start-session',
    sessionId: 'sim-trail',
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
      state = starlightTrailReducer(state, { type: 'round-timeout', nowMs: now });
    } else {
      if (outcome === 'messy') {
        // Trigger 2 wrong taps (fails adaptive pass threshold wrongTaps <= 1).
        now += 400;
        state = starlightTrailReducer(state, {
          type: 'tap-node',
          nodeId: round.nodes[2].id,
          nowMs: now,
        });
        now += 400;
        state = starlightTrailReducer(state, {
          type: 'tap-node',
          nodeId: round.nodes[3].id,
          nowMs: now,
        });
      }
      for (const node of round.nodes) {
        now += 500;
        state = starlightTrailReducer(state, {
          type: 'tap-node',
          nodeId: node.id,
          nowMs: now,
        });
      }
    }

    expect(state.phase).toBe('feedback');
    now += 650;
    state = starlightTrailReducer(state, { type: 'advance-round', nowMs: now });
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
        expect(cfg.rounds).toBeGreaterThanOrEqual(4);
        expect(cfg.rounds).toBeLessThanOrEqual(5);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }

      expect(difficultyConfigFor('easy').rounds).toBe(4);
      expect(difficultyConfigFor('normal').rounds).toBe(4);
      expect(difficultyConfigFor('hard').rounds).toBe(5);
      expect(difficultyConfigFor('expert').rounds).toBe(5);
      expect(difficultyConfigFor('adaptive').rounds).toBe(5);
    });

    it('builds exact numeric and alternating number-letter labels', () => {
      expect(buildTrailLabels('numeric', 6)).toEqual(['1', '2', '3', '4', '5', '6']);
      expect(buildTrailLabels('alternating', 8)).toEqual([
        '1',
        'A',
        '2',
        'B',
        '3',
        'C',
        '4',
        'D',
      ]);
      expect(buildTrailLabels('alternating', 14)).toEqual([
        '1',
        'A',
        '2',
        'B',
        '3',
        'C',
        '4',
        'D',
        '5',
        'E',
        '6',
        'F',
        '7',
        'G',
      ]);
      expect(trailModeBadgeLabel('numeric')).toBe('1 → 2 → 3');
      expect(trailModeBadgeLabel('alternating')).toBe('1 → A → 2 → B');
    });
  });

  describe('deterministic generation & zero-overlap geometry', () => {
    it('produces identical layouts for the same seed and distinct layouts for different seeds', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateTrailSession('starlight-seed-1', level);
        const second = generateTrailSession('starlight-seed-1', level);
        const other = generateTrailSession('starlight-seed-2', level);

        expect(first).toEqual(second);
        expect(first.rounds.length).toBe(first.config.rounds);
        expect(first.rounds.map((r) => r.nodes.map((n) => `${n.col},${n.row}`))).not.toEqual(
          other.rounds.map((r) => r.nodes.map((n) => `${n.col},${n.row}`)),
        );

        for (const round of first.rounds) {
          assertRoundInvariants(round);
        }
      }
    });

    it('satisfies non-overlapping layout invariants across all 6 adaptive levels', () => {
      for (const lvl of TRAIL_ADAPTIVE_LEVELS) {
        const round = generateAdaptiveTrailRound('lvl-geom', 0, lvl.level);
        expect(round.nodeCount).toBe(lvl.nodeCount);
        expect(round.mode).toBe(lvl.mode);
        expect(round.timeLimitMs).toBe(lvl.timeLimitMs);
        assertRoundInvariants(round);
      }
    });
  });

  describe('2-up / 1-down adaptive staircase', () => {
    it('steps up after 2 consecutive clean/1-mistake passes and steps down on timeout or >=2 wrong taps', () => {
      let sc = createTrailStaircase(TRAIL_ADAPTIVE_START_LEVEL);
      expect(sc.level).toBe(2);

      // Pass #1 with 1 wrong tap -> holds at level 2, consecutivePasses = 1
      sc = stepTrailAdaptiveStaircase(sc, true, 1);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(1);

      // Pass #2 with 0 wrong taps -> steps up to level 3
      sc = stepTrailAdaptiveStaircase(sc, true, 0);
      expect(sc.level).toBe(3);
      expect(sc.consecutivePasses).toBe(0);

      // Completed but 2 wrong taps -> counts as failure, steps down to level 2
      sc = stepTrailAdaptiveStaircase(sc, true, 2);
      expect(sc.level).toBe(2);

      // Timeout -> steps down to level 1
      sc = stepTrailAdaptiveStaircase(sc, false, 0);
      expect(sc.level).toBe(1);

      // Clamping at boundaries
      let floorSc = createTrailStaircase(0);
      floorSc = stepTrailAdaptiveStaircase(floorSc, false, 0);
      expect(floorSc.level).toBe(0);

      let ceilSc = createTrailStaircase(TRAIL_ADAPTIVE_LEVELS.length - 1);
      ceilSc = stepTrailAdaptiveStaircase(ceilSc, true, 0);
      ceilSc = stepTrailAdaptiveStaircase(ceilSc, true, 0);
      expect(ceilSc.level).toBe(TRAIL_ADAPTIVE_LEVELS.length - 1);
    });

    it('climbs on clean adaptive runs and drops on timeout/messy runs with distinct challengeRatings', () => {
      const clean = runAdaptiveReducerSession('adapt-trail-7', 'clean');
      const messy = runAdaptiveReducerSession('adapt-trail-7', 'messy');
      const timedOut = runAdaptiveReducerSession('adapt-trail-7', 'timeout');

      expect(clean.phase).toBe('results');
      expect(clean.staircase.level).toBe(4);
      expect(clean.adaptiveLevelsHistory).toEqual([2, 2, 3, 3, 4]);
      expect(clean.config.challengeRating).toBeGreaterThan(0.7);
      expect(clean.config.challengeRating).toBeLessThanOrEqual(1);

      expect(messy.phase).toBe('results');
      expect(messy.staircase.level).toBe(0);
      expect(messy.config.challengeRating).toBeLessThan(0.25);

      expect(timedOut.phase).toBe('results');
      expect(timedOut.staircase.level).toBe(0);
      expect(timedOut.config.challengeRating).toBe(
        computeTrailAdaptiveChallengeRating(0, [2, 1, 0, 0, 0]),
      );
      expect(getTrailAdaptiveLevel(0).mode).toBe('numeric');
    });
  });

  describe('reducer gameplay mechanics', () => {
    it('penalizes wrong taps without ending the round and ignores re-taps on connected nodes', () => {
      let state = createInitialStarlightTrailState();
      state = starlightTrailReducer(state, {
        type: 'start-session',
        sessionId: 'sess-1',
        startedAtMs: 0,
        nowMs: 1_000,
        seed: 'tap-rules',
      });

      const round = state.rounds[0];
      // Connect node 0 ('1')
      state = starlightTrailReducer(state, {
        type: 'tap-node',
        nodeId: round.nodes[0].id,
        nowMs: 1_500,
      });
      expect(state.nextOrderIndex).toBe(1);
      expect(state.stats.score).toBe(NODE_TAP_POINTS);

      // Re-tap node 0 -> no-op
      const afterRetap = starlightTrailReducer(state, {
        type: 'tap-node',
        nodeId: round.nodes[0].id,
        nowMs: 1_600,
      });
      expect(afterRetap).toBe(state);

      // Tap wrong node 3 -> coral flash + penalty, stays playing
      state = starlightTrailReducer(state, {
        type: 'tap-node',
        nodeId: round.nodes[3].id,
        nowMs: 1_800,
      });
      expect(state.phase).toBe('playing');
      expect(state.nextOrderIndex).toBe(1);
      expect(state.roundWrongTaps).toBe(1);
      expect(state.wrongFlashNodeId).toBe(round.nodes[3].id);
      expect(state.stats.score).toBe(NODE_TAP_POINTS - WRONG_TAP_PENALTY);

      // Clear flash
      state = starlightTrailReducer(state, { type: 'clear-wrong-flash' });
      expect(state.wrongFlashNodeId).toBeNull();
    });

    it('freezes round countdown on pause and restores remaining budget on resume', () => {
      let state = createInitialStarlightTrailState();
      state = starlightTrailReducer(state, {
        type: 'start-session',
        sessionId: 'sess-pause',
        startedAtMs: 0,
        nowMs: 1_000,
        seed: 'pause-seed',
      });
      const initialLimit = state.rounds[0].timeLimitMs;

      state = starlightTrailReducer(state, { type: 'pause', nowMs: 4_000 });
      expect(state.paused).toBe(true);
      expect(state.roundRemainingMs).toBe(initialLimit - 3_000);

      // Ticks while paused are ignored.
      const stillPaused = starlightTrailReducer(state, { type: 'tick', nowMs: 50_000 });
      expect(stillPaused).toBe(state);

      // Resume 20s later: deadline shifts forward preserving remaining budget.
      state = starlightTrailReducer(state, { type: 'resume', nowMs: 24_000 });
      expect(state.paused).toBe(false);
      expect(state.roundDeadlineMs).toBe(24_000 + (initialLimit - 3_000));
    });

    it('produces bounded normalized results for force-complete win and lose', () => {
      let state = createInitialStarlightTrailState();
      state = starlightTrailReducer(state, { type: 'select-difficulty', level: 'adaptive' });
      state = starlightTrailReducer(state, {
        type: 'start-session',
        sessionId: 'sess-force',
        startedAtMs: 0,
        nowMs: 1_000,
        seed: 'force-seed',
      });

      const win = starlightTrailReducer(state, { type: 'force-complete', outcome: 'win' });
      expect(win.phase).toBe('results');
      expect(win.forced).toBe(true);
      expect(computeSessionSummary(win.stats, win.config, win.forcedNormalized).normalizedResult).toBe(0.96);

      const lose = starlightTrailReducer(state, { type: 'force-complete', outcome: 'lose' });
      expect(lose.phase).toBe('results');
      expect(lose.forced).toBe(true);
      expect(computeSessionSummary(lose.stats, lose.config, lose.forcedNormalized).normalizedResult).toBe(0.14);
    });
  });
});
