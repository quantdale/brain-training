/**
 * Shell a11y contract tests (W12) — the cross-shell accessibility guarantees
 * every owned surface inherits: truthful roles/states, minimum 44pt touch
 * targets on text-style buttons, and live-region announcements for async
 * state (loading, errors, results).
 *
 * Mirrors the per-primitive contracts in `game-ui/__tests__/*.a11y.test.tsx`.
 * RNTL v14 `render` is async — every render is awaited.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import type { ReactNode } from 'react';

import { ErrorBoundary } from '@/components/error-boundary';
import { GameNotReady } from '@/components/game-not-ready';
import AppTabsWeb from '@/components/app-tabs.web';
import { SensorySettingsCard } from '@/components/sensory/sensory-settings-card';
import { SettingsProvider } from '@/components/settings/settings-provider';
import StorageUnavailable from '@/components/recovery/storage-unavailable';
import { expectConsoleNoise } from '@/test-utils';

/** Resolve a Pressable's style prop (may be a fn of press state) to a flat list. */
function resolvedStyle(style: unknown): unknown[] {
  const resolved = typeof style === 'function' ? style({ pressed: false }) : style;
  return Array.isArray(resolved) ? resolved.flat() : [resolved];
}

function expectMinTouchTarget(element: { props: { style?: unknown } }): void {
  const flat = resolvedStyle(element.props.style).flat();
  const heights = flat
    .filter((s): s is { minHeight?: number } => !!s && typeof s === 'object' && 'minHeight' in s)
    .map((s) => s.minHeight ?? 0);
  expect(Math.max(...heights)).toBeGreaterThanOrEqual(44);
}

function Bomb(): ReactNode {
  // Function component so `react/require-render-return` doesn't demand an
  // unreachable return after the throw.
  throw new Error('kaboom');
}

describe('GameNotReady accessibility', () => {
  it('exposes the back action as a button with a 44pt touch target', async () => {
    await render(<GameNotReady />);
    const button = screen.getByTestId('game-not-ready-back-to-library');
    expect(button.props.accessibilityRole).toBe('button');
    // The 44pt guarantee sits on the visible label (expo-router's Link asChild
    // clone hides the Pressable's own style from the rendered tree).
    expectMinTouchTarget(screen.getByText('Back to library'));
  });

  it('announces the loading body via a polite live region', async () => {
    await render(<GameNotReady variant="loading" />);
    const body = screen.getByText('Starting the game…');
    expect(body.props.accessibilityLiveRegion).toBe('polite');
  });

  it('announces the not-found body via a polite live region', async () => {
    await render(<GameNotReady variant="not-found" />);
    const body = screen.getByText(/not in the library/);
    expect(body.props.accessibilityLiveRegion).toBe('polite');
  });
});

describe('ErrorBoundary accessibility', () => {
  let announceSpy: ReturnType<typeof jest.spyOn>;

  beforeEach(() => {
    announceSpy = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => undefined as unknown as void);
    announceSpy.mockClear();
  });

  afterEach(() => {
    announceSpy.mockRestore();
  });

  it('announces the default fallback to screen readers and offers a 44pt retry button', async () => {
    // React logs the deliberately caught render error by design.
    await expectConsoleNoise(/Caught error:/, async () => {
      await render(
        <ErrorBoundary>
          <Bomb />
        </ErrorBoundary>,
      );
    });

    expect(announceSpy).toHaveBeenCalledWith(expect.stringContaining('Something went wrong'));
    const retry = screen.getByTestId('error-boundary-retry');
    expect(retry.props.accessibilityRole).toBe('button');
    expectMinTouchTarget(retry);
  });

  it('does not announce when the consumer supplies its own fallback', async () => {
    // React logs the deliberately caught render error by design.
    await expectConsoleNoise(/Caught error:/, async () => {
      await render(
        <ErrorBoundary fallback={<></>}>
          <Bomb />
        </ErrorBoundary>,
      );
    });
    expect(announceSpy).not.toHaveBeenCalled();
  });
});

describe('Web tab bar accessibility', () => {
  it('exposes tab role with a truthful selected state and a 44pt touch target', async () => {
    await renderRouter({
      _layout: AppTabsWeb,
      index: () => null,
      flow: () => null,
      games: () => null,
      progress: () => null,
      profile: () => null,
    }, { initialUrl: '/games' });
    const focused = screen.getByTestId('tab-games');
    expect(focused.props.accessibilityRole).toBe('tab');
    expect(focused.props.accessibilityState).toMatchObject({ selected: true });
    expectMinTouchTarget(focused);

    const blurred = screen.getByTestId('tab-home');
    expect(blurred.props.accessibilityRole).toBe('tab');
    expect(blurred.props.accessibilityState).toMatchObject({ selected: false });
    for (const id of ['tab-home', 'tab-flow', 'tab-games', 'tab-progress', 'tab-profile']) {
      expectMinTouchTarget(screen.getByTestId(id));
    }
    await fireEvent.press(blurred);
    expect(screen.getByTestId('tab-home').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('tab-games').props.accessibilityState).toMatchObject({ selected: false });
  });
});

describe('SensorySettingsCard accessibility', () => {
  it('gives native switches a 48dp focus and touch frame without duplicating accessibility nodes', async () => {
    await render(<SettingsProvider><SensorySettingsCard /></SettingsProvider>);
    for (const id of ['settings-sfx', 'settings-haptics']) {
      const toggle = screen.getByTestId(id);
      const style = StyleSheet.flatten(toggle.props.style);
      expect(style?.minWidth).toBeGreaterThanOrEqual(48);
      expect(style?.minHeight).toBeGreaterThanOrEqual(48);
    }
  });

  it('labels each switch with its row label AND caption (the switch is the only focusable element)', async () => {
    await render(
      <SettingsProvider>
        <SensorySettingsCard />
      </SettingsProvider>,
    );
    expect(screen.getByTestId('settings-sfx').props.accessibilityLabel).toBe(
      'Sound effects. Gameplay and UI sounds',
    );
    expect(screen.getByTestId('settings-haptics').props.accessibilityLabel).toBe(
      'Haptics. Vibration feedback',
    );
  });
});

describe('StorageUnavailable accessibility', () => {
  it('marks the recovery message as a live region and exposes the retry button', async () => {
    await render(<StorageUnavailable error={new Error('disk full')} onRetry={() => {}} />);
    const container = screen.getByTestId('storage-unavailable');
    expect(container.props.accessibilityLiveRegion).toBe('polite');
    const retry = screen.getByTestId('storage-unavailable-retry');
    expect(retry.props.accessibilityRole).toBe('button');
  });
});
