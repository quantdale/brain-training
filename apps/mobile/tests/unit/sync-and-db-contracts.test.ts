import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveFieldMerge,
  resolveLastWriteWins,
  type FieldMergeDescriptor,
} from '@/sync/conflict';
import type { SyncDto } from '@/sync/types';
import {
  TransactionScopeRegistry,
  connectionKeyOf,
  isPoisonedConnectionError,
  isReentrantTransactionError,
  isRollbackFailedError,
  runInTransactionScope,
} from '@/db/transaction-scope';
import type { SQLiteAdapter } from '@/db/adapter';
import {
  buildInPlaceholders,
  chunk,
  clampLimit,
  joinAnd,
  normalizeOffset,
  requireFiniteNumber,
} from '@/db/query';
import {
  getRejectedGameIds,
  getValidatedGameModule,
  registerGameDefinitions,
  resetGameModuleValidationForTests,
  resolveGameMetadata,
} from '@/registry/registry';
import type { GameDefinition } from '@/sdk';

interface SampleDto extends SyncDto {
  [key: string]: unknown;
  bestScore: number;
  earliestAt: number;
  sessions: number;
  label: string;
}

describe('Sync conflict resolution determinism', () => {
  it('breaks LWW ties symmetrically regardless of argument order', () => {
    const a: SampleDto = {
      id: 'row-1',
      updatedAt: 500,
      deleted: false,
      bestScore: 100,
      earliestAt: 200,
      sessions: 2,
      label: 'alpha',
    };
    const b: SampleDto = {
      id: 'row-1',
      updatedAt: 500,
      deleted: false,
      bestScore: 150,
      earliestAt: 100,
      sessions: 3,
      label: 'beta',
    };

    // Commutativity: both devices must pick the exact same winner
    assert.deepEqual(resolveLastWriteWins(a, b), resolveLastWriteWins(b, a));

    const descriptor: FieldMergeDescriptor<SampleDto> = {
      kind: 'field-merge',
      fields: { bestScore: 'max', earliestAt: 'min', sessions: 'sum', label: 'last-write-wins' },
      defaultRule: 'last-write-wins',
    };
    const mergedAB = resolveFieldMerge(a, b, descriptor);
    const mergedBA = resolveFieldMerge(b, a, descriptor);
    assert.deepEqual(mergedAB.merged, mergedBA.merged);
    assert.equal(mergedAB.merged.bestScore, 150);
    assert.equal(mergedAB.merged.earliestAt, 100);
    assert.equal(mergedAB.merged.sessions, 5);
  });

  it('short-circuits tombstones to whole-row LWW winner', () => {
    const live: SampleDto = {
      id: 'row-2',
      updatedAt: 100,
      deleted: false,
      bestScore: 999,
      earliestAt: 50,
      sessions: 10,
      label: 'live',
    };
    const tomb: SampleDto = {
      id: 'row-2',
      updatedAt: 200,
      deleted: true,
      bestScore: 0,
      earliestAt: 200,
      sessions: 0,
      label: 'gone',
    };
    const res = resolveFieldMerge(live, tomb, {
      kind: 'field-merge',
      fields: { bestScore: 'max' },
      defaultRule: 'last-write-wins',
    });
    assert.equal(res.merged.deleted, true);
    assert.equal(res.resolutions.length, 0);
  });
});

