import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { getDb } from '@/db';
import type { SQLiteAdapter } from '@/db/adapter';
import { createMigratedDb } from '@/db/__tests__/helpers';
import { LedgerRepository } from '@/db/ledger';
import { RatingRepository } from '@/db/rating';
import { SessionRepository } from '@/db/sessions';
import { createRatingPipeline } from '@/rating/pipeline';
import { DIFFICULTY_LEVELS, resolveDifficulty } from '@/sdk/types/difficulty';
import { packVersion } from '@/sdk/version-pack';
import { expectConsoleNoise } from '@/test-utils';
import {
  challengeRatingForDifficulty,
  persistStudioGameSession,
  type StudioSessionCommitInput,
} from '../studio-persist';

jest.mock('@/db', () => ({ getDb: jest.fn() }));

const mockGetDb = jest.mocked(getDb);
const NOW = 1_700_000_000_000;

function input(overrides: Partial<StudioSessionCommitInput> = {}): StudioSessionCommitInput {
  return {
    sessionId: 'studio-1',
    gameId: 'math-deal-hunter',
    gameVersion: '1.2.3',
    generatorVersion: '2.3.4',
    scoringVersion: '3.4.5',
    difficulty: 'normal',
    challengeRating: challengeRatingForDifficulty('normal'),
    difficultyParams: {},
    seed: '1',
    normalizedResult: 0.4,
    rawMetrics: { accuracy: 0.4 },
    startedAtMs: NOW - 100,
    completedAtMs: NOW,
    activeDurationMs: 100,
    pausedDurationMs: 0,
    ...overrides,
  };
}

describe('studio sessions use the shared result contract', () => {
  let adapter: SQLiteAdapter;
  let sessions: SessionRepository;

  beforeEach(async () => {
    jest.clearAllMocks();
    adapter = await createMigratedDb();
    sessions = new SessionRepository(
      adapter,
      () => NOW,
      createRatingPipeline({ getDomains: () => ['Math', 'Speed', 'Logic & Problem Solving'] }),
    );
    mockGetDb.mockReturnValue({ sessions } as unknown as ReturnType<typeof getDb>);
  });

  afterEach(async () => {
    await adapter.close();
  });

  it.each(DIFFICULTY_LEVELS)('uses SDK challenge units for %s', (level) => {
    expect(challengeRatingForDifficulty(level)).toBe(resolveDifficulty(level).challengeRating);
  });

  it('calibrates a below-baseline Normal result downward in the actual SQLite writer', async () => {
    const result = await persistStudioGameSession(input());

    expect(result.ok).toBe(true);
    const ratings = await new RatingRepository(adapter, () => NOW).getRatings();
    expect(ratings.find((rating) => rating.domain === 'Math')?.rating).toBe(997);
    expect(ratings.find((rating) => rating.domain === 'Speed')?.rating).toBe(998);
    expect(ratings.find((rating) => rating.domain === 'Logic & Problem Solving')?.rating).toBe(998);
    expect((await sessions.getById('studio-1'))?.difficulty).toMatchObject({ challengeRating: 0.5 });
  });

  it('returns the same newly earned coins the transaction credits, with no replay award', async () => {
    const result = await persistStudioGameSession(input());

    expect(result.ok).toBe(true);
    expect(await new LedgerRepository(adapter, () => NOW).getBalance()).toBe(5);
    expect(result.coins).toBe(5);
    const replay = await persistStudioGameSession(input());
    expect(replay.ok).toBe(true);
    expect(replay.coins).toBe(0);
    expect(await new LedgerRepository(adapter, () => NOW).getBalance()).toBe(5);
  });

  it('stores canonical packed version numbers while retaining semantic diagnostics', async () => {
    const result = await persistStudioGameSession(input());
    expect(result.ok).toBe(true);
    const stored = await sessions.getById('studio-1');
    expect(stored).toMatchObject({
      gameVersion: packVersion('1.2.3'),
      generatorVersion: packVersion('2.3.4'),
      scoringVersion: packVersion('3.4.5'),
      rawResult: { gameVersion: '1.2.3', generatorVersion: '2.3.4', scoringVersion: '3.4.5' },
    });
  });

  it('keeps the absent-generator sentinel and an intentionally adapted challenge', async () => {
    const result = await persistStudioGameSession(input({ generatorVersion: null, challengeRating: 0.64 }));
    expect(result.ok).toBe(true);
    expect(await sessions.getById('studio-1')).toMatchObject({
      generatorVersion: 0,
      difficulty: { challengeRating: 0.64 },
    });
  });

  it('falls back to the canonical difficulty challengeRating when challengeRating is omitted', async () => {
    const omitted = input({ difficulty: 'hard' });
    delete (omitted as { challengeRating?: number }).challengeRating;

    const result = await persistStudioGameSession(omitted);
    expect(result.ok).toBe(true);
    expect(await sessions.getById('studio-1')).toMatchObject({
      difficulty: { level: 'hard', challengeRating: challengeRatingForDifficulty('hard') },
    });
  });

  it('persists a live adaptive challengeRating instead of static 0.5, including boundary 0', async () => {
    const high = await persistStudioGameSession(
      input({ sessionId: 'studio-high', difficulty: 'adaptive', challengeRating: 0.82, normalizedResult: 0.75 }),
    );
    expect(high.ok).toBe(true);
    expect(await sessions.getById('studio-high')).toMatchObject({
      difficulty: { level: 'adaptive', challengeRating: 0.82 },
    });

    const zero = await persistStudioGameSession(
      input({ sessionId: 'studio-zero', difficulty: 'adaptive', challengeRating: 0, normalizedResult: 0.5 }),
    );
    expect(zero.ok).toBe(true);
    expect(await sessions.getById('studio-zero')).toMatchObject({
      difficulty: { level: 'adaptive', challengeRating: 0 },
    });
  });

  it('reports malformed version metadata as a failed save without writing progress', async () => {
    await expectConsoleNoise(/failed to persist completed session studio-1.*packVersion/s, async () => {
      await expect(persistStudioGameSession(input({ gameVersion: '1.bad.0' }))).resolves.toMatchObject({
        ok: false,
        coins: 0,
        error: expect.stringContaining('packVersion'),
      });
    });
    expect(await sessions.getCount()).toBe(0);
  });

  it.each([550, -1, Number.NaN, Number.POSITIVE_INFINITY])(
    'refuses an incompatible challenge value (%s) before writing progress',
    async (challengeRating) => {
      const result = await persistStudioGameSession(input({ challengeRating }));
      expect(result.ok).toBe(false);
      expect(result.error).toMatch(/challengeRating/);
      expect(await sessions.getCount()).toBe(0);
      expect(await new LedgerRepository(adapter, () => NOW).getBalance()).toBe(0);
    },
  );
});
