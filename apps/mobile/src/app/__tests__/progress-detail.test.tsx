/**
 * Progress detail screen tests (WP-3F).
 *
 * Renders the real route tree (expo-router testing-library) with the `@/db`
 * module mocked to a fake AppDatabase, so the screen can be exercised with
 * empty and fabricated data. Covers the per-domain history / per-game
 * records / recent sessions sections, their empty states, the Progress tab's
 * "Full history" entry, and the per-game record link into
 * `/game-detail/[id]`.
 *
 * Notes on the mock: the factory only closes over the `mockDbState` holder
 * (it never reads the binding at factory-execution time), so it is safe
 * regardless of whether babel-plugin-jest-hoist moves the jest.mock call
 * above the imports.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, renderRouter, screen, within } from 'expo-router/testing-library';
import { StyleSheet } from 'react-native';

import type { AppDatabase, GameAggregate, GameSessionRecord, RatingHistoryEntry } from '@/db';
import { registerGameDefinitions } from '@/registry/registry';
import { withBootstrapContract , allowDbDataLoadLogs } from '@/test-utils';

/** Test-only db state holder served by the mocked `@/db` module below. */
const mockDbState: { db: AppDatabase | null } = { db: null };

jest.mock('@/db', () => {
  const actual = jest.requireActual('@/db') as Record<string, unknown>;
  return {
    ...actual,
    getDb: () => mockDbState.db,
    // Resolve initialization: the root layout treats only an initDatabase
    // failure as a storage-unavailable condition. Progression seeding runs
    // against the fake db and is non-fatal, so the tree still renders.
    initDatabase: jest.fn(async () => undefined),
  };
});

/**
 * Fake AppDatabase covering every repository method the app screens in this
 * test tree call. `overrides` seed the three progress-detail data sources;
 * everything else degrades to harmless empty results.
 */
function makeFakeDb(overrides: {
  history?: RatingHistoryEntry[];
  aggregates?: GameAggregate[];
  recent?: GameSessionRecord[];
} = {}): AppDatabase {
  const history = overrides.history ?? [];
  const aggregates = overrides.aggregates ?? [];
  const recent = overrides.recent ?? [];
  // The classified bootstrap requires a progression-capable db; the partial
  // fake above only implements the reads the progress screens use.
  return withBootstrapContract({
    sessions: {
      getTotalXp: async () => 0,
      getAggregates: async () => aggregates,
      listRecent: async () => recent,
      listByGame: async () => [],
      getGameAggregate: async () => null,
      getMasteryInputByGame: async () => null,
      getById: async () => null,
      getCount: async () => recent.length,
      getGameIdCounts: async () => ({}),
      getDailySessionCounts: async () => [],
      getDistinctActivityDates: async () => [],
    },
    ratings: {
      getHistory: async () => history,
      getRatings: async () => [],
      getRating: async () => null,
    },
    ledger: { getBalance: async () => 0 },
    // loadBrioJournal / loadProgressSnapshot reads XP awards & profile settings.
    xpAwards: { getTotalAwardedXp: async () => 0 },
    favorites: { isFavorite: async () => false },
    profile: { get: async () => ({ settings: {} }) },
    achievements: { listUnlocks: async () => [] },
    quests: {
      listProgressForPeriod: async () => [],
      listProgressForQuest: async () => [],
    },
  });
}

/** Register a single fabricated game so record rows render its name. */
// 072: this suite deliberately exercises load-failure paths (db-unavailable
// fallbacks, retries, partial mocks), and `useDbData` logs each one. Declared
// per test, because the console gate clears its expectations between tests.
// Anything else logged here still fails the gate.
beforeEach(() => {
  allowDbDataLoadLogs();
});

