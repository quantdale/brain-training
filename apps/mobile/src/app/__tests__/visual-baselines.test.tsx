/**
 * Visual-baseline canary snapshots (Brio 5-tab shell).
 *
 * The canary set pins the SHELL screens' stable first-run/empty states:
 * Home (db-unavailable recovery, no games registered), Games (empty state),
 * Progress (db-unavailable fallback) and Profile (db-unavailable fallback).
 *
 * Each of the four canary screens is rendered as a BARE route (no `(tabs)`
 * layout) for its baseline, plus ONE integrated test that pins the real
 * ExpoRouter 5-tab `AppTabs` (`GameFloatingDock`) navigation tree with
 * `SettingsProvider` and all five tab routes (`index`, `flow`, `games`,
 * `progress`, `profile`), normalized via `./router-tree-normalizer.ts`.
 *
 * Game-level visual determinism is covered separately by each game's seeded
 * generator/screen tests (fixed seeds → fixed boards), so no game screen is
 * snapshot here.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { renderRouter, screen } from 'expo-router/testing-library';
import type { ComponentType } from 'react';

import FlowScreen from '@/app/(tabs)/flow';
import GamesScreen from '@/app/(tabs)/games';
import HomeScreen from '@/app/(tabs)/index';
import ProfileScreen from '@/app/(tabs)/profile';
import ProgressScreen from '@/app/(tabs)/progress';
import AppTabs from '@/components/app-tabs';
import { SettingsProvider } from '@/components/settings/settings-provider';
import { registerGameDefinitions } from '@/registry/registry';
import { allowDbDataLoadLogs, expectConsoleNoise } from '@/test-utils';

import { normalizeRouterTree } from './router-tree-normalizer';

/**
 * This suite deliberately renders the shell screens with NO initialized
 * database, so the Home dashboard's workout loader logs its expected
 * diagnostic. Scope that message to the tests that render Home rather than
 * letting it read as unexpected noise.
 */
function scopeDbUnavailableNoise(fn: () => Promise<void>): Promise<void> {
  return expectConsoleNoise(
    /\[workout\] load failed/,
    fn,
    { max: 8 },
  );
}

/** Render one screen as a bare route so no tab host enters the tree. */
function renderBare(Screen: ComponentType, initialUrl: string) {
  // Register the screen under the requested URL — otherwise non-"/" URLs
  // ("/games", "/progress", "/profile") fall through to the "Unmatched Route"
  // fallback and the snapshot pins that fallback instead of the real screen.
  const routeKey = initialUrl.replace(/^\//, '') || 'index';
  return renderRouter({ [routeKey]: () => <Screen /> } as Record<string, ComponentType>, {
    initialUrl,
  });
}

// 072: this suite renders the db-unavailable fallback states on purpose, and
// `useDbData` now logs every failed load. Declared per test because the console
// gate clears its expectations between tests; anything else logged still fails.
beforeEach(() => {
  allowDbDataLoadLogs();
});

describe('visual baselines (canary set)', () => {
  it('Home — db-unavailable recovery snapshot', async () => {
    registerGameDefinitions([]);
    await scopeDbUnavailableNoise(async () => {
      await renderBare(HomeScreen, '/');
    });
    expect(screen.toJSON()).toMatchSnapshot();
  });

  it('Games — empty catalog snapshot', async () => {
    registerGameDefinitions([]);
    await renderBare(GamesScreen, '/games');
    expect(screen.toJSON()).toMatchSnapshot();
  });

  it('Progress — db-unavailable fallback snapshot', async () => {
    // Pin the clock to local noon 2026-09-11 so date-derived structures stay
    // deterministic across dates, runs, and timezones.
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2026, 8, 11, 12, 0, 0));
    try {
      registerGameDefinitions([]);
      await renderBare(ProgressScreen, '/progress');
      expect(screen.toJSON()).toMatchSnapshot();
    } finally {
      jest.useRealTimers();
    }
  });

  it('Profile — db-unavailable fallback snapshot', async () => {
    registerGameDefinitions([]);
    // Profile consumes the settings provider (theme selection state).
    const wrapped = () => (
      <SettingsProvider>
        <ProfileScreen />
      </SettingsProvider>
    );
    await renderBare(wrapped, '/profile');
    expect(screen.toJSON()).toMatchSnapshot();
  });

  it('(tabs) shell — integrated NativeTabs navigation tree snapshot', async () => {
    // Integrated 5-tab Brio navigation shell (`AppTabs` + `GameFloatingDock`)
    // wrapped in `SettingsProvider` with all five destinations registered
    // (`index`, `flow`, `games`, `progress`, `profile`).
    registerGameDefinitions([]);
    await scopeDbUnavailableNoise(async () => {
      await renderRouter(
        {
          '(tabs)/_layout': () => (
            <SettingsProvider>
              <AppTabs />
            </SettingsProvider>
          ),
          '(tabs)/index': () => <HomeScreen />,
          '(tabs)/flow': () => <FlowScreen />,
          '(tabs)/games': () => <GamesScreen />,
          '(tabs)/progress': () => <ProgressScreen />,
          '(tabs)/profile': () => <ProfileScreen />,
        },
        { initialUrl: '/' },
      );
    });
    expect(normalizeRouterTree(screen.toJSON())).toMatchSnapshot();
  });
});
