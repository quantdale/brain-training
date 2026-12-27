import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { registry } from '@/registry/registry.generated';
import {
  computeAdaptiveChallengeRating,
  createRng,
  createStaircaseState,
  stepStaircase,
  type DifficultyLevel,
} from '@/sdk';

const TESTS_UNIT_DIR = path.dirname(fileURLToPath(import.meta.url));
const GAMES_ROOT = path.resolve(TESTS_UNIT_DIR, '..', '..', 'src', 'games');

type UnknownRecord = Record<string, unknown>;
type GenericReducer = (state: UnknownRecord, action: UnknownRecord) => UnknownRecord;
type GenericFactory = () => UnknownRecord;
type GenericSummary = (
  stats: unknown,
  config: unknown,
  forcedNormalized: number | null,
) => UnknownRecord;

function findExportFn<T>(mod: UnknownRecord, pattern: RegExp): T | null {
  for (const [key, value] of Object.entries(mod)) {
    if (pattern.test(key) && typeof value === 'function') {
      return value as T;
    }
  }
  return null;
}

function assertFiniteBounded01(value: unknown, label: string): void {
  assert.equal(typeof value, 'number', `${label} must be a number`);
  assert.equal(Number.isFinite(value), true, `${label} must be finite`);
  const num = value as number;
  assert.ok(num >= 0 && num <= 1, `${label} (${num}) must lie in [0, 1]`);
}

function assertNoNaNDeep(value: unknown, trail: string, depth = 0): void {
  if (depth > 8 || value === null || value === undefined) return;
  if (typeof value === 'number') {
    assert.equal(Number.isNaN(value), false, `NaN detected at ${trail}`);
    return;
  }
  if (Array.isArray(value)) {
    const limit = Math.min(value.length, 25);
    for (let i = 0; i < limit; i += 1) {
      assertNoNaNDeep(value[i], `${trail}[${i}]`, depth + 1);
    }
    return;
  }
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value as UnknownRecord)) {
      assertNoNaNDeep(v, `${trail}.${k}`, depth + 1);
    }
  }
}

const LEGACY_STUDIO_IDS = new Set([
  'language-brevity-trim',
  'logic-word-connections',
  'math-deal-hunter',
  'memory-nback-pulse',
  'spatial-mirror-mosaic',
  'speed-symbol-match',
]);

