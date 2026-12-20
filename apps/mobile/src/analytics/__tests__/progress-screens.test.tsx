/**
 * Render tests for the W09 Progress/Insights UX additions.
 *
 * Lives under the analytics feature's owned test directory (worker packet
 * ownership) but exercises the Progress screens as BARE routes with `@/db`
 * mocked, mirroring `src/app/__tests__/progress-insights.test.tsx`. Covers the
 * surfaces added in this packet: training-balance card, staleness indicator,
 * per-game recent-vs-lifetime arrow, recent-form record, lower-is-better
 * reaction trend labeling, domain personal best + window stats, and the
 * activity recency stat — plus the new-player guard that keeps the overview's
 * db-unavailable visual baseline stable.
 */

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import type { ComponentType } from 'react';

import type {
  AppDatabase,
  DomainRating,
  GameAggregate,
  GameSessionRecord,
  RatingHistoryEntry,
} from '@/db';
import type { GameDefinition } from '@/sdk';
import ProgressScreen from '@/app/(tabs)/progress';
import ProgressGameScreen from '@/app/progress-game';
import ProgressDomainScreen from '@/app/progress-domain';
import ProgressActivityScreen from '@/app/progress-activity';
import { registerGameDefinitions } from '@/registry/registry';
import { allowDbDataLoadLogs } from '@/test-utils';
import { localDateString } from '@/workout/today';

const mockDbState: { db: AppDatabase | null } = { db: null };

jest.mock('@/db', () => {
  const actual = jest.requireActual('@/db') as Record<string, unknown>;
  return {
    ...actual,
    getDb: () => mockDbState.db,
    initDatabase: jest.fn(async () => undefined),
  };
});

// Frozen per test: the screens compare fixture timestamps against Date.now()
// during render, so capturing the real clock at module import made recency and
// staleness expectations boundary-sensitive (campaign 065 hygiene).
const NOW = 1_700_000_000_000;
const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => {
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
});

afterEach(() => {
  jest.restoreAllMocks();
});

/** Minimal valid definition so registry lookups resolve a primary domain. */
const MEMORY_DEF: GameDefinition = {
  id: 'memory-match',
  name: 'Memory Match',
  primaryCategory: 'Memory',
  description: 'A memory game',
  sdkVersion: '0.1.0',
  gameVersion: '1.0.0',
  generatorVersion: '1',
  contentVersion: null,
  hasTutorial: true,
};

