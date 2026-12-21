/**
 * Worlds game library render & interaction contract (`BrioGamesScreen`).
 *
 * Exercises `GamesScreen` (`/(tabs)/games`) as a bare route with `@/db` mocked:
 * - Worlds header, search input + clear control, Surprise Me, and 8 Realm Portals
 * - Curated Quest Packs strip (hidden during active realm filter or search)
 * - Responsive Game Cartridge Tile grid with full assistive labels & direct launch
 * - Realm filtering, text search, no-results recovery, empty catalog, and
 *   graceful browseability when the journal DB read fails
 */

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { useLocalSearchParams } from 'expo-router';
import { Text } from 'react-native';
import { fireEvent, renderRouter, screen, within } from 'expo-router/testing-library';

import GamesScreen from '@/app/(tabs)/games';
import { TILE_LONG_PRESS_MS } from '@/brio/game-cartridge-tile';
import type { AppDatabase } from '@/db';
import type { MasteryInput } from '@/mastery/engine';
import { resetProgressionFocusSyncForTests } from '@/progression/focus-sync';
import { registerGameDefinitions, type GameDefinition } from '@/registry/registry';
import { expectConsoleNoise } from '@/test-utils';

const mockDbState: { db: AppDatabase | null } = { db: null };

jest.mock('@/db', () => {
  const actual = jest.requireActual('@/db') as Record<string, unknown>;
  return {
    ...actual,
    getDb: () => mockDbState.db,
    initDatabase: jest.fn(async () => undefined),
  };
});

jest.mock('@/progression', () => {
  const actual = jest.requireActual('@/progression') as Record<string, unknown>;
  return {
    ...actual,
    refreshProgression: jest.fn(async () => ({
      sessions: [],
      lifetime: { sessionCount: 0, totalXp: 0 },
    })),
  };
});

function makeGame(
  id: string,
  name: string,
  primaryCategory: GameDefinition['primaryCategory'],
  description = `${name} trains your brain.`,
): GameDefinition {
  return {
    id,
    name,
    primaryCategory,
    description,
    sdkVersion: '0.1.0',
    gameVersion: '1.0.0',
    generatorVersion: '1.0.0',
    contentVersion: null,
    hasTutorial: false,
  };
}

const GAMES: GameDefinition[] = [
  makeGame('memory-alpha', 'Memory Alpha', 'Memory'),
  makeGame('memory-beta', 'Memory Beta', 'Memory'),
  makeGame('attention-evo', 'Attention Evo', 'Attention'),
  makeGame('speed-sprint', 'Speed Sprint', 'Speed'),
  makeGame('logic-prime', 'Logic Prime', 'Logic & Problem Solving'),
  makeGame('logic-duo', 'Logic Duo', 'Logic & Problem Solving'),
];

function makeFakeDb(
  favoriteIds: readonly string[] = [],
  masteryInputs: readonly MasteryInput[] = [],
  gameCounts: Record<string, number> = {},
): AppDatabase {
  return {
    ratings: {
      getRatings: async () => [],
    },
    favorites: {
      listFavoriteGameIds: async () => [...favoriteIds],
    },
    sessions: {
      listRecent: async () => [],
      getCount: async () => 0,
      getGameIdCounts: async () => ({ ...gameCounts }),
      getDailySessionCounts: async () => [],
      getTotalXp: async () => 0,
      getDistinctActivityDates: async () => [],
      getAggregates: async () => [],
      listSummaries: async () => [],
      getMasteryInputs: async () => [...masteryInputs],
      countSessions: async () => 0,
    },
    ledger: {
      getBalance: async () => 0,
    },
    xpAwards: {
      getTotalAwardedXp: async () => 0,
    },
    profile: {
      get: async () => ({ settings: {} }),
    },
    achievements: {
      listUnlocks: async () => [],
    },
    quests: {
      listProgressForQuest: async () => [],
    },
  } as unknown as AppDatabase;
}

