import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SessionLifecycle,
  IllegalTransitionError,
  isTerminalSessionStatus,
  createRng,
  canonicalSeedToNumber,
  createFakeClock,
  createStaircaseState,
  stepStaircase,
  computeAdaptiveChallengeRating,
  recordSeenIds,
  orderUnseenFirst,
  selectUnseenFirst,
  hydrateSeenIds,
  getSeenIds,
  markSeenIds,
  configureSeenItemsStorage,
  clearSeenIds,
  defineGame,
  parseGameDefinitionJson,
  inspectGameModuleSurface,
  assertGameModuleSurface,
  GameModuleSurfaceError,
  ADAPTIVE_BASELINE,
} from '@/sdk';
import {
  packVersion,
  unpackVersion,
  ABSENT_VERSION_NUMBER,
} from '@/sdk/version-pack';

describe('SDK RNG & seed determinism', () => {
  it('produces identical sequences for equivalent string/number seeds and isolates forks', () => {
    const a = createRng(42);
    const b = createRng('42');
    const seqA = Array.from({ length: 12 }, () => a.next());
    const seqB = Array.from({ length: 12 }, () => b.next());
    assert.deepEqual(seqA, seqB);
    for (const v of seqA) {
      assert.ok(v >= 0 && v < 1);
    }

    const fork1 = createRng('seed-1').fork('layout');
    const fork2 = createRng('seed-1').fork('layout');
    const forkOther = createRng('seed-1').fork('distractors');
    assert.deepEqual(
      Array.from({ length: 6 }, () => fork1.nextInt(1000)),
      Array.from({ length: 6 }, () => fork2.nextInt(1000)),
    );
    assert.notDeepEqual(
      Array.from({ length: 6 }, () => createRng('seed-1').fork('layout').nextInt(1000)),
      Array.from({ length: 6 }, () => forkOther.nextInt(1000)),
    );
  });

  it('shuffles without mutating input and rejects invalid bounds', () => {
    const rng = createRng('shuffle-test');
    const input = [1, 2, 3, 4, 5, 6, 7, 8];
    const snapshot = [...input];
    const shuffled = rng.shuffle(input);
    assert.deepEqual(input, snapshot);
    assert.deepEqual([...shuffled].sort((x, y) => x - y), input);

    assert.throws(() => rng.nextInt(0), RangeError);
    assert.throws(() => rng.nextInt(-3), RangeError);
    assert.throws(() => rng.nextIntRange(5, 5), RangeError);
    assert.throws(() => rng.pick([]), RangeError);
  });

  it('maps numeric and non-numeric seeds stably via canonicalSeedToNumber', () => {
    assert.equal(canonicalSeedToNumber('123456'), 123456);
    const hashed = canonicalSeedToNumber('workout::2026-08-21::0');
    assert.equal(hashed, canonicalSeedToNumber('workout::2026-08-21::0'));
    assert.ok(Number.isSafeInteger(hashed) && hashed >= 0);
    // Overflow beyond MAX_SAFE_INTEGER falls back to deterministic FNV-1a hash
    const huge = canonicalSeedToNumber('99999999999999999999999999');
    assert.ok(Number.isSafeInteger(huge) && huge >= 0);
  });
});

describe('SDK SessionLifecycle state machine', () => {
  it('freezes elapsedMs while paused and tracks pausedDurationMs separately', () => {
    const clock = createFakeClock(10_000);
    const transitions: string[] = [];
    const lifecycle = new SessionLifecycle({
      clock,
      onStatusChange: (next, prev) => transitions.push(`${prev}->${next}`),
    });

    assert.equal(lifecycle.status, 'created');
    assert.equal(lifecycle.elapsedMs(), 0);

    lifecycle.start();
    clock.advance(2_500);
    assert.equal(lifecycle.elapsedMs(), 2_500);

    lifecycle.pause();
    clock.advance(5_000);
    assert.equal(lifecycle.elapsedMs(), 2_500);
    assert.equal(lifecycle.pausedDurationMs(), 5_000);

    lifecycle.resume();
    clock.advance(1_250);
    assert.equal(lifecycle.elapsedMs(), 3_750);

    lifecycle.complete();
    clock.advance(9_999);
    assert.equal(lifecycle.elapsedMs(), 3_750);
    assert.equal(lifecycle.pausedDurationMs(), 5_000);
    assert.equal(isTerminalSessionStatus(lifecycle.status), true);
    assert.deepEqual(transitions, [
      'created->active',
      'active->paused',
      'paused->active',
      'active->completed',
    ]);
  });

  it('rejects illegal transitions and never banks negative durations on backwards clocks', () => {
    let now = 1_000;
    const lifecycle = new SessionLifecycle({ clock: { now: () => now } });
    assert.throws(() => lifecycle.pause(), IllegalTransitionError);
    assert.throws(() => lifecycle.complete(), IllegalTransitionError);

    lifecycle.start();
    now = 500; // clock moves backwards
    assert.equal(lifecycle.elapsedMs(), 0);
    lifecycle.pause();
    assert.equal(lifecycle.elapsedMs(), 0);
    lifecycle.abandon();
    assert.equal(isTerminalSessionStatus(lifecycle.status), true);
    assert.throws(() => lifecycle.resume(), IllegalTransitionError);
    assert.throws(() => lifecycle.complete(), IllegalTransitionError);
  });
});

