import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { useLocalSearchParams } from 'expo-router';
import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { StyleSheet, Text } from 'react-native';

import ProgressScreen from '@/app/(tabs)/progress';
import { BRIO_WORLDS } from '@/brio/artwork';
import type { AppDatabase, DomainRating, GameSessionRecord } from '@/db';
import { computeComposite } from '@/rating';
import { registerGameDefinitions } from '@/registry/registry';
import { registry as generatedRegistry } from '@/registry/registry.generated';
import { allowDbDataLoadLogs } from '@/test-utils';
import { localDateString } from '@/workout/today';

const mockDbState: { db: AppDatabase | null } = { db: null };
const mockViewport = { width: 390, height: 844, scale: 1, fontScale: 1 };

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockViewport,
}));

jest.mock('@/db', () => {
  const actual = jest.requireActual('@/db') as Record<string, unknown>;
  return {
    ...actual,
    getDb: () => mockDbState.db,
    initDatabase: jest.fn(async () => undefined),
  };
});

const NOW = 1_700_000_000_000;
const DAY = 24 * 60 * 60 * 1000;
const KNOWN_DOMAINS = BRIO_WORLDS.map((w) => w.category);

beforeEach(() => {
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
  Object.assign(mockViewport, { width: 390, height: 844, scale: 1, fontScale: 1 });
  registerGameDefinitions([]);
  allowDbDataLoadLogs();
});

afterEach(() => {
  jest.restoreAllMocks();
});

function GameDetailStub() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return <Text testID="stats-game-detail-route">{String(id ?? '')}</Text>;
}

function ProgressGameStub() {
  const { gameId } = useLocalSearchParams<{ gameId?: string }>();
  return <Text testID="stats-progress-game-route">{String(gameId ?? '')}</Text>;
}

function renderProgress() {
  return renderRouter(
    {
      progress: () => <ProgressScreen />,
      'game-detail/[id]': GameDetailStub,
      'progress-game': ProgressGameStub,
    },
    { initialUrl: '/progress' },
  );
}

function makeSession(over: Partial<GameSessionRecord> = {}): GameSessionRecord {
  return {
    id: 's1',
    gameId: 'memory',
    gameVersion: 1_000_000,
    generatorVersion: 1_000_000,
    scoringVersion: 1_000_000,
    seed: 1,
    difficulty: { level: 'adaptive', challengeRating: 0.5 },
    rawResult: {},
    normalizedResult: 0.8,
    xp: 40,
    startedAt: NOW - 60_000,
    completedAt: NOW - 30_000,
    durationMs: 30_000,
    ...over,
  };
}

function makeFakeDb(over: {
  ratings?: DomainRating[];
  recent?: GameSessionRecord[];
} = {}): AppDatabase {
  const recent = over.recent ?? [];
  const dailyMap = new Map<string, number>();
  for (const s of recent) {
    const day = localDateString(new Date(s.completedAt));
    dailyMap.set(day, (dailyMap.get(day) ?? 0) + 1);
  }
  const activityDates = [...dailyMap.keys()].sort();
  const dailyRows = [...dailyMap.entries()].map(([day, count]) => ({ day, count }));

  return {
    sessions: {
      getTotalXp: async () => recent.reduce((acc, s) => acc + s.xp, 0),
      getAggregates: async () => [],
      listRecent: async () => recent,
      listLightweight: async () => [],
      listByGame: async () => recent,
      getCount: async () => recent.length,
      getGameIdCounts: async () => ({}),
      getDailySessionCounts: async () => dailyRows,
      getDistinctActivityDates: async () => activityDates,
      getGameAggregate: async () => null,
      getById: async () => null,
    },
    ratings: {
      getHistory: async () => [],
      getRatings: async () => over.ratings ?? [],
      getRating: async () => null,
    },
    xpAwards: { getTotalAwardedXp: async () => 0 },
    ledger: { getBalance: async () => 0 },
    favorites: { isFavorite: async () => false, listFavoriteGameIds: async () => [] },
    profile: { get: async () => ({ settings: {} }) },
    achievements: { listUnlocks: async () => [] },
    quests: {
      listProgressForPeriod: async () => [],
      listProgressForQuest: async () => [],
    },
  } as unknown as AppDatabase;
}