describe('progress detail screen', () => {
  beforeEach(() => {
    registerGameDefinitions([]);
    mockDbState.db = null;
  });

  // Full-router renders are CPU-bound: ~3s in isolation but >15s under a
  // fully parallel jest worker pool on slower hosts, so pin generous explicit
  // timeouts instead of relying on the 15s default.
  it('renders explanatory empty states without data', async () => {
    mockDbState.db = makeFakeDb();
    const result = renderRouter('./src/app', { initialUrl: '/progress-detail' });
    await result;

    expect(screen.getByTestId('progress-detail-title')).toBeOnTheScreen();
    expect(screen.getByTestId('progress-detail-browse-empty')).toBeOnTheScreen();
    expect(screen.getByTestId('progress-detail-back')).toBeOnTheScreen();
    expect(screen.getByTestId('progress-detail-domains')).toBeOnTheScreen();
    expect(screen.getByTestId('progress-detail-games')).toBeOnTheScreen();
    expect(screen.getByTestId('progress-detail-sessions')).toBeOnTheScreen();
    expect(screen.getByTestId('progress-detail-domains-empty')).toBeOnTheScreen();
    expect(screen.getByTestId('progress-detail-games-empty')).toBeOnTheScreen();
    expect(screen.getByTestId('progress-detail-sessions-empty')).toBeOnTheScreen();
  }, 30_000);

  it('renders domain history, game records and recent sessions from the db', async () => {
    mockDbState.db = makeFakeDb({
      // Newest first, as `ratings.getHistory` returns them.
      history: [
        { id: 3, sessionId: 's3', domain: 'Memory', delta: 12, ratingAfter: 1022, createdAt: 3_000 },
        { id: 2, sessionId: 's2', domain: 'Speed', delta: -5, ratingAfter: 995, createdAt: 2_000 },
        { id: 1, sessionId: 's1', domain: 'Memory', delta: 10, ratingAfter: 1010, createdAt: 1_000 },
      ],
      aggregates: [
        {
          gameId: 'memory',
          count: 3,
          avgNormalized: 0.7,
          bestNormalized: 0.9,
          lastCompletedAt: 5_000,
        },
      ],
      recent: [
        {
          id: 'r1',
          gameId: 'memory',
          gameVersion: 1000000,
          generatorVersion: 1000000,
          scoringVersion: 1000000,
          seed: 1,
          difficulty: { level: 'normal' },
          rawResult: {},
          normalizedResult: 0.9,
          xp: 50,
          // Local components: the "Jan 1" label below is a local date (§14).
          startedAt: new Date(2026, 0, 1, 11, 59).getTime(),
          completedAt: new Date(2026, 0, 1, 12).getTime(),
          durationMs: 60_000,
        },
      ],
    });
    const result = renderRouter('./src/app', { initialUrl: '/progress-detail' });
    await result;

    // Device capture at font scale 2 showed the count badge cut to "1 ses".
    // A wrapping row lets the intact badge move below the long tracked title.
    const pbHeader = screen.getByTestId('progress-detail-pb-header');
    expect(StyleSheet.flatten(pbHeader.props.style).flexWrap).toBe('wrap');
    expect(within(pbHeader).getByText('1 session')).toBeOnTheScreen();
    expect(within(pbHeader).getByText('Best session performance')).toBeOnTheScreen();
    expect(within(screen.getByTestId('progress-detail-pb')).getByText(/Memory · Jan 1/)).toBeOnTheScreen();

    // Per-domain history: one block per domain, entries carry rating + delta.
    expect(screen.getByTestId('progress-detail-domain-memory')).toBeOnTheScreen();
    expect(screen.getByTestId('progress-detail-domain-speed')).toBeOnTheScreen();
    expect(screen.getByTestId('progress-detail-domain-entry-1')).toHaveTextContent(/\+10/);
    expect(screen.getByTestId('progress-detail-domain-entry-3')).toHaveTextContent(/1022/);
    expect(screen.getByTestId('progress-detail-domain-entry-2')).toHaveTextContent(/-5/);
    expect(screen.queryByTestId('progress-detail-domains-empty')).toBeNull();

    // Per-game records: name, session count and best score.
    expect(screen.queryByTestId('progress-detail-games-empty')).toBeNull();
    const gameRow = screen.getByTestId('progress-detail-game-memory');
    expect(within(gameRow).getByText('Memory')).toBeOnTheScreen();
    expect(gameRow).toHaveTextContent(/3×/);
    expect(gameRow).toHaveTextContent(/best 90%/);

    // Recent sessions: a row per session linking to the results route.
    expect(screen.queryByTestId('progress-detail-sessions-empty')).toBeNull();
    expect(screen.getByTestId('progress-detail-session-r1')).toHaveTextContent(/90%/);

    // Consolidated Training History omits redundant trend chart cards.
    expect(screen.queryByTestId('progress-detail-rolling')).toBeNull();
    expect(screen.queryByTestId('progress-detail-accuracy')).toBeNull();
    expect(screen.queryByTestId('progress-detail-reaction')).toBeNull();

    // Settle router effects before pressing: under a fully parallel jest
    // worker pool renderRouter's promise can resolve before all routes are
    // mounted, turning the first press into an unhandled NAVIGATE action.
    await act(async () => {});
    // The record row navigates to the game detail route.
    await fireEvent.press(gameRow);
    await act(async () => {});
    expect(result.getPathname()).toBe('/game-detail/memory');
    expect(screen.getByTestId('game-detail-title')).toBeOnTheScreen();
  }, 30_000);

  it('bounds the initial domain tail and reveals earlier loaded evidence on request', async () => {
    mockDbState.db = makeFakeDb({ history: Array.from({ length: 5 }, (_, index) => ({
      id: 5 - index, sessionId: `s${5 - index}`, domain: 'Memory', delta: 10,
      ratingAfter: 1050 - index * 10, createdAt: 5000 - index * 1000,
    })) });
    await renderRouter('./src/app', { initialUrl: '/progress-detail' });
    expect(screen.getByTestId('progress-detail-scope')).toHaveTextContent(/up to 120/);
    expect(screen.queryByTestId('progress-detail-domain-entry-1')).toBeNull();
    expect(screen.getByTestId('progress-detail-domain-entry-3')).toHaveTextContent(/1030/);
    await fireEvent.press(screen.getByTestId('progress-detail-domain-toggle-memory'));
    expect(screen.getByTestId('progress-detail-domain-entry-1')).toHaveTextContent(/1010/);
    expect(screen.getByTestId('progress-detail-domain-entry-5')).toHaveTextContent(/1050/);
    await fireEvent.press(screen.getByTestId('progress-detail-domain-toggle-memory'));
    expect(screen.queryByTestId('progress-detail-domain-entry-1')).toBeNull();
  }, 30_000);

  it('opens the detail screen from the Progress tab link', async () => {
    mockDbState.db = makeFakeDb();
    const result = renderRouter('./src/app', { initialUrl: '/progress' });
    await result;

    expect(screen.getByTestId('brio-stats-details-pill')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('brio-stats-details-pill'));
    await act(async () => {});

    expect(result.getPathname()).toBe('/progress-detail');
    expect(screen.getByTestId('progress-detail-title')).toBeOnTheScreen();
    expect(screen.getByTestId('progress-detail-sessions-empty')).toBeOnTheScreen();
  }, 30_000);
});