function LibraryScreen() {
  return <GamesScreen />;
}

function GameLaunchStub() {
  const { id, difficulty, skipIntro } = useLocalSearchParams<{
    id?: string;
    difficulty?: string;
    skipIntro?: string;
  }>();
  return (
    <Text testID="launched-game-route">
      {`${String(id ?? '')}|${String(difficulty ?? '')}|${String(skipIntro ?? '')}`}
    </Text>
  );
}

function WorkoutPackLaunchStub() {
  const { key, games, title } = useLocalSearchParams<{
    key?: string;
    games?: string;
    title?: string;
  }>();
  return (
    <Text testID="launched-pack-route">
      {`${String(key ?? '')}|${String(games ?? '')}|${String(title ?? '')}`}
    </Text>
  );
}

async function renderLibrary() {
  // renderRouter enables fake timers internally; switch back to real timers so
  // RNTL's findBy* waits behave normally.
  await renderRouter(
    {
      games: LibraryScreen,
      'game/[id]': GameLaunchStub,
      'workout/[key]': WorkoutPackLaunchStub,
    },
    { initialUrl: '/games' },
  );
  jest.useRealTimers();
}

describe('games library', () => {
  beforeEach(() => {
    registerGameDefinitions(GAMES);
    resetProgressionFocusSyncForTests();
    mockDbState.db = makeFakeDb();
  });

  it('renders Brio Worlds with search, Surprise Me, realm portals, curated quest packs, and tile grid', async () => {
    await renderLibrary();

    expect(await screen.findByText('Worlds')).toBeOnTheScreen();
    expect(screen.getByText(`8 realms · ${GAMES.length} games`)).toBeOnTheScreen();

    const search = screen.getByTestId('games-search-input');
    expect(search).toBeOnTheScreen();
    expect(search.props.placeholder).toBe('Search games or realms…');

    expect(screen.getByTestId('games-surprise-me-btn')).toBeOnTheScreen();
    expect(screen.getByTestId('games-world-reset-all')).toBeOnTheScreen();
    expect(screen.getByTestId('world-card-memory')).toBeOnTheScreen();
    expect(screen.getByTestId('world-card-speed')).toBeOnTheScreen();
    expect(screen.getByTestId('collection-card-peak-agility')).toBeOnTheScreen();

    const grid = screen.getByTestId('games-tile-grid');
    expect(grid).toBeOnTheScreen();
    for (const game of GAMES) {
      expect(screen.getByTestId(`game-card-${game.id}`)).toBeOnTheScreen();
    }
  });

  it('exposes every game cartridge to assistive technology with name, realm, and category', async () => {
    await renderLibrary();

    const grid = await screen.findByTestId('games-tile-grid');
    expect(
      within(grid).getByLabelText(/Memory Alpha, Blossom Lanterns \(Memory\)/),
    ).toBeOnTheScreen();
    expect(
      within(grid).getByLabelText(/Speed Sprint, Coral Currents \(Speed\)/),
    ).toBeOnTheScreen();
  });

  it('filters by realm portal card and restores all games with All Realms', async () => {
    await renderLibrary();

    await screen.findByTestId('games-tile-grid');
    await fireEvent.press(screen.getByTestId('world-card-memory'));

    expect(await screen.findByTestId('world-spotlight-memory')).toBeOnTheScreen();
    expect(screen.getByTestId('game-card-memory-alpha')).toBeOnTheScreen();
    expect(screen.getByTestId('game-card-memory-beta')).toBeOnTheScreen();
    expect(screen.queryByTestId('game-card-speed-sprint')).toBeNull();
    // Curated Quest Packs yield to the selected realm spotlight.
    expect(screen.queryByTestId('collection-card-peak-agility')).toBeNull();

    await fireEvent.press(screen.getByTestId('games-world-reset-all'));
    expect(await screen.findByTestId('collection-card-peak-agility')).toBeOnTheScreen();
    expect(screen.queryByTestId('world-spotlight-memory')).toBeNull();
    expect(screen.getByTestId('game-card-speed-sprint')).toBeOnTheScreen();
  });

  it('searches by text with a clear recovery action', async () => {
    await renderLibrary();

    await screen.findByTestId('games-tile-grid');
    expect(screen.queryByTestId('games-search-clear')).toBeNull();

    await fireEvent.changeText(screen.getByTestId('games-search-input'), 'speed');
    expect(await screen.findByTestId('games-search-clear')).toBeOnTheScreen();
    expect(screen.getByTestId('game-card-speed-sprint')).toBeOnTheScreen();
    expect(screen.queryByTestId('game-card-memory-alpha')).toBeNull();
    expect(screen.queryByTestId('collection-card-peak-agility')).toBeNull();

    await fireEvent.press(screen.getByTestId('games-search-clear'));
    expect(await screen.findByTestId('collection-card-peak-agility')).toBeOnTheScreen();
    expect(screen.getByTestId('game-card-memory-alpha')).toBeOnTheScreen();
    expect(screen.queryByTestId('games-search-clear')).toBeNull();
  });

  it('launches a game directly at adaptive difficulty when tapping its cartridge tile', async () => {
    await renderLibrary();

    await screen.findByTestId('games-tile-grid');
    await fireEvent.press(screen.getByTestId('game-card-speed-sprint'));

    expect(await screen.findByTestId('launched-game-route')).toHaveTextContent(
      'speed-sprint|adaptive|1',
    );
  });

  it('launches a realm-scoped random game at adaptive difficulty when pressing Surprise Me', async () => {
    await renderLibrary();

    await screen.findByTestId('games-tile-grid');
    await fireEvent.press(screen.getByTestId('world-card-speed'));
    await fireEvent.press(screen.getByTestId('games-surprise-me-btn'));

    expect(await screen.findByTestId('launched-game-route')).toHaveTextContent(
      'speed-sprint|adaptive|1',
    );
  });

  it('launches Curated Quest Packs as multi-leg /workout/pack-<id>?games=... routes', async () => {
    await renderLibrary();

    await screen.findByTestId('collection-card-peak-agility');
    await fireEvent.press(screen.getByTestId('collection-card-peak-agility'));

    expect(await screen.findByTestId('launched-pack-route')).toHaveTextContent(
      'pack-peak-agility|flexibility-must-sort,speed-symbol-match,attention-flanker-arrows|Peak Agility',
    );
  });

  it('renders real computeMastery() stars on cartridge tiles and GamePreviewModal instead of min(5, sessions)', async () => {
    // 5 normal sessions with low bestNormalized (< 0.5) => real rank 1 (learning), NOT fake 5 stars!
    // 10 sessions with 2 strong expert clears and 0.88 best => real rank 5 (mastered).
    mockDbState.db = makeFakeDb(
      [],
      [
        {
          gameId: 'memory-alpha',
          sessions: 5,
          bestNormalized: 0.42,
          avgNormalized: 0.35,
          hardStrong: 0,
          expertStrong: 0,
          lastCompletedAt: 1_700_000_000_000,
        },
        {
          gameId: 'speed-sprint',
          sessions: 10,
          bestNormalized: 0.88,
          avgNormalized: 0.81,
          hardStrong: 4,
          expertStrong: 2,
          lastCompletedAt: 1_700_000_000_000,
        },
      ],
      { 'memory-alpha': 5, 'speed-sprint': 10 },
    );
    await renderLibrary();

    const alphaMastery = await screen.findByTestId('game-card-mastery-memory-alpha');
    expect(alphaMastery.props.accessibilityLabel).toBe('Mastery 1 of 5 stars');

    const speedMastery = screen.getByTestId('game-card-mastery-speed-sprint');
    expect(speedMastery.props.accessibilityLabel).toBe('Mastery 5 of 5 stars');

    await fireEvent.press(screen.getByTestId('game-card-info-memory-alpha'));
    const modalMastery = await screen.findByTestId('game-preview-mastery');
    expect(modalMastery.props.accessibilityLabel).toBe('Mastery 1 of 5 stars, learning');
  });

  it('recovers from no-results with Clear filters', async () => {
    await renderLibrary();

    await screen.findByTestId('games-tile-grid');
    await fireEvent.changeText(screen.getByTestId('games-search-input'), 'zzz-no-match');

    expect(await screen.findByTestId('games-empty-state')).toBeOnTheScreen();
    expect(screen.getByText('No matching games')).toBeOnTheScreen();
    expect(screen.queryByTestId('games-tile-grid')).toBeNull();

    await fireEvent.press(screen.getByTestId('games-clear-filters-btn'));
    expect(await screen.findByTestId('games-tile-grid')).toBeOnTheScreen();
    expect(screen.getByTestId('collection-card-peak-agility')).toBeOnTheScreen();
  });

  it('renders the empty state when no games are registered', async () => {
    registerGameDefinitions([]);
    await renderLibrary();

    expect(await screen.findByTestId('games-empty-state')).toBeOnTheScreen();
    expect(screen.queryByTestId('games-tile-grid')).toBeNull();
  });

  it('keeps the local catalog browseable and launchable when the journal DB read fails', async () => {
    const broken = makeFakeDb();
    broken.ratings.getRatings = async () => {
      throw new Error('journal read unavailable');
    };
    mockDbState.db = broken;

    await expectConsoleNoise(
      /\[useDbData\] brio-journal load failed/,
      async () => {
        await renderLibrary();
      },
      { max: 2 },
    );

    expect(await screen.findByTestId('games-tile-grid')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('game-card-memory-alpha'));
    expect(await screen.findByTestId('launched-game-route')).toHaveTextContent(
      'memory-alpha|adaptive|1',
    );
  });

  it('opens GamePreviewModal in 1 tap via the 44x44 tile info button and exposes accessibilityActions', async () => {
    expect(TILE_LONG_PRESS_MS).toBe(450);
    await renderLibrary();

    await screen.findByTestId('games-tile-grid');
    const card = screen.getByTestId('game-card-speed-sprint');
    expect(card.props.accessibilityActions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'activate' }),
        expect.objectContaining({ name: 'preview' }),
      ]),
    );

    const infoBtn = screen.getByTestId('game-card-info-speed-sprint');
    expect(infoBtn.props.accessibilityRole).toBe('button');
    expect(infoBtn.props.accessibilityLabel).toBe('Preview and options for Speed Sprint');

    await fireEvent.press(infoBtn);
    expect(await screen.findByTestId('game-preview-modal')).toBeOnTheScreen();
    expect(screen.getByTestId('game-preview-details-btn')).toBeOnTheScreen();
  });

  it('wires saved favorites into the Favorites filter chip, heart badge, and empty-state guidance', async () => {
    mockDbState.db = makeFakeDb(['memory-alpha']);
    await renderLibrary();

    await screen.findByTestId('games-tile-grid');
    expect(await screen.findByTestId('game-card-fav-memory-alpha')).toBeOnTheScreen();
    expect(screen.queryByTestId('game-card-fav-speed-sprint')).toBeNull();

    const favChip = screen.getByTestId('games-favorites-filter');
    expect(favChip).toHaveTextContent('Favorites (1)');
    await fireEvent.press(favChip);

    expect(screen.getByTestId('game-card-memory-alpha')).toBeOnTheScreen();
    expect(screen.queryByTestId('game-card-speed-sprint')).toBeNull();

    await screen.unmount();
    mockDbState.db = makeFakeDb([]);
    await renderLibrary();
    await screen.findByTestId('games-tile-grid');
    await fireEvent.press(screen.getByTestId('games-favorites-filter'));
    expect(await screen.findByTestId('games-empty-state')).toBeOnTheScreen();
    expect(screen.getByText('No favorites yet')).toBeOnTheScreen();
  });
});