describe('BrioStatsScreen — Skill Rating, info modal, grammar, and responsive radar', () => {
  it('displays canonical Skill Rating matching computeComposite and replaces Brain Index branding', async () => {
    const ratings: DomainRating[] = [
      { domain: 'Memory', rating: 1120, sessions: 4, updatedAt: NOW - DAY },
      { domain: 'Attention', rating: 1040, sessions: 2, updatedAt: NOW - DAY },
    ];
    mockDbState.db = makeFakeDb({
      ratings,
      recent: [makeSession({ id: 's1', completedAt: NOW - DAY })],
    });
    await renderProgress();

    const expected = computeComposite(ratings, KNOWN_DOMAINS, NOW).composite;
    expect(screen.getByText('Skill Rating')).toBeOnTheScreen();
    expect(screen.queryByText(/BRAIN INDEX/i)).toBeNull();
    expect(screen.getByTestId('brio-index-value')).toHaveTextContent(
      new RegExp(expected.toLocaleString().replace(',', ',?')),
    );
  });

  it('opens and closes the How Practice & Ratings Work modal from the 1-tap info pill', async () => {
    mockDbState.db = makeFakeDb({
      ratings: [{ domain: 'Memory', rating: 1050, sessions: 2, updatedAt: NOW }],
      recent: [makeSession()],
    });
    await renderProgress();

    expect(screen.queryByTestId('brio-rating-info-modal')).toBeNull();
    await fireEvent.press(screen.getByTestId('brio-rating-info-btn'));
    expect(screen.getByTestId('brio-rating-info-modal')).toBeOnTheScreen();
    expect(screen.getByTestId('brio-rating-info-title')).toHaveTextContent(
      'How Practice & Ratings Work',
    );
    expect(screen.getByText(/not medical, diagnostic, or general IQ/i)).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('brio-rating-info-close'));
    expect(screen.queryByTestId('brio-rating-info-modal')).toBeNull();
  });

  it('uses singular grammar for 1 Active Day / 1 Session and plural for 2+', async () => {
    mockDbState.db = makeFakeDb({
      ratings: [{ domain: 'Memory', rating: 1020, sessions: 1, updatedAt: NOW }],
      recent: [makeSession({ id: 'day1', completedAt: NOW })],
    });
    await renderProgress();

    expect(screen.getByTestId('brio-stat-worlds')).toHaveTextContent(/1.*Active Day$/);
    expect(screen.getByTestId('brio-stat-sessions')).toHaveTextContent(/1.*Session$/);

    mockDbState.db = makeFakeDb({
      ratings: [{ domain: 'Memory', rating: 1040, sessions: 2, updatedAt: NOW }],
      recent: [
        makeSession({ id: 'day1', completedAt: NOW }),
        makeSession({ id: 'day2', completedAt: NOW - DAY }),
      ],
    });
    await renderProgress();

    expect(screen.getByTestId('brio-stat-worlds')).toHaveTextContent(/2.*Active Days/);
    expect(screen.getByTestId('brio-stat-sessions')).toHaveTextContent(/2.*Sessions/);
  });

  it('scales radar stage responsively on 360px phones without overflow', async () => {
    Object.assign(mockViewport, { width: 360, height: 800, scale: 1, fontScale: 1 });
    mockDbState.db = makeFakeDb();
    await renderProgress();

    const stageStyle = StyleSheet.flatten(
      screen.getByTestId('brio-mind-map-stage').props.style,
    ) as { width?: number; height?: number };
    expect(stageStyle.width).toBe(284);
    expect(stageStyle.height).toBe(284);

    Object.assign(mockViewport, { width: 390, height: 844, scale: 1, fontScale: 1 });
    await renderProgress();
    const wideStageStyle = StyleSheet.flatten(
      screen.getByTestId('brio-mind-map-stage').props.style,
    ) as { width?: number; height?: number };
    expect(wideStageStyle.width).toBe(296);
    expect(wideStageStyle.height).toBe(296);
  });

  it('routes recent sessions for retired games to /progress-game and active games to /game-detail', async () => {
    registerGameDefinitions(generatedRegistry);
    mockDbState.db = makeFakeDb({
      ratings: [{ domain: 'Attention', rating: 1080, sessions: 2, updatedAt: NOW }],
      recent: [
        makeSession({ id: 'retired-1', gameId: 'attention-odd-one-out', completedAt: NOW - 10_000 }),
        makeSession({ id: 'active-1', gameId: 'memory', completedAt: NOW - 20_000 }),
      ],
    });
    await renderProgress();

    await fireEvent.press(screen.getByTestId('brio-session-row-retired-1'));
    expect(await screen.findByTestId('stats-progress-game-route')).toHaveTextContent(
      'attention-odd-one-out',
    );
    expect(screen.queryByTestId('stats-game-detail-route')).toBeNull();

    await screen.unmount();

    await renderProgress();
    await fireEvent.press(screen.getByTestId('brio-session-row-active-1'));
    expect(await screen.findByTestId('stats-game-detail-route')).toHaveTextContent('memory');
  });
});
