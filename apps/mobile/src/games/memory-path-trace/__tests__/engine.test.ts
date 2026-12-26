import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  GAME_ID,
  MAZE_ADAPTIVE_LEVELS,
  MAZE_ADAPTIVE_START_LEVEL,
  MAX_MISTAKES_PER_ROUND,
  ROUND_FEEDBACK_MS,
  SCORING_VERSION,
  computeMazeAdaptiveChallengeRating,
  computeRoundClearBonus,
  computeSessionSummary,
  coordsEqual,
  createEmptyStats,
  createInitialLanternMazeState,
  createMazeStaircase,
  difficultyConfigFor,
  findShortestSafePath,
  generateAdaptiveMazeRound,
  generateMazeSession,
  getMazeAdaptiveLevel,
  hasSafePath,
  isOrthogonallyAdjacent,
  lanternMazeReducer,
  stepMazeAdaptiveStaircase,
  type GridCoord,
  type LanternMazeState,
  type MazeRound,
} from '../engine';
import { versionToNumber } from '../versions';

const ALL_DIFFICULTIES: readonly DifficultyLevel[] = [
  'easy',
  'normal',
  'hard',
  'expert',
  'adaptive',
];

function countHazards(grid: readonly (readonly boolean[])[]): number {
  let count = 0;
  for (const row of grid) {
    for (const cell of row) {
      if (cell) count += 1;
    }
  }
  return count;
}

function assertRoundInvariants(round: MazeRound) {
  expect(round.grid.length).toBe(round.gridSize);
  for (const row of round.grid) {
    expect(row.length).toBe(round.gridSize);
  }
  expect(round.start.row).toBe(round.gridSize - 1);
  expect(round.goal.row).toBe(0);
  expect(round.grid[round.start.row][round.start.col]).toBe(false);
  expect(round.grid[round.goal.row][round.goal.col]).toBe(false);
  expect(countHazards(round.grid)).toBe(round.hazardCount);
  expect(hasSafePath(round.grid, round.start, round.goal)).toBe(true);

  const shortest = findShortestSafePath(round.grid, round.start, round.goal);
  expect(shortest).not.toBeNull();
  expect(shortest!.length - 1).toBe(round.shortestPathLength);
  for (let i = 1; i < shortest!.length; i += 1) {
    expect(isOrthogonallyAdjacent(shortest![i - 1], shortest![i])).toBe(true);
    expect(round.grid[shortest![i].row][shortest![i].col]).toBe(false);
  }
}

/** Find a reachable adjacent briar tile (walking along safe tiles if needed) to force mistakes. */
function findHazardStepSequence(round: MazeRound): {
  readonly safeSetup: readonly GridCoord[];
  readonly hazards: readonly GridCoord[];
} | null {
  const queue: { pos: GridCoord; path: GridCoord[] }[] = [{ pos: round.start, path: [] }];
  const visited = new Set<string>([`${round.start.row},${round.start.col}`]);

  while (queue.length > 0) {
    const item = queue.shift()!;
    const adjacentHazards: GridCoord[] = [];
    for (const [dr, dc] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ]) {
      const nr = item.pos.row + dr;
      const nc = item.pos.col + dc;
      if (nr < 0 || nr >= round.gridSize || nc < 0 || nc >= round.gridSize) continue;
      if (round.grid[nr][nc]) {
        adjacentHazards.push({ row: nr, col: nc });
      }
    }
    if (adjacentHazards.length >= 2) {
      return { safeSetup: item.path, hazards: adjacentHazards.slice(0, 2) };
    }

    for (const [dr, dc] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ]) {
      const nr = item.pos.row + dr;
      const nc = item.pos.col + dc;
      if (nr < 0 || nr >= round.gridSize || nc < 0 || nc >= round.gridSize) continue;
      if (round.grid[nr][nc]) continue;
      const next = { row: nr, col: nc };
      if (coordsEqual(next, round.goal)) continue;
      const key = `${nr},${nc}`;
      if (visited.has(key)) continue;
      visited.add(key);
      queue.push({ pos: next, path: [...item.path, next] });
    }
  }
  return null;
}

