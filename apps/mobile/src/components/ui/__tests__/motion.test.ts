/**
 * Unit tests for ADR-0008 React Native Animated motion helpers (`motion.ts`).
 *
 * Verifies canonical spring/duration tokens, reduced-motion collapse in
 * `usePressFeedback`, `useEntranceTransition`, `useAnimatedProgress`, and
 * unmount cleanup in `launchAnimation`.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, renderHook } from '@testing-library/react-native';
import React, { type ReactNode } from 'react';
import { AccessibilityInfo, Animated } from 'react-native';

import { resetReducedMotionStoreForTests } from '@/components/a11y/reduced-motion';
import { SettingsProvider } from '@/components/settings/settings-provider';
import {
  ATELIER_DURATION,
  ATELIER_SPRING,
  PRESS_SCALE,
  launchAnimation,
  useAnimatedProgress,
  useEntranceTransition,
  usePressFeedback,
} from '@/components/ui/motion';

function withSettings(initialReduceAnimations?: boolean) {
  const Provider = SettingsProvider as React.ComponentType<{
    initialReduceAnimations?: boolean;
    children?: ReactNode;
  }>;
  return function Wrapper({ children }: { children: ReactNode }) {
    return React.createElement(Provider, { initialReduceAnimations }, children);
  };
}

describe('Atelier motion constants (ADR-0008)', () => {
  it('defines canonical spring physics and bounded durations', () => {
    expect(ATELIER_SPRING).toEqual({ damping: 20, stiffness: 380, mass: 0.6 });
    expect(ATELIER_DURATION).toEqual({
      press: 95,
      micro: 170,
      legTransition: 280,
      reducedCrossfade: 80,
    });
    expect(ATELIER_DURATION.reducedCrossfade).toBeLessThanOrEqual(100);
    expect(PRESS_SCALE).toEqual({ surface: 0.97, cell: 0.94, cta: 0.98 });
  });
});

describe('RN Animated motion helpers', () => {
  let addSpy: ReturnType<typeof jest.spyOn>;
  let seedSpy: ReturnType<typeof jest.spyOn>;
  let timingSpy: ReturnType<typeof jest.spyOn>;
  let springSpy: ReturnType<typeof jest.spyOn>;

  beforeEach(() => {
    resetReducedMotionStoreForTests();
    addSpy = jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(
      (() => ({ remove: jest.fn() })) as never,
    );
    seedSpy = jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
    timingSpy = jest.spyOn(Animated, 'timing').mockImplementation(
      (() => ({ start: jest.fn(), stop: jest.fn(), reset: jest.fn() })) as never,
    );
    springSpy = jest.spyOn(Animated, 'spring').mockImplementation(
      (() => ({ start: jest.fn(), stop: jest.fn(), reset: jest.fn() })) as never,
    );
  });

  afterEach(() => {
    resetReducedMotionStoreForTests();
    addSpy.mockRestore();
    seedSpy.mockRestore();
    timingSpy.mockRestore();
    springSpy.mockRestore();
  });

  describe('usePressFeedback', () => {
    it('drives press-in timing and press-out spring under normal motion', async () => {
      const onPressIn = jest.fn();
      const onPressOut = jest.fn();
      const { result } = await renderHook(
        () => usePressFeedback({ pressedScale: PRESS_SCALE.cell, onPressIn, onPressOut }),
        { wrapper: withSettings(false) },
      );

      await act(async () => {
        result.current.onPressIn();
      });
      expect(result.current.pressed).toBe(true);
      expect(onPressIn).toHaveBeenCalledTimes(1);
      expect(timingSpy).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ toValue: PRESS_SCALE.cell }),
      );

      await act(async () => {
        result.current.onPressOut();
      });
      expect(result.current.pressed).toBe(false);
      expect(onPressOut).toHaveBeenCalledTimes(1);
      expect(springSpy).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ toValue: 1 }),
      );
    });

    it('skips spring and timing when reduceAnimations is enabled', async () => {
      const onPressIn = jest.fn();
      const onPressOut = jest.fn();
      const { result } = await renderHook(
        () => usePressFeedback({ pressedScale: PRESS_SCALE.cell, onPressIn, onPressOut }),
        { wrapper: withSettings(true) },
      );

      await act(async () => {
        result.current.onPressIn();
        result.current.onPressOut();
      });

      expect(onPressIn).toHaveBeenCalledTimes(1);
      expect(onPressOut).toHaveBeenCalledTimes(1);
      expect(timingSpy).not.toHaveBeenCalled();
      expect(springSpy).not.toHaveBeenCalled();
    });

    it('skips spring and timing when enabled is false', async () => {
      const { result } = await renderHook(
        () => usePressFeedback({ enabled: false }),
        { wrapper: withSettings(false) },
      );

      await act(async () => {
        result.current.onPressIn();
        result.current.onPressOut();
      });

      expect(timingSpy).not.toHaveBeenCalled();
      expect(springSpy).not.toHaveBeenCalled();
    });
  });

  describe('useEntranceTransition', () => {
    it('starts entrance timing under normal motion and skips under reduced motion', async () => {
      await renderHook(() => useEntranceTransition({ index: 1, enabled: true }), {
        wrapper: withSettings(false),
      });
      expect(timingSpy).toHaveBeenCalledTimes(1);

      timingSpy.mockClear();
      await renderHook(() => useEntranceTransition({ index: 1, enabled: true }), {
        wrapper: withSettings(true),
      });
      expect(timingSpy).not.toHaveBeenCalled();
    });
  });

  describe('useAnimatedProgress', () => {
    it('returns mirrored numeric target directly under reduced motion', async () => {
      const { result, rerender } = await renderHook(
        ({ target }: { target: number }) => useAnimatedProgress(target, { withNumericValue: true }),
        { initialProps: { target: 0.2 }, wrapper: withSettings(true) },
      );
      expect(result.current.numericValue).toBe(0.2);

      await rerender({ target: 0.8 });
      expect(result.current.numericValue).toBe(0.8);
      expect(timingSpy).not.toHaveBeenCalled();
    });
  });

  describe('launchAnimation', () => {
    it('starts the animation and stops it on cleanup', () => {
      const start = jest.fn();
      const stop = jest.fn();
      const cleanup = launchAnimation({
        start,
        stop,
        reset: jest.fn(),
      } as unknown as Animated.CompositeAnimation);

      expect(start).toHaveBeenCalledTimes(1);
      cleanup();
      expect(stop).toHaveBeenCalledTimes(1);
    });
  });
});
