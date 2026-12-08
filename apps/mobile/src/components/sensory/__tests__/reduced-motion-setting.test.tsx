/**
 * Unit tests for persisted `reduceAnimations` sensory preference (ADR-0008).
 *
 * Covers:
 * - Defaulting to OS `AccessibilityInfo.isReduceMotionEnabled()` when unset
 * - Responding to live OS `reduceMotionChanged` events while unset
 * - Explicit user overrides taking precedence over OS changes
 * - Persisting explicit overrides in SQLite profile settings JSON across reload
 * - SensorySettingsCard exposing the accessible Reduce animations toggle
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';
import React, { type ReactNode } from 'react';
import { AccessibilityInfo, StyleSheet } from 'react-native';

import { resetReducedMotionStoreForTests } from '@/components/a11y/reduced-motion';
import { useReducedMotionSetting } from '@/components/sensory/reduced-motion-setting';
import { SensorySettingsCard } from '@/components/sensory/sensory-settings-card';
import {
  REDUCE_ANIMATIONS_SETTINGS_KEY,
  SettingsProvider,
  readReduceAnimationsSetting,
} from '@/components/settings/settings-provider';
import { ProfileRepository } from '@/db';
import { createMigratedDb } from '@/test-utils';

describe('useReducedMotionSetting', () => {
  let nativeMotionChange: ((reduced: boolean) => void) | null;
  let initialOsReducedMotion: boolean;
  let addSpy: ReturnType<typeof jest.spyOn>;
  let seedSpy: ReturnType<typeof jest.spyOn>;

  beforeEach(() => {
    resetReducedMotionStoreForTests();
    nativeMotionChange = null;
    initialOsReducedMotion = false;
    addSpy = jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(
      ((event: string, listener: (value: boolean) => void) => {
        if (event === 'reduceMotionChanged') nativeMotionChange = listener;
        return { remove: jest.fn() };
      }) as never,
    );
    seedSpy = jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockImplementation(
      async () => initialOsReducedMotion,
    );
  });

  afterEach(() => {
    resetReducedMotionStoreForTests();
    addSpy.mockRestore();
    seedSpy.mockRestore();
  });

  it('defaults to OS Reduce Motion when unset and tracks live OS changes', async () => {
    initialOsReducedMotion = true;
    const wrapper = ({ children }: { children: ReactNode }) => (
      <SettingsProvider>{children}</SettingsProvider>
    );

    const { result } = await renderHook(() => useReducedMotionSetting(), { wrapper });

    await waitFor(() => expect(result.current.reduceAnimations).toBe(true));
    expect(result.current.isOsDefault).toBe(true);

    // Live OS toggle propagates while no explicit user override exists.
    await act(async () => {
      nativeMotionChange?.(false);
    });
    expect(result.current.reduceAnimations).toBe(false);
    expect(result.current.isOsDefault).toBe(true);
  });

  it('persists explicit reduceAnimations override across reload and ignores OS drift', async () => {
    const adapter = await createMigratedDb();
    const profileRepo = new ProfileRepository(adapter);
    await profileRepo.ensureExists();
    try {
      const persistOverride = async (value: boolean) => {
        await profileRepo.update({
          settings: { [REDUCE_ANIMATIONS_SETTINGS_KEY]: value },
        });
      };

      // Session 1: OS Reduce Motion is false; user explicitly turns Reduce animations ON.
      const session1Wrapper = ({ children }: { children: ReactNode }) => (
        <SettingsProvider onReduceAnimationsChange={persistOverride}>
          {children}
        </SettingsProvider>
      );
      const first = await renderHook(() => useReducedMotionSetting(), { wrapper: session1Wrapper });
      expect(first.result.current.isOsDefault).toBe(true);
      expect(first.result.current.reduceAnimations).toBe(false);

      await act(async () => {
        first.result.current.setReduceAnimations(true);
      });
      expect(first.result.current.isOsDefault).toBe(false);
      expect(first.result.current.reduceAnimations).toBe(true);
      await first.unmount();

      // Verify persisted JSON in SQLite profile row.
      const savedProfile = await profileRepo.get();
      expect(savedProfile?.settings?.[REDUCE_ANIMATIONS_SETTINGS_KEY]).toBe(true);

      // Session 2 (reload): fresh SettingsProvider seeded from SQLite profile settings.
      const persistedValue = readReduceAnimationsSetting(savedProfile?.settings);
      expect(persistedValue).toBe(true);

      const session2Wrapper = ({ children }: { children: ReactNode }) => (
        <SettingsProvider initialReduceAnimations={persistedValue}>
          {children}
        </SettingsProvider>
      );
      const reloaded = await renderHook(() => useReducedMotionSetting(), { wrapper: session2Wrapper });
      expect(reloaded.result.current.isOsDefault).toBe(false);
      expect(reloaded.result.current.reduceAnimations).toBe(true);

      // OS changes do not clobber explicit user preference.
      await act(async () => {
        nativeMotionChange?.(false);
      });
      expect(reloaded.result.current.reduceAnimations).toBe(true);
    } finally {
      await adapter.close();
    }
  });

  it('renders an accessible Reduce animations switch in SensorySettingsCard', async () => {
    const onReduceAnimationsChange = jest.fn<(value: boolean) => void>();
    await render(
      <SettingsProvider onReduceAnimationsChange={onReduceAnimationsChange}>
        <SensorySettingsCard />
      </SettingsProvider>,
    );

    const toggle = screen.getByTestId('settings-reduceAnimations');
    const style = StyleSheet.flatten(toggle.props.style);
    expect(style?.minWidth).toBeGreaterThanOrEqual(48);
    expect(style?.minHeight).toBeGreaterThanOrEqual(48);
    expect(toggle.props.accessibilityLabel).toBe(
      'Reduce animations. Minimal transitions and motion',
    );
    expect(toggle.props.value).toBe(false);

    await fireEvent(toggle, 'valueChange', true);
    expect(onReduceAnimationsChange).toHaveBeenCalledWith(true);
    expect(screen.getByTestId('settings-reduceAnimations').props.value).toBe(true);
  });
});