describe('DB transaction-scope guards & query helpers', () => {
  const noopAdapter: SQLiteAdapter = {
    exec: async () => undefined,
    run: async () => ({ changes: 0, lastInsertRowId: 0 }),
    get: async () => null,
    all: async () => [],
    transaction: async (fn) => fn(noopAdapter),
    close: async () => undefined,
  };

  it('rejects re-entrant transactions and gates external reads under read fences', async () => {
    const registry = new TransactionScopeRegistry();
    const key = connectionKeyOf({});
    let readUnblocked = false;
    let waiter!: Promise<void>;

    await runInTransactionScope(
      registry,
      key,
      noopAdapter,
      async () => undefined,
      async () => {
        assert.equal(registry.isOpen(key), true);
        assert.equal(registry.isReadFenced(key), true);
        assert.throws(
          () => registry.claim(key, 'run'),
          (err: unknown) => isReentrantTransactionError(err),
        );
        waiter = registry.waitForReadFence(key).then(() => {
          readUnblocked = true;
        });
        await Promise.resolve();
        assert.equal(readUnblocked, false);
      },
      { commit: async () => undefined, rollback: async () => undefined },
      { isolateReads: true },
    );

    await waiter;
    assert.equal(readUnblocked, true);
    assert.equal(registry.isOpen(key), false);
  });

  it('poisons connection fail-closed when ROLLBACK itself fails', async () => {
    const registry = new TransactionScopeRegistry();
    const key = connectionKeyOf({});
    await assert.rejects(
      () =>
        runInTransactionScope(
          registry,
          key,
          noopAdapter,
          async () => undefined,
          async () => {
            throw new Error('body failed');
          },
          {
            commit: async () => undefined,
            rollback: async () => {
              throw new Error('disk io error');
            },
          },
        ),
      (err: unknown) => isRollbackFailedError(err),
    );
    assert.equal(registry.isPoisoned(key), true);
    assert.throws(
      () => registry.assertNotPoisoned(key),
      (err: unknown) => isPoisonedConnectionError(err),
    );
  });

  it('validates query chunking, placeholders, limits, offsets, and finite bind params', () => {
    assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
    assert.throws(() => chunk([1], 0));
    assert.equal(buildInPlaceholders(3), '?,?,?');
    assert.equal(buildInPlaceholders(0), '');
    assert.throws(() => buildInPlaceholders(-1));

    assert.equal(clampLimit(undefined, 50, 1000), 50);
    assert.equal(clampLimit(0, 50, 1000), 50);
    assert.equal(clampLimit(9999, 50, 1000), 1000);
    assert.equal(normalizeOffset(-10), 0);
    assert.equal(normalizeOffset(12.9), 12);
    assert.equal(joinAnd(['a = ?', 'b > ?']), 'WHERE a = ? AND b > ?');
    assert.equal(joinAnd([]), '');
    assert.equal(requireFiniteNumber(undefined, 'x'), undefined);
    assert.throws(() => requireFiniteNumber(Number.NaN, 'since'), /since/);
  });
});

describe('Game registry resolution & lazy module-surface validation', () => {
  const sampleGame: GameDefinition = {
    id: 'memory-canary',
    name: 'Memory Canary',
    primaryCategory: 'Memory',
    secondaryDomains: ['Attention'],
    sdkVersion: '1.0.0',
    gameVersion: '1.0.0',
    generatorVersion: '1.0.0',
    contentVersion: null,
    hasTutorial: true,
  };

  it('caches static surface rejections while retrying transient import failures', async () => {
    let transientCalls = 0;
    let badSurfaceCalls = 0;

    registerGameDefinitions([sampleGame, { ...sampleGame, id: 'bad-surface' }], {
      loaders: {
        'memory-canary': async () => {
          transientCalls += 1;
          if (transientCalls === 1) throw new Error('chunk load timeout');
          return { default: () => null, gameDefinition: sampleGame };
        },
        'bad-surface': async () => {
          badSurfaceCalls += 1;
          return { default: 42 };
        },
      },
    });

    try {
      // Transient import error is NOT cached as a static rejection
      await assert.rejects(() => getValidatedGameModule('memory-canary'), /could not be imported/);
      assert.deepEqual(getRejectedGameIds(), []);

      // Second open retries and succeeds
      const mod = await getValidatedGameModule('memory-canary');
      assert.equal(typeof mod.default, 'function');
      assert.equal(transientCalls, 2);

      // Static surface violation IS cached (silence expected registry console.error)
      const origError = console.error;
      console.error = () => undefined;
      try {
        await assert.rejects(() => getValidatedGameModule('bad-surface'), /does not satisfy/);
        await assert.rejects(() => getValidatedGameModule('bad-surface'), /does not satisfy/);
      } finally {
        console.error = origError;
      }
      assert.equal(badSurfaceCalls, 1);
      assert.deepEqual(getRejectedGameIds(), ['bad-surface']);

      // Retired tombstones resolve when not in active catalog
      const retired = resolveGameMetadata('memory-sequence-memory');
      assert.equal(retired?.retired, true);
      assert.equal(retired?.supersededByGameId, 'memory');
    } finally {
      resetGameModuleValidationForTests();
      registerGameDefinitions([]);
    }
  });
});
