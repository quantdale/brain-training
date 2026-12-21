/**
 * Game route tutorial injection (frontier audit `persistent-game-tutorials`).
 *
 * The route must hydrate the persisted tutorial row through the database and
 * hand the resulting write-through store to the lazy game screen's
 * `tutorialStore` prop, so production gameplay is backed by SQLite
 * (`tutorial_state`) rather than a process-local map. The mocked loader records
 * the injected prop; the mocked repository records durable writes.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { router } from 'expo-router';

import GameScreen from '@/app/game/[id]';
import type { GameDefinition, TutorialState, TutorialStore, WriteThroughTutorialStore } from '@/sdk';
import { createTutorialLifecycle } from '@/sdk';
import { registerGameDefinitions } from '@/registry/registry';
import { gameScreenLoaders } from '@/registry/registry.generated';

/** Durable rows served by the mocked `getDb().tutorials`. */
const mockTutorialRows = new Map<string, TutorialState>();
/** Durable latest session rows served by `getDb().sessions.listByGame`. */
const mockLatestSessions = new Map<string, { difficulty?: { challengeRating?: number } }>();
/** The `tutorialStore` prop the route injected into the lazy screen. */
let mockInjectedStore: TutorialStore | null = null;
/** The `adaptiveRating` prop the route hydrated via `readLastChallengeRating`. */
let mockInjectedAdaptiveRating: number | undefined;

jest.mock('@/db', () => {
  const actual = jest.requireActual('@/db') as Record<string, unknown>;
  return {
    ...actual,
    getDb: () => ({
      tutorials: {
        getTutorialState: async (gameId: string) => mockTutorialRows.get(gameId) ?? null,
        setTutorialState: async (gameId: string, state: TutorialState) => {
          mockTutorialRows.set(gameId, state);
        },
      },
      sessions: {
        listByGame: async (gameId: string) => {
          const row = mockLatestSessions.get(gameId);
          return row ? [row] : [];
        },
      },
    }),
  };
});

jest.mock('@/registry/registry.generated', () => ({
  registry: [],
  gameScreenLoaders: {
    memory: async () => ({
      default: function TutorialInjectionProbe({
        tutorialStore,
        adaptiveRating,
      }: {
        tutorialStore?: TutorialStore;
        adaptiveRating?: number;
      }) {
        mockInjectedStore = tutorialStore ?? null;
        mockInjectedAdaptiveRating = adaptiveRating;
        return null;
      },
    }),
  },
}));

const MEMORY_DEFINITION: GameDefinition = {
  id: 'memory',
  name: 'Memory',
  primaryCategory: 'Memory',
  description: 'Probe game',
  sdkVersion: '0.1.0',
  gameVersion: '1.0.0',
  generatorVersion: '1.0.0',
  contentVersion: null,
  hasTutorial: true,
};

const VISUAL_SEARCH_DEFINITION: GameDefinition = {
  id: 'attention-visual-search',
  name: 'Visual Search',
  primaryCategory: 'Attention',
  description: 'Find the odd target.',
  sdkVersion: '0.1.0',
  gameVersion: '1.0.0',
  generatorVersion: '1.0.0',
  contentVersion: null,
  hasTutorial: true,
};

async function renderGameRoute() {
  await renderRouter({ 'game/[id]': GameScreen }, { initialUrl: '/game/memory' });
  await waitFor(() => expect(mockInjectedStore).not.toBeNull());
  return mockInjectedStore as WriteThroughTutorialStore;
}

beforeEach(() => {
  mockTutorialRows.clear();
  mockLatestSessions.clear();
  mockInjectedStore = null;
  mockInjectedAdaptiveRating = undefined;
  // 074: the route resolves a game module through the registry, which
  // validates its runtime surface. Register the mocked loaders with it,
  // otherwise the route has no loader map and cannot resolve the screen.
  registerGameDefinitions([MEMORY_DEFINITION, VISUAL_SEARCH_DEFINITION], {
    loaders: gameScreenLoaders as unknown as Record<string, () => Promise<unknown>>,
  });
});

describe('game route tutorial injection', () => {
  it('injects a repository-backed write-through store hydrated from the persisted row', async () => {
    mockTutorialRows.set('memory', { completed: true, replayRequested: false, version: '1.0.0' });

    const store = await renderGameRoute();

    expect(typeof store.flush).toBe('function');
    expect(createTutorialLifecycle(store).shouldShowTutorial('memory')).toBe(false);
  });

  it('persists an in-session completion through the repository (not the in-memory default)', async () => {
    const store = await renderGameRoute();
    const lifecycle = createTutorialLifecycle(store);
    expect(lifecycle.shouldShowTutorial('memory')).toBe(true);

    lifecycle.complete('memory');
    await store.flush();

    expect(mockTutorialRows.get('memory')).toEqual({
      completed: true,
      replayRequested: false,
      version: '1.0.0',
    });
  });

  it('keeps help/replay force-show durable across a store re-hydration', async () => {
    const store = await renderGameRoute();
    const lifecycle = createTutorialLifecycle(store);
    lifecycle.complete('memory');
    await store.flush();

    lifecycle.requestReplay('memory');
    await store.flush();

    const persisted = mockTutorialRows.get('memory');
    expect(persisted?.replayRequested).toBe(true);
  });

  it('hydrates cross-session warm-start adaptiveRating via readLastChallengeRating', async () => {
    mockLatestSessions.set('memory', { difficulty: { challengeRating: 0.74 } });

    await renderGameRoute();
    expect(mockInjectedAdaptiveRating).toBe(0.74);
  });

  it('renders a friendly retired-game card with 1-tap successor CTA on retired deep links', async () => {
    const replaceSpy = jest.spyOn(router, 'replace');
    await renderRouter(
      { 'game/[id]': GameScreen, games: () => null },
      { initialUrl: '/game/attention-odd-one-out' },
    );

    expect(await screen.findByTestId('game-retired-card')).toBeOnTheScreen();
    expect(screen.getByTestId('game-title')).toHaveTextContent('Odd One Out');
    expect(screen.getByTestId('game-retired-note')).toHaveTextContent(/Visual Search/i);
    const successorBtn = screen.getByTestId('game-retired-successor');
    expect(successorBtn).toHaveTextContent('Play Visual Search');
    expect(screen.getByTestId('game-retired-browse')).toHaveTextContent('Browse Games');

    await fireEvent.press(successorBtn);
    expect(replaceSpy).toHaveBeenCalledWith('/game/attention-visual-search');
    replaceSpy.mockRestore();
  });
});