/** Walk the player to hit two distinct briars in a round to force a round failure. */
function failRoundByHazards(state: LanternMazeState, nowStart: number): {
  state: LanternMazeState;
  now: number;
} {
  let s = state;
  let now = nowStart;
  const round = s.rounds[s.roundIndex];

  // Try finding a single safe tile adjacent to 2 hazards first; otherwise hit 1 hazard, move, hit another.
  const direct = findHazardStepSequence(round);
  if (direct) {
    for (const step of direct.safeSetup) {
      now += 150;
      s = lanternMazeReducer(s, { type: 'step-tile', row: step.row, col: step.col, nowMs: now });
    }
    for (const h of direct.hazards) {
      now += 150;
      s = lanternMazeReducer(s, { type: 'step-tile', row: h.row, col: h.col, nowMs: now });
    }
    return { state: s, now };
  }

  // Fallback: BFS from currentPos to hit any unrevealed adjacent hazard, repeat twice.
  for (let hit = 0; hit < MAX_MISTAKES_PER_ROUND; hit += 1) {
    const startPos = s.currentPos;
    const queue: { pos: GridCoord; path: GridCoord[] }[] = [{ pos: startPos, path: [] }];
    const visited = new Set<string>([`${startPos.row},${startPos.col}`]);
    let targetPlan: { setup: GridCoord[]; hazard: GridCoord } | null = null;

    while (queue.length > 0 && targetPlan === null) {
      const item = queue.shift()!;
      for (const [dr, dc] of [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1],
      ]) {
        const nr = item.pos.row + dr;
        const nc = item.pos.col + dc;
        if (nr < 0 || nr >= round.gridSize || nc < 0 || nc >= round.gridSize) continue;
        const next = { row: nr, col: nc };
        if (round.grid[nr][nc]) {
          if (!s.revealedHazards.some((rh) => coordsEqual(rh, next))) {
            targetPlan = { setup: item.path, hazard: next };
            break;
          }
          continue;
        }
        if (coordsEqual(next, round.goal)) continue;
        const key = `${nr},${nc}`;
        if (visited.has(key)) continue;
        visited.add(key);
        queue.push({ pos: next, path: [...item.path, next] });
      }
    }

    expect(targetPlan).not.toBeNull();
    for (const step of targetPlan!.setup) {
      now += 150;
      s = lanternMazeReducer(s, { type: 'step-tile', row: step.row, col: step.col, nowMs: now });
    }
    now += 150;
    s = lanternMazeReducer(s, {
      type: 'step-tile',
      row: targetPlan!.hazard.row,
      col: targetPlan!.hazard.col,
      nowMs: now,
    });
  }

  return { state: s, now };
}

function runAdaptiveReducerSession(
  seed: string,
  mode: 'flawless' | 'fail',
): LanternMazeState {
  let state = createInitialLanternMazeState();
  state = lanternMazeReducer(state, { type: 'select-difficulty', level: 'adaptive' });
  let now = 1_000;
  state = lanternMazeReducer(state, {
    type: 'start-session',
    sessionId: 'sim-adaptive',
    startedAtMs: now,
    nowMs: now,
    seed,
  });

  const plannedRounds = state.config.rounds;
  for (let r = 0; r < plannedRounds; r += 1) {
    expect(state.phase).toBe('study');
    const round = state.rounds[state.roundIndex];
    expect(round).toBeDefined();
    assertRoundInvariants(round);

    now += 500;
    state = lanternMazeReducer(state, { type: 'end-study', nowMs: now });
    expect(state.phase).toBe('navigate');

    if (mode === 'flawless') {
      const path = findShortestSafePath(round.grid, round.start, round.goal)!;
      for (let i = 1; i < path.length; i += 1) {
        now += 200;
        state = lanternMazeReducer(state, {
          type: 'step-tile',
          row: path[i].row,
          col: path[i].col,
          nowMs: now,
        });
      }
      expect(state.phase).toBe('feedback');
      expect(state.lastRoundOutcome?.cleared).toBe(true);
      expect(state.lastRoundOutcome?.mistakes).toBe(0);
      expect(state.lastRoundOutcome?.passedAdaptive).toBe(true);
    } else {
      const failed = failRoundByHazards(state, now);
      state = failed.state;
      now = failed.now;
      expect(state.phase).toBe('feedback');
      expect(state.lastRoundOutcome?.cleared).toBe(false);
      expect(state.lastRoundOutcome?.passedAdaptive).toBe(false);
    }

    now += ROUND_FEEDBACK_MS + 50;
    state = lanternMazeReducer(state, { type: 'advance-round', nowMs: now });
  }

  return state;
}

