import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  IllegalTransitionError,
  SessionLifecycle,
  createFakeClock,
  createRng,
  isTerminalSessionStatus,
  orderUnseenFirst,
  recordSeenIds,
  type SessionStatus,
} from '@/sdk';
import { packVersion, unpackVersion } from '@/sdk/version-pack';

describe('Core SDK & domain deterministic property-based invariants', () => {
  it('verifies SessionLifecycle transition table and monotonic timing across 200 random operation traces', () => {
    const rng = createRng('session-lifecycle-pbt-2026');
    const ops = ['start', 'pause', 'resume', 'complete', 'abandon'] as const;

    for (let trace = 0; trace < 200; trace += 1) {
      const clock = createFakeClock(1_000);
      const lifecycle = new SessionLifecycle({ clock });
      let expectedActiveMs = 0;
      let expectedPausedMs = 0;

      for (let step = 0; step < 20; step += 1) {
        const dt = Math.floor(rng.next() * 500);
        const beforeStatus: SessionStatus = lifecycle.status;
        clock.advance(dt);
        if (beforeStatus === 'active') expectedActiveMs += dt;
        if (beforeStatus === 'paused') expectedPausedMs += dt;

        assert.equal(lifecycle.elapsedMs(), expectedActiveMs);
        assert.equal(lifecycle.pausedDurationMs(), expectedPausedMs);

        const op = ops[Math.floor(rng.next() * ops.length)];
        const legal =
          (op === 'start' && beforeStatus === 'created') ||
          (op === 'pause' && beforeStatus === 'active') ||
          (op === 'resume' && beforeStatus === 'paused') ||
          ((op === 'complete' || op === 'abandon') &&
            (beforeStatus === 'active' || beforeStatus === 'paused'));

        if (legal) {
          lifecycle[op]();
          if (op === 'complete' || op === 'abandon') {
            assert.equal(isTerminalSessionStatus(lifecycle.status), true);
          }
        } else {
          assert.throws(() => lifecycle[op](), IllegalTransitionError);
          assert.equal(lifecycle.status, beforeStatus);
        }
      }
    }
  });

  it('verifies packVersion/unpackVersion exact round-trip and strict ordering across 250 random semvers', () => {
    const rng = createRng('semver-pack-pbt-2026');
    const triples: Array<[number, number, number]> = [];

    for (let i = 0; i < 250; i += 1) {
      const major = Math.floor(rng.next() * 50);
      const minor = Math.floor(rng.next() * 999);
      const patch = Math.floor(rng.next() * 999);
      triples.push([major, minor, patch]);

      const str = `${major}.${minor}.${patch}`;
      const packed = packVersion(str);
      assert.equal(unpackVersion(packed), str);
    }

    for (let i = 1; i < triples.length; i += 1) {
      const a = triples[i - 1];
      const b = triples[i];
      const cmp =
        a[0] !== b[0] ? Math.sign(a[0] - b[0]) : a[1] !== b[1] ? Math.sign(a[1] - b[1]) : Math.sign(a[2] - b[2]);
      const pCmp = Math.sign(
        packVersion(`${a[0]}.${a[1]}.${a[2]}`) - packVersion(`${b[0]}.${b[1]}.${b[2]}`),
      );
      assert.equal(pCmp, cmp);
    }
  });

  it('verifies seen-items LRU prioritizes unseen items and respects capacity across 100 random histories', () => {
    const rng = createRng('seen-items-pbt-2026');
    const pool = Array.from({ length: 30 }, (_, i) => ({ id: `item-${i}` }));

    for (let trial = 0; trial < 100; trial += 1) {
      const capacity = 5 + Math.floor(rng.next() * 15);
      let history: readonly string[] = [];
      for (let step = 0; step < 10; step += 1) {
        const picked = pool[Math.floor(rng.next() * pool.length)].id;
        history = recordSeenIds(history, [picked], capacity);
        assert.ok(history.length <= capacity);
        assert.equal(new Set(history).size, history.length);
      }

      const ordered = orderUnseenFirst(pool, history, rng.fork(`trial-${trial}`));
      assert.equal(ordered.length, pool.length);
      const seenSet = new Set(history);
      let encounteredSeen = false;
      for (const item of ordered) {
        if (seenSet.has(item.id)) {
          encounteredSeen = true;
        } else {
          assert.equal(encounteredSeen, false, 'unseen items must always precede seen items');
        }
      }
    }
  });
});
