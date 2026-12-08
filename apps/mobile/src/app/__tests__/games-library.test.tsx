/**
 * Games library render contract (Atelier Games Library — change 087).
 *
 * Exercises `GamesScreen` as a bare route with `@/db` mocked:
 * - Clean title + `Search N games` placeholder + zero helper-text clutter
 * - Horizontal domain filter pills with color dots + Favorites
 * - ONE Recommended card with direct Play CTA + detail tap
 * - Flat-2D cover grid with mastery dots and full screen-reader labels
 * - Search, category filter, favorites, error recovery, and empty states
 */

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, renderRouter, screen, within } from 'expo-router/testing-library';

import GamesScreen from '@/app/(tabs)/games';
import type { AppDatabase } from '@/db';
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

function makeFakeDb(favoriteIds: string[] = []): AppDatabase {
  return {
    sessions: {
      getAggregates: async () => [],
      listSummaries: async () => [],
      getMasteryInputs: async () => [],
    },
    ratings: {
      getRatings: async () => [],
    },
    favorites: {
      listFavoriteGameIds: async () => favoriteIds,
    },
  } as unknown as AppDatabase;
}

function LibraryScreen() {
  return <GamesScreen />;
}

async function renderLibrary() {
  // renderRouter enables fake timers internally; without switching back,
  // RNTL's findBy* burns its whole wait budget almost instantly (see
  // data-management.test.tsx `renderScreen`).
  await renderRouter({ games: LibraryScreen }, { initialUrl: '/games' });
  jest.useRealTimers();
}