function renderBare(Screen: ComponentType, initialUrl: string) {
  const routeKey = initialUrl.split('?')[0].replace(/^\//, '') || 'index';
  return renderRouter({ [routeKey]: () => <Screen /> } as Record<string, ComponentType>, {
    initialUrl,
  });
}

function makeSession(over: Partial<GameSessionRecord>): GameSessionRecord {
  return {
    id: 's1',
    gameId: 'memory-match',
    gameVersion: 1000000,
    generatorVersion: 1000000,
    scoringVersion: 1000000,
    seed: 1,
    difficulty: { challengeRating: 0.5 },
    rawResult: { score: 120, accuracy: 0.9, avgResponseMs: 400 },
    normalizedResult: 0.8,
    xp: 50,
    startedAt: NOW - 90_000,
    completedAt: NOW - 90_000,
    durationMs: 90_000,
    ...over,
  };
}

function makeFakeDb(over: {
  ratings?: DomainRating[];
  history?: RatingHistoryEntry[];
  recent?: GameSessionRecord[];
  aggregates?: GameAggregate[];
  byGame?: GameSessionRecord[];
  totalXp?: number;
  balance?: number;
} = {}): AppDatabase {
  const recent = over.recent ?? [];
  const byGame = over.byGame ?? recent;
  const dailyMap = new Map<string, number>();
  const gameCounts: Record<string, number> = {};
  for (const session of recent) {
    const day = localDateString(new Date(session.completedAt));
    dailyMap.set(day, (dailyMap.get(day) ?? 0) + 1);
    gameCounts[session.gameId] = (gameCounts[session.gameId] ?? 0) + 1;
  }
  const activityDates = [...dailyMap.keys()].sort();
  const dailyRows = [...dailyMap.entries()].map(([day, count]) => ({ day, count }));

  return {
    sessions: {
      getTotalXp: async () => over.totalXp ?? 0,
      getAggregates: async () => over.aggregates ?? [],
      listRecent: async () => recent,
      listLightweight: async () => [],
      listByGame: async () => byGame,
      getCount: async () => recent.length,
      getGameIdCounts: async () => gameCounts,
      getDailySessionCounts: async () => dailyRows,
      getDistinctActivityDates: async () => activityDates,
      getGameAggregate: async () => null,
      getById: async () => null,
    },
    ratings: {
      getHistory: async () => over.history ?? [],
      getRatings: async () => over.ratings ?? [],
      getRating: async () => null,
    },
    xpAwards: { getTotalAwardedXp: async () => 0 },
    ledger: { getBalance: async () => over.balance ?? 0 },
    favorites: { isFavorite: async () => false },
    profile: { get: async () => ({ settings: {} }) },
    achievements: { listUnlocks: async () => [] },
    quests: {
      listProgressForPeriod: async () => [],
      listProgressForQuest: async () => [],
    },
  } as unknown as AppDatabase;
}

// 072: this suite renders the Progress screen against a partial db mock, so the
// data read legitimately fails and `useDbData` logs each attempt. Declared per
// test because the console gate clears its expectations between tests; anything
// else logged here still fails.
beforeEach(() => {
  allowDbDataLoadLogs();
});

describe('Progress overview — W09 additions', () => {
  beforeEach(() => {
    registerGameDefinitions([MEMORY_DEF]);
    mockDbState.db = null;
  });

  it('shows the unplayed empty state without recent expedition rows for a new player', async () => {
    mockDbState.db = makeFakeDb();
    const result = renderBare(ProgressScreen, '/progress');
    await result;
    expect(screen.getByTestId('brio-stats-empty')).toBeOnTheScreen();
    expect(screen.getByTestId('brio-index-value')).toHaveTextContent('—');
    expect(screen.getByTestId('brio-mind-map-card')).toHaveTextContent(/0\/8 realms/);
    expect(screen.queryByTestId('brio-recent-sessions')).toBeNull();
  });

  it('shows realm coverage, recency, and honest unrated spotlight with data', async () => {
    const recent = [
      makeSession({ id: 'a', completedAt: NOW - 1 * DAY, normalizedResult: 0.9 }),
      makeSession({ id: 'b', completedAt: NOW - 2 * DAY, normalizedResult: 0.7 }),
      // Older, weaker session retained in activity history.
      makeSession({ id: 'c', completedAt: NOW - 40 * DAY, normalizedResult: 0.4 }),
    ];
    const aggregates: GameAggregate[] = [
      { gameId: 'memory-match', count: 3, avgNormalized: 2 / 3, bestNormalized: 0.9, lastCompletedAt: NOW - 1 * DAY },
    ];
    mockDbState.db = makeFakeDb({
      recent,
      aggregates,
      ratings: [{ domain: 'Memory', rating: 1040, sessions: 3, updatedAt: NOW - 1 * DAY }],
      history: [
        { id: 1, sessionId: 'c', domain: 'Memory', delta: 40, ratingAfter: 1040, createdAt: NOW - 40 * DAY },
      ],
    });
    const result = renderBare(ProgressScreen, '/progress');
    await result;

    expect(screen.queryByTestId('brio-stats-empty')).toBeNull();
    expect(screen.getByTestId('brio-index-value')).toHaveTextContent(/1,?040/);
    expect(screen.getByTestId('brio-mind-map-card')).toHaveTextContent(/1\/8 realms/);
    expect(screen.getByTestId('brio-spotlight-rating')).toHaveTextContent(/1,?040/);
    expect(screen.getByTestId('brio-domain-spotlight')).toHaveTextContent(/3 sessions/);
    // Untrained domains are called out honestly when inspected.
    await fireEvent.press(screen.getByTestId('brio-radar-vertex-speed'));
    expect(screen.getByTestId('brio-spotlight-rating')).toHaveTextContent('Unrated');
    expect(screen.getByTestId('brio-domain-spotlight')).toHaveTextContent(/0 sessions/);
    // Recent expeditions preserve recency and percentage scores.
    expect(screen.getByTestId('brio-session-row-a')).toHaveTextContent(/Memory Match/);
    expect(screen.getByTestId('brio-session-row-a')).toHaveTextContent(/Yesterday/);
    expect(screen.getByTestId('brio-session-row-a')).toHaveTextContent(/90%/);
    expect(screen.getByTestId('brio-session-row-b')).toHaveTextContent(/2d ago/);
    expect(screen.getByTestId('brio-session-row-b')).toHaveTextContent(/70%/);
  });
});

describe('Per-game drill-down — W09 additions', () => {
  beforeEach(() => {
    registerGameDefinitions([MEMORY_DEF]);
    mockDbState.db = null;
  });

  it('labels the reaction trend as lower-is-better and shows recent form', async () => {
    const sessions = [
      makeSession({
        id: 'a',
        completedAt: NOW - 10 * DAY,
        normalizedResult: 0.6,
        rawResult: { score: 100, accuracy: 0.8, avgResponseMs: 500 },
        durationMs: 100_000,
      }),
      makeSession({
        id: 'b',
        completedAt: NOW - 5 * DAY,
        normalizedResult: 0.8,
        rawResult: { score: 150, accuracy: 0.9, avgResponseMs: 400 },
        durationMs: 80_000,
      }),
    ];
    mockDbState.db = makeFakeDb({ byGame: sessions });
    const result = renderBare(ProgressGameScreen, '/progress-game?gameId=memory-match');
    await result;

    expect(screen.getByTestId('progress-game-trend-reaction')).toBeOnTheScreen();
    expect(screen.getByText('Reaction time (lower is better)')).toBeOnTheScreen();
    expect(screen.getByText('Last 2 avg')).toBeOnTheScreen();
    // Difficulty trend is rendered neutrally.
    expect(screen.getByText('Difficulty (challenge rating)')).toBeOnTheScreen();
  });
});

describe('Per-domain drill-down — W09 additions', () => {
  beforeEach(() => {
    registerGameDefinitions([MEMORY_DEF]);
    mockDbState.db = null;
  });

  it('shows the personal best and window stats for a trained domain', async () => {
    mockDbState.db = makeFakeDb({
      ratings: [{ domain: 'Memory', rating: 1020, sessions: 3, updatedAt: NOW - 2 * DAY }],
      history: [
        { id: 1, sessionId: 'a', domain: 'Memory', delta: 60, ratingAfter: 1060, createdAt: NOW - 20 * DAY },
        { id: 2, sessionId: 'b', domain: 'Memory', delta: -40, ratingAfter: 1020, createdAt: NOW - 2 * DAY },
      ],
      recent: [makeSession({ completedAt: NOW - 1 * DAY })],
    });
    const result = renderBare(ProgressDomainScreen, '/progress-domain?domain=Memory');
    await result;

    expect(screen.getByTestId('progress-domain-summary')).toBeOnTheScreen();
    // Best ever was 1060 even though current is 1020.
    expect(screen.getByTestId('progress-domain-best')).toHaveTextContent(/1060/);
    expect(screen.getByTestId('progress-domain-stats')).toBeOnTheScreen();
    // Freshness copy is grammatical prose (F-9 regression): 2 days, plural.
    expect(screen.getByText(/trained 2 days ago/)).toBeOnTheScreen();
  });

  it('renders "trained today" instead of "0 days ago" for same-day training', async () => {
    mockDbState.db = makeFakeDb({
      ratings: [{ domain: 'Memory', rating: 1020, sessions: 3, updatedAt: NOW }],
      history: [
        { id: 1, sessionId: 'a', domain: 'Memory', delta: 60, ratingAfter: 1020, createdAt: NOW },
      ],
      recent: [makeSession({ completedAt: NOW })],
    });
    await renderBare(ProgressDomainScreen, '/progress-domain?domain=Memory');

    expect(screen.getByText(/trained today/)).toBeOnTheScreen();
    expect(screen.queryByText(/0 days ago/)).toBeNull();
  });

  it('renders "yesterday" instead of "1 days ago" for one-day-old training', async () => {
    mockDbState.db = makeFakeDb({
      ratings: [{ domain: 'Memory', rating: 1020, sessions: 3, updatedAt: NOW - 1 * DAY }],
      history: [
        { id: 1, sessionId: 'a', domain: 'Memory', delta: 60, ratingAfter: 1020, createdAt: NOW - 1 * DAY },
      ],
      recent: [makeSession({ completedAt: NOW - 1 * DAY })],
    });
    await renderBare(ProgressDomainScreen, '/progress-domain?domain=Memory');

    expect(screen.getByText(/trained yesterday/)).toBeOnTheScreen();
    expect(screen.queryByText(/1 days ago/)).toBeNull();
  });

  it('does not present a no-response zero sentinel as domain reaction performance', async () => {
    mockDbState.db = makeFakeDb({
      ratings: [{ domain: 'Memory', rating: 945, sessions: 1, updatedAt: NOW }],
      recent: [makeSession({ rawResult: { score: 0, accuracy: 0, avgResponseMs: 0, fastestResponseMs: 0 }, normalizedResult: 0 })],
    });
    await renderBare(ProgressDomainScreen, '/progress-domain?domain=Memory');
    expect(screen.getByTestId('progress-domain-stats')).toBeOnTheScreen();
    expect(screen.getByTestId('progress-domain-accuracy')).toBeOnTheScreen();
    expect(screen.queryByTestId('progress-domain-reaction')).toBeNull();
    expect(screen.queryByText('0ms recent')).toBeNull();
  });
});

describe('Activity calendar — W09 additions', () => {
  beforeEach(() => {
    registerGameDefinitions([]);
    mockDbState.db = null;
  });

  it('shows days-since-last-session and active share', async () => {
    mockDbState.db = makeFakeDb({
      recent: [
        makeSession({ id: 'a', completedAt: NOW - 1 * DAY }),
        makeSession({ id: 'b', completedAt: NOW - 3 * DAY }),
      ],
    });
    const result = renderBare(ProgressActivityScreen, '/progress-activity');
    await result;
    expect(screen.getByTestId('progress-activity-summary')).toHaveTextContent(/Last session 1 day ago/);
    expect(screen.getByTestId('progress-activity-share')).toBeOnTheScreen();
  });

  // Constitution §14. Local components keep these valid on every host timezone.
  const localAt = (m: number, d: number, h: number, min = 0) =>
    new Date(2026, m - 1, d, h, min).getTime();

  it.each([
    ['late evening', localAt(9, 11, 22), localAt(9, 11, 20), 'Sep 11'],
    ['just after midnight', localAt(9, 11, 2), localAt(9, 11, 1), 'Sep 11'],
    // 00:10 minus five 24-hour steps lands on Mar 6 across the spring-forward.
    ['across a DST change', localAt(3, 12, 0, 10), localAt(3, 7, 12), 'Mar 7'],
  ])('labels the busiest day with its local date (%s)', async (_case, now, completedAt, label) => {
    jest.spyOn(Date, 'now').mockReturnValue(now);
    mockDbState.db = makeFakeDb({ recent: [makeSession({ id: 'a', completedAt })] });
    await renderBare(ProgressActivityScreen, '/progress-activity');
    expect(screen.getByText(new RegExp(`Busiest day: ${label} `))).toBeOnTheScreen();
  });
});