describe('SDK Adaptive staircase', () => {
  it('steps 2-up-1-down and tracks reversals within bounds', () => {
    let state = createStaircaseState(2, { maxTier: 4, rule: '2-up-1-down' });
    assert.equal(state.level, 2);

    // 1 pass is not enough to step up
    state = stepStaircase(state, true);
    assert.equal(state.level, 2);
    assert.equal(state.consecutivePasses, 1);

    // 2nd consecutive pass steps up and resets consecutivePasses
    state = stepStaircase(state, true);
    assert.equal(state.level, 3);
    assert.equal(state.consecutivePasses, 0);
    assert.equal(state.lastDirection, 'up');
    assert.equal(state.reversals, 0);

    // 1 failure immediately steps down and records a reversal
    state = stepStaircase(state, false);
    assert.equal(state.level, 2);
    assert.equal(state.lastDirection, 'down');
    assert.equal(state.reversals, 1);

    // Clamps at minLevel = 0
    state = stepStaircase(stepStaircase(stepStaircase(state, false), false), false);
    assert.equal(state.level, 0);
  });

  it('steps 3-up-1-down continuously and normalizes challengeRating safely', () => {
    let state = createStaircaseState(0.5, {
      rule: '3-up-1-down',
      minLevel: 0,
      maxLevel: 1,
      stepUp: 0.15,
      stepDown: 0.1,
    });
    state = stepStaircase(state, true);
    state = stepStaircase(state, true);
    assert.equal(state.level, 0.5);
    state = stepStaircase(state, true);
    assert.equal(state.level, 0.65);

    assert.equal(computeAdaptiveChallengeRating(3, 0, 6), 0.5);
    assert.equal(computeAdaptiveChallengeRating(10, 0, 6), 1);
    assert.equal(computeAdaptiveChallengeRating(Number.NaN, 0, 6), ADAPTIVE_BASELINE.challengeRating);
    assert.equal(computeAdaptiveChallengeRating(2, 5, 5), ADAPTIVE_BASELINE.challengeRating);
  });
});

describe('SDK Seen-Item LRU deck', () => {
  it('exhausts unseen items before recycling oldest-seen items and respects capacity', () => {
    const pool = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id }));
    const seen = ['b', 'd', 'b']; // oldest -> newest after dedup: d, b
    const ordered = orderUnseenFirst(pool, seen, createRng('deck-1'));
    const unseenPrefix = ordered.slice(0, 3).map((x) => x.id).sort();
    assert.deepEqual(unseenPrefix, ['a', 'c', 'e']);
    assert.deepEqual(ordered.slice(3).map((x) => x.id), ['d', 'b']);

    assert.equal(selectUnseenFirst(pool, seen, 2, createRng('deck-1')).length, 2);
    assert.deepEqual(recordSeenIds(['a', 'b', 'c'], ['b', 'd'], 3), ['c', 'b', 'd']);
    assert.deepEqual(recordSeenIds(['a', 'b'], ['c'], 0), []);
  });

  it('fails open when optional storage adapter throws', () => {
    clearSeenIds();
    configureSeenItemsStorage({
      read: () => {
        throw new Error('storage offline');
      },
      write: () => {
        throw new Error('quota exceeded');
      },
    });
    try {
      assert.deepEqual(getSeenIds('test-game'), []);
      assert.deepEqual(markSeenIds('test-game', ['q1', 'q2']), ['q1', 'q2']);
      hydrateSeenIds('test-game', ['q0', 'q1']);
      assert.deepEqual(getSeenIds('test-game'), ['q0', 'q1']);
    } finally {
      configureSeenItemsStorage(null);
      clearSeenIds();
    }
  });
});

describe('SDK Version packing & module contracts', () => {
  it('packs semver strings into order-preserving integers and rejects malformed versions', () => {
    assert.equal(packVersion(null), ABSENT_VERSION_NUMBER);
    assert.equal(packVersion(undefined), ABSENT_VERSION_NUMBER);
    assert.equal(unpackVersion(ABSENT_VERSION_NUMBER), null);

    const v123 = packVersion('1.2.3');
    const v1100 = packVersion('1.10.0');
    const v200 = packVersion('2.0.0-beta.1');
    assert.ok(v123 < v1100 && v1100 < v200);
    assert.equal(unpackVersion(v123), '1.2.3');
    assert.equal(unpackVersion(v1100), '1.10.0');
    // Clamping prevents minor/patch overflow from corrupting major ordering
    assert.ok(packVersion('1.1200.0') < packVersion('2.0.0'));

    assert.throws(() => packVersion('1.2.x'), /not a version/);
    assert.throws(() => packVersion('v1.0.0'), /not a version/);
  });

  it('validates GameDefinition JSON and runtime module surfaces', () => {
    const def = parseGameDefinitionJson({
      id: 'memory-canary',
      name: 'Memory Canary',
      primaryCategory: 'Memory',
      secondaryDomains: [],
      sdkVersion: '1.0.0',
      gameVersion: '1.0.0',
      generatorVersion: '1.0.0',
      contentVersion: null,
      hasTutorial: true,
    });
    assert.equal(Object.isFrozen(def), true);
    assert.equal(def.secondaryDomains, undefined);

    assert.throws(
      () =>
        defineGame({
          ...def,
          id: 'Invalid_ID',
        }),
      /kebab-case/,
    );

    assert.doesNotThrow(() =>
      assertGameModuleSurface('memory-canary', { default: () => null, gameDefinition: def }),
    );
    assert.throws(
      () => assertGameModuleSurface('memory-canary', { default: 'not-a-component' }),
      GameModuleSurfaceError,
    );
    const mismatch = inspectGameModuleSurface('memory-canary', {
      default: () => null,
      gameDefinition: { ...def, id: 'wrong-id' },
    });
    assert.equal(mismatch.problems.length, 1);
  });
});
