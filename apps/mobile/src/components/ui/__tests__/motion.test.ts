/**
 * Unit tests for ADR-0008 Atelier Reanimated motion helpers (`motion.ts`).
 *
 * Verifies canonical spring/duration tokens and reduced-motion collapse across
 * `useSpringPress`, `useFadeSlideIn`, and `useLegTransition`.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, renderHook } from '@testing-library/react-native';
import React, { type ReactNode } from 'react';
import { AccessibilityInfo } from 'react-native';
import { withSpring, withTiming } from 'react-native-reanimated';

import { resetReducedMotionStoreForTests } from '@/components/a11y/reduced-motion';
import { SettingsProvider } from '@/components/settings/settings-provider';
import {
  ATELIER_DURATION,
  ATELIER_SPRING,
  PRESS_SCALE,
  useFadeSlideIn,
  useLegTransition,
  useSpringPress,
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
  });
});

describe('Reanimated motion helpers', () => {
  let addSpy: ReturnType<typeof jest.spyOn>;
  let seedSpy: ReturnType<typeof jest.spyOn>;
  const mockWithTiming = withTiming as unknown as jest.Mock;
  const mockWithSpring = withSpring as unknown as jest.Mock;

  beforeEach(() => {
    resetReducedMotionStoreForTests();
    mockWithTiming.mockClear();
    mockWithSpring.mockClear();
    addSpy = jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(
      (() => ({ remove: jest.fn() })) as never,
    );
    seedSpy = jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  });

  afterEach(() => {
    resetReducedMotionStoreForTests();
    addSpy.mockRestore();
    seedSpy.mockRestore();
  });

  describe('useSpringPress', () => {
    it('drives press-in timing and press-out Atelier spring under normal motion', async () => {
      const onPressIn = jest.fn();
      const onPressOut = jest.fn();
      const { result } = await renderHook(
        () => useSpringPress({ scaleTo: PRESS_SCALE.cell, onPressIn, onPressOut }),
        { wrapper: withSettings(false) },
      );

      await act(async () => {
        result.current.onPressIn();
      });
      expect(onPressIn).toHaveBeenCalledTimes(1);
      expect(mockWithTiming).toHaveBeenCalledWith(
        PRESS_SCALE.cell,
        expect.objectContaining({ duration: ATELIER_DURATION.press }),
      );

      await act(async () => {
        result.current.onPressOut();
      });
      expect(onPressOut).toHaveBeenCalledTimes(1);
      expect(mockWithSpring).toHaveBeenCalledWith(1, ATELIER_SPRING);
    });

    it('collapses press spring and timing completely when reduceAnimations is enabled', async () => {
      const onPressIn = jest.fn();
      const onPressOut = jest.fn();
      const { result } = await renderHook(
        () => useSpringPress({ scaleTo: PRESS_SCALE.cell, onPressIn, onPressOut }),
        { wrapper: withSettings(true) },
      );

      await act(async () => {
        result.current.onPressIn();
        result.current.onPressOut();
      });

      expect(onPressIn).toHaveBeenCalledTimes(1);
      expect(onPressOut).toHaveBeenCalledTimes(1);
      expect(mockWithTiming).not.toHaveBeenCalled();
      expect(mockWithSpring).not.toHaveBeenCalled();
      expect(result.current.animatedStyle).toEqual({ transform: [{ scale: 1 }] });
    });

    it('skips spring and timing when disabled is true', async () => {
      const { result } = await renderHook(
        () => useSpringPress({ disabled: true }),
        { wrapper: withSettings(false) },
      );

      await act(async () => {
        result.current.onPressIn();
        result.current.onPressOut();
      });

      expect(mockWithTiming).not.toHaveBeenCalled();
      expect(mockWithSpring).not.toHaveBeenCalled();
      expect(result.current.animatedStyle).toEqual({ transform: [{ scale: 1 }] });
    });
  });

  describe('useFadeSlideIn', () => {
    it('animates opacity and translateY with micro duration under normal motion', async () => {
      await renderHook(
        () => useFadeSlideIn(true, 16),
        { wrapper: withSettings(false) },
      );

      expect(mockWithTiming).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ duration: ATELIER_DURATION.micro }),
      );
      expect(mockWithTiming).toHaveBeenCalledWith(
        0,
        expect.objectContaining({ duration: ATELIER_DURATION.micro }),
      );
    });

    it('collapses vertical slide and uses <=100ms crossfade when reduceAnimations is enabled', async () => {
      const { result } = await renderHook(
        () => useFadeSlideIn(true, 16),
        { wrapper: withSettings(true) },
      );

      expect(mockWithTiming).toHaveBeenCalledTimes(1);
      const [, config] = mockWithTiming.mock.calls[0] as [number, { duration: number }];
      expect(config.duration).toBe(ATELIER_DURATION.reducedCrossfade);
      expect(config.duration).toBeLessThanOrEqual(100);
      expect(result.current.animatedStyle).toEqual({
        opacity: 1,
        transform: [{ translateY: 0 }],
      });
    });
  });

  describe('useLegTransition', () => {
    it('slides horizontally and fades with legTransition duration on leg change', async () => {
      const { rerender } = await renderHook(
        ({ index }: { index: number }) => useLegTransition(index, 24),
        { initialProps: { index: 0 }, wrapper: withSettings(false) },
      );
      expect(mockWithTiming).not.toHaveBeenCalled();

      await rerender({ index: 1 });

      expect(mockWithTiming).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ duration: ATELIER_DURATION.legTransition }),
      );
      expect(mockWithTiming).toHaveBeenCalledWith(
        0,
        expect.objectContaining({ duration: ATELIER_DURATION.legTransition }),
      );
    });

    it('collapses horizontal slide to <=100ms fade when reduceAnimations is enabled', async () => {
      const { result, rerender } = await renderHook(
        ({ index }: { index: number }) => useLegTransition(index, 24),
        { initialProps: { index: 0 }, wrapper: withSettings(true) },
      );
      expect(mockWithTiming).not.toHaveBeenCalled();

      await rerender({ index: 1 });

      expect(mockWithTiming).toHaveBeenCalledTimes(1);
      const [, config] = mockWithTiming.mock.calls[0] as [number, { duration: number }];
      expect(config.duration).toBe(ATELIER_DURATION.reducedCrossfade);
      expect(config.duration).toBeLessThanOrEqual(100);
      expect(result.current.animatedStyle).toEqual({
        opacity: 1,
        transform: [{ translateX: 0 }],
      });
    });
  });
});