describe(`${GAME_ID} engine`, () => {
  describe('versions and difficulty profiles', () => {
    it('exports canonical version metadata and covers all 5 difficulty profiles', () => {
      expect(SCORING_VERSION).toBe('1.0.0');
      expect(versionToNumber('1.0.0')).toBeGreaterThan(0);

      for (const level of ALL_DIFFICULTIES) {
        const cfg = difficultyConfigFor(level);
        expect(cfg.level).toBe(level);
        expect(cfg.gridSize).toBeGreaterThanOrEqual(4);
        expect(cfg.hazardCount).toBeGreaterThanOrEqual(4);
        expect(cfg.studyMs).toBeGreaterThanOrEqual(2000);
        expect(cfg.maxMistakes).toBe(MAX_MISTAKES_PER_ROUND);
        expect(cfg.challengeRating).toBeGreaterThan(0);
        expect(cfg.challengeRating).toBeLessThanOrEqual(1);
      }

      expect(difficultyConfigFor('easy').rounds).toBe(5);
      expect(difficultyConfigFor('normal').rounds).toBe(5);
      expect(difficultyConfigFor('hard').rounds).toBe(6);
      expect(difficultyConfigFor('expert').rounds).toBe(6);
      expect(difficultyConfigFor('adaptive').rounds).toBe(6);
    });
  });

  describe('hasSafePath BFS verifier', () => {
    it('returns true when an orthogonal safe route connects start to goal', () => {
      const grid = [
        [true, false, false, true],
        [true, false, true, true],
        [false, false, true, false],
        [false, true, false, false],
      ];
      expect(hasSafePath(grid, { row: 3, col: 0 }, { row: 0, col: 2 })).toBe(true);
    });

    it('returns false when briars sever all orthogonal routes (diagonal gaps do not count)', () => {
      const walledGrid = [
        [false, true, false, false],
        [true, false, false, false],
        [false, false, false, false],
        [false, false, false, false],
      ];
      // (0,0) is diagonally adjacent to (1,1) but orthogonally sealed by (0,1) and (1,0).
      expect(hasSafePath(walledGrid, { row: 3, col: 3 }, { row: 0, col: 0 })).toBe(false);
    });

    it('returns false when start or goal is blocked or out of bounds', () => {
      const grid = [
        [true, false, false],
        [false, false, false],
        [false, false, false],
      ];
      expect(hasSafePath(grid, { row: 2, col: 0 }, { row: 0, col: 0 })).toBe(false);
      expect(hasSafePath(grid, { row: -1, col: 0 }, { row: 0, col: 2 })).toBe(false);
      expect(hasSafePath(grid, { row: 2, col: 0 }, { row: 0, col: 5 })).toBe(false);
    });
  });

  describe('deterministic BFS-verified round generation', () => {
    it('generates identical solvable rounds for identical (seed, level) across all profiles', () => {
      for (const level of ALL_DIFFICULTIES) {
        const first = generateMazeSession('garden-seed-1', level);
        const second = generateMazeSession('garden-seed-1', level);
        const other = generateMazeSession('garden-seed-2', level);

        expect(first).toEqual(second);
        expect(first.rounds.length).toBe(first.config.rounds);
        for (const round of first.rounds) {
          assertRoundInvariants(round);
        }

        const firstSig = first.rounds.map((r) => JSON.stringify(r.grid)).join('|');
        const otherSig = other.rounds.map((r) => JSON.stringify(r.grid)).join('|');
        expect(firstSig).not.toEqual(otherSig);
      }
    });

    it('generates valid BFS-verified rounds across all 7 adaptive tiers and many seeds', () => {
      expect(MAZE_ADAPTIVE_LEVELS.length).toBe(7);
      for (let lvl = 0; lvl < MAZE_ADAPTIVE_LEVELS.length; lvl += 1) {
        const expected = getMazeAdaptiveLevel(lvl);
        for (let s = 0; s < 10; s += 1) {
          const round = generateAdaptiveMazeRound(`stress-seed-${s}`, s, lvl);
          expect(round.gridSize).toBe(expected.gridSize);
          expect(round.hazardCount).toBe(expected.hazardCount);
          expect(round.studyMs).toBe(expected.studyMs);
          assertRoundInvariants(round);
        }
      }
    });
  });

  describe('7-tier 2-up / 1-down adaptive staircase and dynamic challengeRating', () => {
    it('steps up after 2 consecutive flawless clears, steps down immediately on miss, and clamps [0..6]', () => {
      let sc = createMazeStaircase(MAZE_ADAPTIVE_START_LEVEL);
      expect(sc.level).toBe(2);

      sc = stepMazeAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(2);
      expect(sc.consecutivePasses).toBe(1);

      sc = stepMazeAdaptiveStaircase(sc, true);
      expect(sc.level).toBe(3);
      expect(sc.consecutivePasses).toBe(0);

      sc = stepMazeAdaptiveStaircase(sc, false);
      expect(sc.level).toBe(2);

      let top = createMazeStaircase(6);
      top = stepMazeAdaptiveStaircase(stepMazeAdaptiveStaircase(top, true), true);
      expect(top.level).toBe(6);

      let bottom = createMazeStaircase(0);
      bottom = stepMazeAdaptiveStaircase(bottom, false);
      expect(bottom.level).toBe(0);
    });

    it('ramps up into 5×5 boards on flawless runs and steps down on failed runs with distinct challengeRatings', () => {
      const high = runAdaptiveReducerSession('maze-adapt-7', 'flawless');
      const low = runAdaptiveReducerSession('maze-adapt-7', 'fail');

      expect(high.phase).toBe('results');
      expect(low.phase).toBe('results');

      // 6 flawless rounds from level 2: 2 -> 2 -> 3 -> 3 -> 4 -> 4 -> settled 5
      expect(high.staircase.level).toBe(5);
      expect(high.adaptiveLevelsHistory).toEqual([2, 2, 3, 3, 4, 4]);
      // Round 2 (index 2) genuinely expanded to 5×5 with 8 hazards!
      expect(high.rounds[2].gridSize).toBe(5);
      expect(high.rounds[2].hazardCount).toBe(8);

      // 6 failed rounds from level 2: 2 -> 1 -> 0 -> 0 -> 0 -> 0 -> settled 0
      expect(low.staircase.level).toBe(0);
      expect(low.adaptiveLevelsHistory).toEqual([2, 1, 0, 0, 0, 0]);
      expect(low.rounds[2].gridSize).toBe(4);
      expect(low.rounds[2].hazardCount).toBe(4);

      expect(high.config.challengeRating).toBeGreaterThan(0.75);
      expect(high.config.challengeRating).toBeLessThanOrEqual(1);
      expect(low.config.challengeRating).toBeGreaterThanOrEqual(0.16);
      expect(low.config.challengeRating).toBeLessThan(0.3);
      expect(high.config.challengeRating).toBeGreaterThan(low.config.challengeRating);

      expect(computeMazeAdaptiveChallengeRating(6, [2, 3, 4, 5, 6])).toBeGreaterThan(0.85);
      expect(computeMazeAdaptiveChallengeRating(0, [2, 1, 0, 0])).toBeLessThan(0.3);
    });
  });

  describe('hazard recovery, adjacency validation, pause safety, and scoring bounds', () => {
    it('forgivingly keeps player on previous safe tile after 1st briar hit and requires 0 mistakes for adaptive pass', () => {
      let state = createInitialLanternMazeState();
      state = lanternMazeReducer(state, { type: 'select-difficulty', level: 'adaptive' });
      let now = 1_000;
      state = lanternMazeReducer(state, {
        type: 'start-session',
        sessionId: 'recover-1',
        startedAtMs: now,
        nowMs: now,
        seed: 'recover-seed',
      });
      now += 400;
      state = lanternMazeReducer(state, { type: 'end-study', nowMs: now });

      const round = state.rounds[0];
      const path = findShortestSafePath(round.grid, round.start, round.goal)!;

      // Non-adjacent tap (goal from start) is ignored.
      const ignored = lanternMazeReducer(state, {
        type: 'step-tile',
        row: round.goal.row,
        col: round.goal.col,
        nowMs: now + 50,
      });
      expect(ignored).toBe(state);

      // Step along the path until we stand next to at least one briar, tap it once, then finish!
      let hitOneBriar = false;
      for (let i = 0; i < path.length; i += 1) {
        if (i > 0) {
          now += 150;
          state = lanternMazeReducer(state, {
            type: 'step-tile',
            row: path[i].row,
            col: path[i].col,
            nowMs: now,
          });
        }
        if (!hitOneBriar && state.phase === 'navigate') {
          const cur = state.currentPos;
          for (const [dr, dc] of [
            [-1, 0],
            [1, 0],
            [0, -1],
            [0, 1],
          ]) {
            const nr = cur.row + dr;
            const nc = cur.col + dc;
            if (nr >= 0 && nr < round.gridSize && nc >= 0 && nc < round.gridSize && round.grid[nr][nc]) {
              const beforePos = state.currentPos;
              now += 150;
              state = lanternMazeReducer(state, {
                type: 'step-tile',
                row: nr,
                col: nc,
                nowMs: now,
              });
              expect(state.phase).toBe('navigate');
              expect(state.roundMistakes).toBe(1);
              expect(state.currentPos).toEqual(beforePos);
              expect(state.revealedHazards).toContainEqual({ row: nr, col: nc });
              // Re-tapping the already-revealed briar is a no-op.
              const repeat = lanternMazeReducer(state, {
                type: 'step-tile',
                row: nr,
                col: nc,
                nowMs: now + 50,
              });
              expect(repeat).toBe(state);
              hitOneBriar = true;
              break;
            }
          }
        }
      }

      expect(hitOneBriar).toBe(true);
      expect(state.phase).toBe('feedback');
      expect(state.lastRoundOutcome?.cleared).toBe(true);
      expect(state.lastRoundOutcome?.mistakes).toBe(1);
      // Cleared with a mistake does NOT count as a clean pass for staircase step-up.
      expect(state.lastRoundOutcome?.passedAdaptive).toBe(false);
    });

    it('preserves remaining study window and navigation elapsed time across pause/resume', () => {
      let state = createInitialLanternMazeState();
      state = lanternMazeReducer(state, {
        type: 'start-session',
        sessionId: 'pause-1',
        startedAtMs: 1_000,
        nowMs: 1_000,
        seed: 'pause-seed',
      });
      const studyLimit = state.rounds[0].studyMs;
      state = lanternMazeReducer(state, { type: 'pause', nowMs: 1_600 });
      expect(state.paused).toBe(true);
      expect(state.studyRemainingMs).toBe(studyLimit - 600);

      state = lanternMazeReducer(state, { type: 'resume', nowMs: 11_600 });
      expect(state.paused).toBe(false);
      expect(state.studyDeadlineMs).toBe(11_600 + studyLimit - 600);

      state = lanternMazeReducer(state, { type: 'end-study', nowMs: 12_000 });
      state = lanternMazeReducer(state, { type: 'pause', nowMs: 13_500 });
      expect(state.navigateElapsedBeforePauseMs).toBe(1_500);
      state = lanternMazeReducer(state, { type: 'resume', nowMs: 23_500 });
      expect(state.navigateStartedAtMs).toBe(22_000);
    });

    it('computes bounded normalizedResult in [0, 1] and positive round clear bonuses', () => {
      expect(computeRoundClearBonus(6, 0, 5, 5, 2)).toBe(140 + 72 + 75 + 25 + 40);
      expect(computeRoundClearBonus(6, 1, 7, 5, 0)).toBe(140 + 72);

      const cases = [
        computeSessionSummary(createEmptyStats()),
        computeSessionSummary({
          ...createEmptyStats(),
          roundsPlayed: 5,
          roundsCleared: 5,
          flawlessRounds: 5,
          totalSteps: 25,
          totalMistakes: 0,
          bestCombo: 5,
          roundStepEfficiencies: [1, 1, 1, 1, 1],
          roundClearTimesMs: [3200, 3400, 3600, 3800, 4000],
        }),
        computeSessionSummary(createEmptyStats(), 2.2),
        computeSessionSummary(createEmptyStats(), -0.7),
      ];

      for (const summary of cases) {
        expect(Number.isFinite(summary.normalizedResult)).toBe(true);
        expect(summary.normalizedResult).toBeGreaterThanOrEqual(0);
        expect(summary.normalizedResult).toBeLessThanOrEqual(1);
      }
      expect(cases[0].normalizedResult).toBe(0);
      expect(cases[1].normalizedResult).toBeCloseTo(1, 10);
      expect(cases[1].meanClearTimeMs).toBe(3600);
      expect(cases[2].normalizedResult).toBe(1);
      expect(cases[3].normalizedResult).toBe(0);
    });
  });
});
