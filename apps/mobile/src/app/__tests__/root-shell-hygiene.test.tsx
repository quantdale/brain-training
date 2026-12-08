/**
 * Root shell hygiene contract (Change 082, Task 1.6 — AT-12, AT-13, PR-19).
 *
 * Verifies:
 * - `+not-found.tsx` renders an accessible fallback UI and returns to Home.
 * - `_layout.tsx` exports a root `ErrorBoundary` that surfaces the error and
 *   invokes `retry()`.
 * - `SplashScreen.preventAutoHideAsync()` is invoked on module load and
 *   `SplashScreen.hideAsync()` runs once bootstrap settles.
 * - `RewardCelebrationHost` mounts ONCE at the root layout (not duplicated in
 *   Home, Profile, or Rewards), emitting exactly one overlay and one
 *   accessibility announcement per reward.
 * - `bootstrap-recovery.tsx` and `storage-unavailable.tsx` live under
 *   `src/components/recovery/` rather than `src/app/`.
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { render } from '@testing-library/react-native';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { AccessibilityInfo, View } from 'react-native';

import * as SplashScreen from 'expo-splash-screen';

import RootLayout, { ErrorBoundary } from '@/app/_layout';
import NotFoundScreen from '@/app/+not-found';
import { celebrateReward } from '@/rewards/celebration';
import { rootLayoutRoutes } from '@/test-utils';

jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(() => Promise.resolve(true)),
  hideAsync: jest.fn(() => Promise.resolve(true)),
}));

const APP_DIR = path.resolve(__dirname, '..');

afterEach(() => {
  jest.restoreAllMocks();
  (SplashScreen.hideAsync as jest.Mock).mockClear();
});

describe('Root shell hygiene (Change 082 Task 1.6)', () => {
  it('calls SplashScreen.preventAutoHideAsync at module load and hideAsync after bootstrap settles', async () => {
    expect(SplashScreen.preventAutoHideAsync).toHaveBeenCalledTimes(1);

    await renderRouter(
      {
        _layout: RootLayout,
        ...rootLayoutRoutes({
          results: () => <View testID="hygiene-ready-route" />,
        }),
      },
      { initialUrl: '/results' },
    );

    expect(await screen.findByTestId('hygiene-ready-route')).toBeOnTheScreen();
    expect(SplashScreen.hideAsync).toHaveBeenCalledTimes(1);
  });

  it('renders +not-found.tsx for unmatched routes and navigates Back to Home', async () => {
    await renderRouter(
      {
        index: () => <View testID="not-found-home-dest" />,
        '+not-found': NotFoundScreen,
      },
      { initialUrl: '/does-not-exist' },
    );

    expect(await screen.findByTestId('not-found-screen')).toBeOnTheScreen();
    expect(screen.getByTestId('not-found-title')).toHaveTextContent('Page not found');
    expect(screen.getByTestId('not-found-message')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('not-found-home-button'));
    expect(await screen.findByTestId('not-found-home-dest')).toBeOnTheScreen();
  });

  it('exports a root ErrorBoundary that displays the error and invokes retry', async () => {
    const retry = jest.fn(() => Promise.resolve());
    await render(
      <ErrorBoundary error={new Error('unexpected crash')} retry={retry} />,
    );

    expect(screen.getByTestId('root-error-boundary')).toBeOnTheScreen();
    expect(screen.getByTestId('root-error-boundary-title')).toHaveTextContent(
      'Something went wrong',
    );
    expect(screen.getByTestId('root-error-boundary-detail')).toHaveTextContent(
      'unexpected crash',
    );

    await fireEvent.press(screen.getByTestId('root-error-boundary-retry'));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('mounts RewardCelebrationHost once at root and emits one overlay + announcement', async () => {
    const announceSpy = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => {});

    await renderRouter(
      {
        _layout: RootLayout,
        ...rootLayoutRoutes({
          results: () => <View testID="celebration-ready-route" />,
        }),
      },
      { initialUrl: '/results' },
    );

    expect(await screen.findByTestId('celebration-ready-route')).toBeOnTheScreen();

    await act(async () => {
      celebrateReward({
        id: 'hygiene-single-host-1',
        title: 'Quest complete',
        xp: 50,
        coins: 10,
      });
    });

    expect(screen.getAllByTestId('reward-celebration')).toHaveLength(1);
    expect(announceSpy).toHaveBeenCalledTimes(1);
    expect(announceSpy).toHaveBeenCalledWith('Quest complete, +50 XP, +10 coins');

    // Static guard: Home, Profile, and Rewards must not mount duplicate hosts.
    for (const rel of ['(tabs)/index.tsx', '(tabs)/profile.tsx', 'rewards.tsx']) {
      const source = readFileSync(path.join(APP_DIR, rel), 'utf8');
      expect(source).not.toContain('RewardCelebrationHost');
    }
  });

  it('keeps recovery components out of src/app/ so Expo Router does not expose them as routes', () => {
    expect(existsSync(path.join(APP_DIR, 'bootstrap-recovery.tsx'))).toBe(false);
    expect(existsSync(path.join(APP_DIR, 'storage-unavailable.tsx'))).toBe(false);
    expect(existsSync(path.join(APP_DIR, 'prototype.tsx'))).toBe(false);
  });
});
