import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_OVERLAP_WITH_YESTERDAY,
  WORKOUT_SIZE,
  dailyWorkout,
  pickDiverse,
  pickWorkoutGames,
} from '@/workout/today';
import { reconcileWorkout } from '@/workout/reconcile';
import {
  WORKOUT_METADATA_VERSION,
  createWorkoutMetadata,
  dailyInstanceKey,
  parseInstanceKey,
  parseWorkoutMetadata,
  templateInstanceKey,
} from '@/workout/metadata';
import { createRng, GAME_CATEGORIES, type GameCategory, type GameDefinition } from '@/sdk';
import type { WorkoutInstance } from '@/db/workout';

function makeCatalog(): GameDefinition[] {
  const games: GameDefinition[] = [];
  for (const cat of GAME_CATEGORIES) {
    const slug = cat.toLowerCase().replace(/[^a-z]+/g, '-');
    for (let i = 1; i <= 2; i += 1) {
      games.push({
        id: `${slug}-game-${i}`,
        name: `${cat} ${i}`,
        primaryCategory: cat as GameCategory,
        sdkVersion: '1.0.0',
        gameVersion: '1.0.0',
        generatorVersion: '1.0.0',
        contentVersion: null,
        hasTutorial: false,
      });
    }
  }
  return games;
}

describe('Daily workout deterministic selection & diversity', () => {
  const catalog = makeCatalog();

  it('picks WORKOUT_SIZE distinct games deterministically and maximizes category spread in pickDiverse', () => {
    const first = pickWorkoutGames(catalog, '2026-08-21');
    const second = pickWorkoutGames(catalog, '2026-08-21');
    assert.deepEqual(
      first.map((g) => g.id),
      second.map((g) => g.id),
    );
    assert.equal(first.length, WORKOUT_SIZE);
    assert.equal(new Set(first.map((g) => g.id)).size, WORKOUT_SIZE);

    // Direct stratified diversity guarantee across 8 categories
    const diverse = pickDiverse(catalog, WORKOUT_SIZE, createRng('diverse-seed'));
    assert.equal(diverse.length, WORKOUT_SIZE);
    assert.equal(new Set(diverse.map((g) => g.primaryCategory)).size, WORKOUT_SIZE);
  });

  it('prioritizes higher categoryWeights while keeping domain diversity', () => {
    const weights = new Map<string, number>([
      ['Spatial', 5.0],
      ['Flexibility', 4.0],
      ['Math', 3.0],
    ]);
    const picked = pickDiverse(catalog, WORKOUT_SIZE, createRng('weighted-seed'), weights);
    const categories = new Set(picked.map((g) => g.primaryCategory));
    assert.equal(picked.length, WORKOUT_SIZE);
    assert.equal(categories.size, WORKOUT_SIZE);
    assert.ok(categories.has('Spatial'));
    assert.ok(categories.has('Flexibility'));
    assert.ok(categories.has('Math'));
  });

  it('bounds consecutive-day overlap to MAX_OVERLAP_WITH_YESTERDAY and excludes played ids on reroll', () => {
    const day1 = dailyWorkout(catalog, '2026-01-05');
    const day2 = dailyWorkout(catalog, '2026-01-06');
    const day1Ids = new Set(day1.map((g) => g.id));
    const overlap = day2.filter((g) => day1Ids.has(g.id)).length;
    assert.ok(overlap <= MAX_OVERLAP_WITH_YESTERDAY);

    const played = [day2[0].id, day2[1].id];
    const rerolled = pickWorkoutGames(catalog, '2026-01-06', day1, 1, played);
    assert.equal(rerolled.length, WORKOUT_SIZE);
    for (const id of played) {
      assert.equal(
        rerolled.some((g) => g.id === id),
        false,
      );
    }
  });
});

describe('Workout reconciliation & metadata parsing', () => {
  function makeInstance(overrides: Partial<WorkoutInstance> = {}): WorkoutInstance {
    return {
      date: '2026-08-21',
      gameIds: ['g-played', 'g-retired', 'g-live', 'g-dup'],
      status: 'active',
      currentIndex: 1,
      rerollAttempt: 0,
      seedVersion: 4,
      createdAt: 1000,
      updatedAt: 1000,
      skippedIndices: [],
      ...overrides,
    };
  }

  it('preserves played prefix verbatim, substitutes retired future legs, and stays idempotent', () => {
    const eligible = ['g-live', 'g-sub-1', 'g-sub-2'];
    const inst = makeInstance({
      gameIds: ['g-retired-played', 'g-retired-future', 'g-live', 'g-live'],
      currentIndex: 1,
    });
    const first = reconcileWorkout(inst, eligible);
    assert.equal(first.changed, true);
    assert.ok(first.instance);
    const repaired = first.instance;
    // Played prefix untouched even though 'g-retired-played' is no longer eligible
    assert.equal(repaired.gameIds[0], 'g-retired-played');
    // Unplayed retired + duplicate replaced deterministically without advancing index
    assert.equal(repaired.currentIndex, 1);
    assert.equal(repaired.gameIds.length, 4);
    assert.deepEqual(repaired.gameIds.slice(1), ['g-live', 'g-sub-1', 'g-sub-2']);

    // Idempotent on second pass
    const second = reconcileWorkout(repaired, eligible);
    assert.equal(second.changed, false);
  });

  it('never rewrites completed history and returns null when unstarted instance is fully stale', () => {
    const completed = makeInstance({
      status: 'completed',
      gameIds: ['retired-a', 'retired-b'],
      currentIndex: 99,
    });
    const clamped = reconcileWorkout(completed, ['g-live']);
    assert.equal(clamped.changed, true);
    assert.deepEqual(clamped.instance?.gameIds, ['retired-a', 'retired-b']);
    assert.equal(clamped.instance?.currentIndex, 2);

    const staleUnstarted = makeInstance({
      gameIds: ['retired-a', 'retired-b'],
      currentIndex: 0,
    });
    const regen = reconcileWorkout(staleUnstarted, ['g-live']);
    assert.equal(regen.instance, null);
    assert.equal(regen.changed, true);
  });

  it('round-trips instance keys and defensively degrades malformed metadata payloads', () => {
    const dailyKey = dailyInstanceKey('2026-08-21');
    assert.deepEqual(parseInstanceKey(dailyKey), {
      date: '2026-08-21',
      kind: 'daily',
      templateId: null,
      length: null,
    });

    const tplKey = templateInstanceKey('2026-08-21', 'focus-memory', 'extended');
    assert.deepEqual(parseInstanceKey(tplKey), {
      date: '2026-08-21',
      kind: 'template',
      templateId: 'focus-memory',
      length: 'extended',
    });

    const meta = createWorkoutMetadata({
      kind: 'template',
      templateId: 'focus-memory',
      length: 'standard',
      focus: 'Memory',
      selectionVersion: 4,
    });
    const parsed = parseWorkoutMetadata(JSON.parse(JSON.stringify(meta)));
    assert.equal(parsed?.version, WORKOUT_METADATA_VERSION);
    assert.equal(parsed?.focus, 'Memory');

    // Drifted category degrades to null; malformed inputs drop cleanly without losing metadata
    const degraded = parseWorkoutMetadata({
      ...meta,
      focus: 'NotARealDomain',
      inputs: { domainRatings: { Memory: Number.NaN }, recentGameIds: [], seed: 'x' },
    });
    assert.equal(degraded?.focus, null);
    assert.equal(degraded?.inputs, undefined);
    assert.equal(parseWorkoutMetadata('corrupt'), undefined);
  });
});