describe('games library', () => {
  beforeEach(() => {
    registerGameDefinitions(GAMES);
    mockDbState.db = makeFakeDb();
  });

  it('renders Atelier Games Library with clean search, domain pills, ONE Recommended card, and cover grid', async () => {
    await renderLibrary();

    expect(await screen.findByTestId('games-title')).toHaveTextContent('Games');
    const search = screen.getByTestId('games-search');
    expect(search).toBeOnTheScreen();
    expect(search.props.placeholder).toBe(`Search ${GAMES.length} games`);

    expect(screen.getByTestId('games-filters')).toBeOnTheScreen();
    expect(screen.getByTestId('games-filter-all')).toBeOnTheScreen();
    expect(screen.getByTestId('games-filter-memory')).toBeOnTheScreen();
    expect(screen.getByTestId('games-filter-favorites')).toBeOnTheScreen();
    // Zero helper-text clutter.
    expect(screen.queryByTestId('games-filter-scroll-hint')).toBeNull();
    expect(screen.queryByText(/Swipe to see/i)).toBeNull();
    expect(screen.queryByText(/Explore your skills/i)).toBeNull();

    expect(screen.getByTestId('games-browse-all')).toBeOnTheScreen();

    // Grid carries one card per game with mastery dots under the stable card testIDs.
    const grid = screen.getByTestId('games-grid');
    expect(grid).toBeOnTheScreen();
    for (const game of GAMES) {
      expect(screen.getByTestId(`game-card-${game.id}`)).toBeOnTheScreen();
      expect(
        screen.getByTestId(`game-card-${game.id}-mastery-dots`, { includeHiddenElements: true }),
      ).toBeOnTheScreen();
    }

    // ONE Recommended card with direct Play CTA and no competing alternatives shelf.
    const suggested = screen.getAllByTestId('games-suggested-next');
    expect(suggested.length).toBe(1);
    expect(within(suggested[0]).getByText('Recommended')).toBeOnTheScreen();
    expect(within(suggested[0]).getByText('Memory Alpha')).toBeOnTheScreen();
    expect(within(suggested[0]).getByTestId('games-suggested-play')).toHaveTextContent('Play');
    expect(screen.queryByTestId('games-suggested-alternatives')).toBeNull();
  });

  it('exposes every card to assistive technology by name, category, and mastery tier', async () => {
    await renderLibrary();

    await screen.findByTestId('games-grid');
    const grid = screen.getByTestId('games-grid');
    expect(
      within(grid).getByLabelText('Memory Alpha, Memory game, New'),
    ).toBeOnTheScreen();
    expect(
      within(grid).getByLabelText('Speed Sprint, Speed game, New'),
    ).toBeOnTheScreen();
  });

  it('filters by category pill and restores with All', async () => {
    await renderLibrary();

    await screen.findByTestId('games-grid');
    await fireEvent.press(screen.getByTestId('games-filter-memory'));
    expect(await screen.findByText('Showing 2 of 6 games')).toBeOnTheScreen();
    expect(screen.getByTestId('game-card-memory-alpha')).toBeOnTheScreen();
    expect(screen.getByTestId('game-card-memory-beta')).toBeOnTheScreen();
    expect(screen.queryByTestId('game-card-speed-sprint')).toBeNull();
    // Recommendation hides during an intentional filtered lookup.
    expect(screen.queryByTestId('games-featured')).toBeNull();

    await fireEvent.press(screen.getByTestId('games-filter-all'));
    expect(await screen.findByTestId('games-featured')).toBeOnTheScreen();
    expect(screen.getByTestId('game-card-speed-sprint')).toBeOnTheScreen();
  });

  it('searches by text with a clear recovery action', async () => {
    await renderLibrary();

    await screen.findByTestId('games-grid');
    expect(screen.queryByTestId('games-search-clear')).toBeNull();

    await fireEvent.changeText(screen.getByTestId('games-search'), 'speed');
    expect(await screen.findByText('Showing 1 of 6 games')).toBeOnTheScreen();
    expect(screen.getByTestId('game-card-speed-sprint')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('games-search-clear'));
    expect(await screen.findByTestId('games-featured')).toBeOnTheScreen();
    expect(screen.getByTestId('game-card-memory-alpha')).toBeOnTheScreen();
  });

  it('shows populated and empty favorites as an intentional browse state', async () => {
    mockDbState.db = makeFakeDb(['speed-sprint']);
    await renderLibrary();

    await fireEvent.press(screen.getByTestId('games-filter-favorites'));
    expect(await screen.findByText('Showing 1 of 6 games')).toBeOnTheScreen();
    expect(screen.getByTestId('game-card-speed-sprint')).toBeOnTheScreen();
    expect(screen.queryByTestId('games-suggested-next')).toBeNull();

    mockDbState.db = makeFakeDb([]);
    await renderLibrary();
    await fireEvent.press(screen.getByTestId('games-filter-favorites'));
    expect(await screen.findByTestId('games-favorites-empty')).toBeOnTheScreen();
    expect(screen.getByText('No favorites yet')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('games-favorites-empty-action'));
    expect(await screen.findByTestId('games-grid')).toBeOnTheScreen();
  });

  it('discloses a failed favorites read and retries without presenting empty data as fact', async () => {
    const broken = makeFakeDb();
    broken.favorites.listFavoriteGameIds = async () => {
      throw new Error('favorite read unavailable');
    };
    mockDbState.db = broken;
    await expectConsoleNoise(
      /\[useDbData\] game activity load failed/,
      async () => {
        await renderLibrary();
      },
      { max: 2 },
    );
    expect(screen.getByTestId('games-data-error')).toBeOnTheScreen();
    expect(screen.getByTestId('games-grid')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('games-filter-favorites'));
    expect(screen.queryByTestId('games-favorites-empty')).toBeNull();
    expect(screen.getByTestId('games-count')).toHaveTextContent('Favorites unavailable');
    mockDbState.db = makeFakeDb(['speed-sprint']);
    await fireEvent.press(screen.getByTestId('games-data-error-action'));
    expect(await screen.findByTestId('game-card-speed-sprint')).toBeOnTheScreen();
    expect(screen.queryByTestId('games-data-error')).toBeNull();
    expect(screen.getByTestId('games-count')).toHaveTextContent('Showing 1 of 6 games');
  });

  it('recovers from no-results with Clear filters', async () => {
    await renderLibrary();

    await screen.findByTestId('games-grid');
    await fireEvent.changeText(screen.getByTestId('games-search'), 'zzz-no-match');

    expect(await screen.findByTestId('games-no-results')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('games-no-results-action'));
    expect(await screen.findByTestId('games-grid')).toBeOnTheScreen();
    expect(await screen.findByTestId('games-featured')).toBeOnTheScreen();
  });

  it('renders the empty-catalog state when nothing is registered', async () => {
    registerGameDefinitions([]);
    await renderLibrary();

    expect(await screen.findByTestId('games-empty')).toBeOnTheScreen();
    expect(screen.queryByTestId('games-grid')).toBeNull();
  });
});
