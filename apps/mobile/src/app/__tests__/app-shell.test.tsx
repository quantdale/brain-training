/**
 * App-shell smoke test — renders the real 5-tab Brio route tree (expo-router
 * testing-library) and asserts each screen's stable content testIDs, the web
 * and native floating dock triggers, tab navigation, and the `game/[id]` /
 * `game-detail/[id]` / `results` fallbacks.
 */

// Jest globals imported explicitly (repo has no @types/jest).
import { beforeEach, describe, expect, it } from '@jest/globals';
import { router } from 'expo-router';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';

import GameScreen from '@/app/game/[id]';
import AppTabsWeb from '@/components/app-tabs.web';
import { registerGameDefinitions } from '@/registry/registry';

/**
 * Render the shell and wait for it to settle.
 *
 * NOTE: expo-router's `renderRouter` returns the promise of RNTL's render
 * (RNTL v14 render is async) without awaiting it internally, so callers must
 * await it before querying `screen`. The returned object carries the router
 * helpers (`getPathname`, ...) attached to the promise itself, so this helper
 * deliberately returns the promise rather than its resolution value.
 */
function renderShell(initialUrl: string): ReturnType<typeof renderRouter> {
  return renderRouter('./src/app', { initialUrl });
}

describe('app shell', () => {
  beforeEach(() => {
    registerGameDefinitions([]);
  });

  // Full-shell renders are CPU-bound: fast in isolation but can exceed the
  // 15s default under a fully parallel jest worker pool, so pin a generous
  // explicit timeout on the heaviest render tests.
  it('renders the 5-tab Brio shell with the Quest home dashboard slots', async () => {
    await renderShell('/');

    // Floating dock triggers for all five destinations: Quest · Blitz · Worlds · Atlas · Camp.
    expect(await screen.findByTestId('tab-home', {}, { timeout: 10_000 })).toBeOnTheScreen();
    expect(screen.getByTestId('tab-flow')).toBeOnTheScreen();
    expect(screen.getByTestId('tab-games')).toBeOnTheScreen();
    expect(screen.getByTestId('tab-progress')).toBeOnTheScreen();
    expect(screen.getByTestId('tab-profile')).toBeOnTheScreen();

    // Quest home screen slots (`BrioTodayScreen`).
    expect(await screen.findByTestId('home-hero-cta', {}, { timeout: 10_000 })).toBeOnTheScreen();
    expect(screen.getByTestId('home-streak-card')).toBeOnTheScreen();
    expect(screen.getByTestId('home-stat-coins')).toBeOnTheScreen();
    expect(screen.getByTestId('brio-streak-strip')).toBeOnTheScreen();
    expect(screen.getByTestId('brio-daily-workout-card')).toBeOnTheScreen();
  }, 30_000);

  it('renders the web tab bar with all five stable tab testIDs', async () => {
    const result = renderRouter(
      {
        _layout: () => <AppTabsWeb />,
        index: () => null,
        flow: () => null,
        games: () => null,
        progress: () => null,
        profile: () => null,
      },
      { initialUrl: '/' },
    );
    await result;

    expect(screen.getByTestId('tab-home')).toBeOnTheScreen();
    expect(screen.getByTestId('tab-flow')).toBeOnTheScreen();
    expect(screen.getByTestId('tab-games')).toBeOnTheScreen();
    expect(screen.getByTestId('tab-progress')).toBeOnTheScreen();
    expect(screen.getByTestId('tab-profile')).toBeOnTheScreen();
  });

  it('renders the Blitz arcade lobby on the flow tab', async () => {
    await renderShell('/flow');

    expect(await screen.findByTestId('brio-blitz-lobby', {}, { timeout: 10_000 })).toBeOnTheScreen();
    expect(screen.getByTestId('brio-blitz-start')).toBeOnTheScreen();
  }, 30_000);

  it('renders the registered game library as a tile grid at startup', async () => {
    await renderShell('/games');

    // The root layout registers the generated game registry during bootstrap,
    // so Worlds renders the cartridge tile grid rather than the empty state.
    expect(await screen.findByTestId('games-tile-grid', {}, { timeout: 10_000 })).toBeOnTheScreen();
    expect(screen.getByTestId('game-card-memory')).toBeOnTheScreen();
  });

  it('renders the full Worlds library UI with registered games', async () => {
    await renderShell('/games');

    expect(await screen.findByTestId('games-search-input', {}, { timeout: 10_000 })).toBeOnTheScreen();
    expect(screen.getByTestId('games-world-reset-all')).toBeOnTheScreen();
    expect(screen.getByTestId('world-card-memory')).toBeOnTheScreen();
    expect(screen.getByTestId('game-card-attention-visual-search')).toBeOnTheScreen();
  });

  it('renders the NotReady fallback for an unknown game id', async () => {
    const result = renderRouter({ 'game/[id]': GameScreen }, { initialUrl: '/game/does-not-exist' });
    await result;

    expect(screen.getByTestId('game-title')).toHaveTextContent('Game');
    expect(screen.getByTestId('game-not-ready-not-found')).toBeOnTheScreen();
  });

  it('renders the game detail fallback for an unknown game id', async () => {
    const result = renderShell('/game-detail/nope');
    await result;

    expect(screen.getByTestId('game-detail-title')).toBeOnTheScreen();
    expect(screen.getByTestId('game-detail-back')).toBeOnTheScreen();
  });

  it('renders the results empty state without persisted sessions', async () => {
    const result = renderShell('/results');
    await result;

    expect(screen.getByTestId('results-title')).toBeOnTheScreen();
    expect(screen.getByTestId('results-empty')).toBeOnTheScreen();
  });

  it('renders a registered game with a not-implemented fallback', async () => {
    registerGameDefinitions([
      {
        id: 'memory-match',
        name: 'Memory Match',
        primaryCategory: 'Memory',
        description: 'A memory game',
        sdkVersion: '0.1.0',
        gameVersion: '1.0.0',
        generatorVersion: '1',
        contentVersion: null,
        hasTutorial: true,
      },
    ]);
    const result = renderRouter({ 'game/[id]': GameScreen }, { initialUrl: '/game/memory-match' });
    await result;

    expect(screen.getByTestId('game-title')).toHaveTextContent('Memory Match');
    expect(screen.getByTestId('game-category')).toBeOnTheScreen();
    expect(screen.getByTestId('game-not-ready-back-to-library')).toBeOnTheScreen();
  });

  it('leads with the Mind Atlas index and opens the preserved training history', async () => {
    await renderShell('/progress');

    expect(await screen.findByTestId('brio-hero-index-card', {}, { timeout: 10_000 })).toBeOnTheScreen();
    expect(screen.getByTestId('brio-index-value')).toBeOnTheScreen();
    expect(screen.getByTestId('brio-mind-map-card')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('brio-stats-details-pill'));
    expect(await screen.findByTestId('progress-detail-title', {}, { timeout: 10_000 })).toBeOnTheScreen();
  }, 30_000);

  it('renders Camp explorer pavilion and settings toggles', async () => {
    await renderShell('/profile');

    expect(await screen.findByTestId('brio-you-hero', {}, { timeout: 10_000 })).toBeOnTheScreen();
    expect(screen.getByTestId('settings-sfx')).toBeOnTheScreen();
    expect(screen.getByTestId('settings-haptics')).toBeOnTheScreen();
    expect(screen.getByTestId('settings-reduceAnimations')).toBeOnTheScreen();
  });

  it('navigates between tabs via the router', async () => {
    // Keep the renderRouter promise object (it carries the pathname helpers).
    const result = renderShell('/');
    await result;

    await act(async () => {
      router.navigate('/games');
    });
    expect(await screen.findByTestId('games-tile-grid', {}, { timeout: 10_000 })).toBeOnTheScreen();
    expect(result.getPathname()).toBe('/games');

    await act(async () => {
      router.navigate('/flow');
    });
    expect(await screen.findByTestId('brio-blitz-lobby', {}, { timeout: 10_000 })).toBeOnTheScreen();
    expect(result.getPathname()).toBe('/flow');
  }, 30_000);

  it('returns from Game Detail to the launching Games route', async () => {
    const result = renderShell('/games');
    await result;

    await act(async () => {
      router.push('/game-detail/memory');
    });
    expect(await screen.findByTestId('game-detail-title', {}, { timeout: 10_000 })).toBeOnTheScreen();

    await act(async () => {
      router.back();
    });
    expect(await screen.findByTestId('games-tile-grid', {}, { timeout: 10_000 })).toBeOnTheScreen();
    expect(result.getPathname()).toBe('/games');
  }, 30_000);

  it('keeps a missing result deep link in a recoverable invalid-id state', async () => {
    await renderShell('/results?id=missing-session');

    expect(screen.getByTestId('results-invalid-id')).toBeOnTheScreen();
    expect(screen.getByTestId('results-invalid-id-action')).toBeOnTheScreen();
  });
});