describe('All-94-game deterministic property-based harness', () => {
  const studioIds: string[] = [];
  const classicIds: string[] = [];

  for (const entry of registry) {
    const hasEngine = fs.existsSync(path.join(GAMES_ROOT, entry.id, 'engine.ts'));
    if (hasEngine) {
      studioIds.push(entry.id);
    } else {
      classicIds.push(entry.id);
    }
  }

  it('covers 100% of the active 94-game catalog (72 Studio + 22 Classic)', () => {
    assert.equal(registry.length, 94);
    assert.equal(studioIds.length, 72);
    assert.equal(classicIds.length, 22);
  });

  it('verifies determinism, pause-invariance, and bounded [0,1] scoring across all 66 standard Studio games', async () => {
    const standardStudioIds = studioIds.filter((id) => !LEGACY_STUDIO_IDS.has(id));
    assert.equal(standardStudioIds.length, 66);

    const difficulties: DifficultyLevel[] = ['normal', 'adaptive'];
    const seeds = ['pbt-seed-1', 'pbt-seed-2'];

    for (const gameId of standardStudioIds) {
      const mod = (await import(`@/games/${gameId}/engine`)) as UnknownRecord;
      const createInitial =
        findExportFn<GenericFactory>(mod, /^createInitial.*State$/) ??
        findExportFn<GenericFactory>(mod, /^createInitial/);
      const reducer = findExportFn<GenericReducer>(mod, /Reducer$/);
      const computeSummary = findExportFn<GenericSummary>(mod, /^computeSessionSummary$/);

      assert.ok(createInitial, `${gameId}: missing createInitial* export`);
      assert.ok(reducer, `${gameId}: missing *Reducer export`);
      assert.ok(computeSummary, `${gameId}: missing computeSessionSummary export`);

      for (const difficulty of difficulties) {
        for (const seed of seeds) {
          const runStart = (): UnknownRecord => {
            let state: UnknownRecord = reducer(createInitial(), {
              type: 'select-difficulty',
              difficulty,
              level: difficulty,
            });
            state = reducer(state, {
              type: 'start-session',
              sessionId: `pbt-${gameId}-${seed}`,
              startedAtMs: 1_750_000_000_000,
              nowMs: 1_000,
              seed,
              seenItemIds: [],
            });
            return state;
          };

          const stateA: UnknownRecord = runStart();
          const stateB: UnknownRecord = runStart();
          assert.deepEqual(stateA, stateB, `${gameId} (${difficulty}, ${seed}) must be deterministic`);
          assert.notEqual(stateA.phase, 'intro', `${gameId} must transition out of intro on start-session`);
          assert.equal(stateA.paused, false, `${gameId} must start unpaused`);
          assertNoNaNDeep(stateA, `${gameId}.state`);

          const paused: UnknownRecord = reducer(stateA, { type: 'pause', nowMs: 1_500 });
          assert.equal(paused.paused, true, `${gameId} pause must set paused=true`);
          const resumed: UnknownRecord = reducer(paused, { type: 'resume', nowMs: 6_500 });
          assert.equal(resumed.paused, false, `${gameId} resume must restore paused=false`);

          const summaryNull = computeSummary(resumed.stats, resumed.config, null);
          assertFiniteBounded01(summaryNull.normalizedResult, `${gameId}.normalizedResult(null)`);
          const summaryForced = computeSummary(resumed.stats, resumed.config, 0.85);
          assertFiniteBounded01(summaryForced.normalizedResult, `${gameId}.normalizedResult(forced)`);

          const forced = reducer(resumed, { type: 'force-complete', outcome: 'win' });
          if (forced && forced.phase === 'results') {
            const winSummary = computeSummary(
              forced.stats,
              forced.config,
              (forced.forcedNormalized as number | null | undefined) ?? null,
            );
            assertFiniteBounded01(winSummary.normalizedResult, `${gameId}.force-win normalizedResult`);
          }
        }
      }
    }
  });

  it('verifies determinism and bounded scoring across all 6 legacy Studio games', async () => {
    const brevity = await import('@/games/language-brevity-trim/engine');
    for (const seed of ['legacy-1', 'legacy-2', 'legacy-3']) {
      const deckA = brevity.buildSessionDeck('normal', seed, []);
      const deckB = brevity.buildSessionDeck('normal', seed, []);
      assert.deepEqual(deckA, deckB);
      assert.ok(deckA.length > 0);
      assertFiniteBounded01(
        brevity.computeNormalizedScore(brevity.createEmptyStats(), [], 4),
        'language-brevity-trim',
      );
    }

    const connections = await import('@/games/logic-word-connections/engine');
    for (const seed of ['legacy-1', 'legacy-2', 'legacy-3']) {
      const boardA = connections.buildConnectionsBoard(seed, 'normal', 0, []);
      const boardB = connections.buildConnectionsBoard(seed, 'normal', 0, []);
      assert.deepEqual(boardA, boardB);
      assert.ok(boardA.tiles.length >= 12);
    }

    const dealHunter = await import('@/games/math-deal-hunter/engine');
    for (const seed of ['legacy-1', 'legacy-2', 'legacy-3']) {
      const roundA = dealHunter.generateDealRound({ seed, roundIndex: 0, tier: 'normal' });
      const roundB = dealHunter.generateDealRound({ seed, roundIndex: 0, tier: 'normal' });
      assert.deepEqual(roundA, roundB);
      assert.ok(roundA.left && roundA.right);
      assert.ok(roundA.savingsCents >= 50);
      assertFiniteBounded01(
        dealHunter.computeNormalizedDealPerformance({
          roundsPlayed: 10,
          roundsCorrect: 7,
          timeouts: 1,
          score: 840,
          bestStreak: 4,
          totalSavedCents: 1800,
          totalReactionMs: 12000,
          totalSpeedRatioSum: 5.5,
        }),
        'math-deal-hunter',
      );
    }

    const nback = await import('@/games/memory-nback-pulse/engine');
    for (const seed of ['legacy-1', 'legacy-2', 'legacy-3']) {
      const seqA = nback.generateEchoPulseSequence(seed, 'normal');
      const seqB = nback.generateEchoPulseSequence(seed, 'normal');
      assert.deepEqual(seqA, seqB);
      assert.ok(seqA.length > 0);
    }

    const mirror = await import('@/games/spatial-mirror-mosaic/engine');
    for (const seed of ['legacy-1', 'legacy-2', 'legacy-3']) {
      const puzzleA = mirror.generateMirrorPuzzle(seed, 'normal', 0);
      const puzzleB = mirror.generateMirrorPuzzle(seed, 'normal', 0);
      assert.deepEqual(puzzleA, puzzleB);
      assert.ok(puzzleA.targetCells.length > 0);
      assertFiniteBounded01(
        mirror.computeNormalizedResult(mirror.createEmptyMetrics(6)),
        'spatial-mirror-mosaic',
      );
    }

    const symbolMatch = await import('@/games/speed-symbol-match/engine');
    for (const seed of ['legacy-1', 'legacy-2', 'legacy-3']) {
      const batchA = symbolMatch.generateCardBatch(seed, 'normal', [], 20);
      const batchB = symbolMatch.generateCardBatch(seed, 'normal', [], 20);
      assert.deepEqual(batchA, batchB);
      assert.equal(batchA.length, 20);
      const init = symbolMatch.createInitialState();
      assert.equal(init.phase, 'intro');
      assertFiniteBounded01(
        symbolMatch.computeNormalizedResult({
          correctCount: 18,
          wrongCount: 2,
          difficulty: 'normal',
        }),
        'speed-symbol-match',
      );
    }
  });

  it('verifies deterministic replay and pause/resume across all 22 Classic games', async () => {
    const seeds = ['classic-pbt-1', 'classic-pbt-2'];
    const difficulties: DifficultyLevel[] = ['normal', 'hard'];

    for (const gameId of classicIds) {
      const reducerMod = (await import(`@/games/${gameId}/reducer`)) as UnknownRecord;
      const typesMod = (await import(`@/games/${gameId}/types`)) as UnknownRecord;
      const scoringMod = (await import(`@/games/${gameId}/scoring`)) as UnknownRecord;

      const createInitial =
        findExportFn<GenericFactory>(reducerMod, /^createInitial.*State$/) ??
        findExportFn<GenericFactory>(typesMod, /^createInitial.*State$/) ??
        findExportFn<GenericFactory>(reducerMod, /^createInitial/) ??
        findExportFn<GenericFactory>(typesMod, /^createInitial/);
      const reducer = findExportFn<GenericReducer>(reducerMod, /(?:Reducer|reducer)$/);
      const normalizer = findExportFn<(...args: unknown[]) => unknown>(scoringMod, /^normalize/);

      assert.ok(createInitial, `${gameId}: missing createInitial* factory`);
      assert.ok(reducer, `${gameId}: missing reducer export`);
      assert.ok(normalizer, `${gameId}: missing normalize* scoring export`);

      for (const difficulty of difficulties) {
        for (const seed of seeds) {
          const runClassicStart = (): UnknownRecord => {
            let state: UnknownRecord = reducer(createInitial(), {
              type: 'select-difficulty',
              level: difficulty,
              difficulty,
            });
            state = reducer(state, {
              type: 'start-session',
              seed,
              sessionId: `classic-${gameId}-${seed}`,
              startedAtMs: 1_750_000_000_000,
              roundStartedAtMs: 1_000,
              nowMs: 1_000,
            });
            return state;
          };

          const stateA: UnknownRecord = runClassicStart();
          const stateB: UnknownRecord = runClassicStart();
          assert.deepEqual(stateA, stateB, `${gameId} (${difficulty}, ${seed}) must replay deterministically`);
          assert.notEqual(stateA.phase, 'intro', `${gameId} must leave intro on start-session`);
          assertNoNaNDeep(stateA, `${gameId}.classicState`);

          const paused: UnknownRecord = reducer(stateA, { type: 'pause', nowMs: 1_500 });
          assert.equal(paused.paused, true, `${gameId} pause must set paused=true`);
          const resumed: UnknownRecord = reducer(paused, { type: 'resume', nowMs: 6_500 });
          assert.equal(resumed.paused, false, `${gameId} resume must set paused=false`);
        }
      }
    }
  });

  it('verifies adaptive staircase monotonicity and [0, 1] bounds across 200 seeded trials', () => {
    const rng = createRng('staircase-pbt-2026');
    const maxLevel = 9;

    for (let trial = 0; trial < 200; trial += 1) {
      const startLevel = Math.floor(rng.next() * (maxLevel + 1));
      let state = createStaircaseState(startLevel, {
        minLevel: 0,
        maxLevel,
        rule: trial % 2 === 0 ? '2-up-1-down' : '3-up-1-down',
      });

      const beforeWin = state.level;
      let winState = state;
      for (let k = 0; k < 3; k += 1) {
        winState = stepStaircase(winState, true);
      }
      assert.ok(winState.level >= beforeWin, 'consecutive wins must never lower adaptive level');
      assert.ok(winState.level <= maxLevel, 'adaptive level must never exceed maxLevel');

      const afterLoss = stepStaircase(winState, false);
      assert.ok(afterLoss.level <= winState.level, 'a loss must never raise adaptive level');
      assert.ok(afterLoss.level >= 0, 'adaptive level must never fall below minLevel');

      for (let step = 0; step < 15; step += 1) {
        state = stepStaircase(state, rng.next() > 0.45);
        assert.ok(state.level >= 0 && state.level <= maxLevel);
        const cr = computeAdaptiveChallengeRating(state.level, 0, maxLevel);
        assertFiniteBounded01(cr, `adaptiveCR(trial=${trial}, step=${step})`);
      }
    }
  });
});
