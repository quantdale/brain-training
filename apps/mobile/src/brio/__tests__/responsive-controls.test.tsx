import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as ExpoRouter from 'expo-router';
import { AccessibilityInfo, Animated, StyleSheet, Text } from 'react-native';

import { FloatingBob, TactileButton, WorldBackdrop } from '@/brio/components';
import { BRIO_LIGHT } from '@/brio/theme';
import { resetReducedMotionStoreForTests } from '@/components/a11y/reduced-motion';
import { DifficultySelector } from '@/components/game-ui/difficulty-selector';

interface StyledNode {
  props: { style?: unknown };
  parent: StyledNode | null;
}

function stylesAbove(node: StyledNode): Record<string, unknown>[] {
  const styles: Record<string, unknown>[] = [];
  for (let current: StyledNode | null = node; current; current = current.parent) {
    const style = typeof current.props.style === 'function'
      ? current.props.style({ pressed: false })
      : current.props.style;
    styles.push((StyleSheet.flatten(style as never) ?? {}) as Record<string, unknown>);
  }
  return styles;
}

afterEach(() => {
  resetReducedMotionStoreForTests();
  jest.restoreAllMocks();
});

describe('responsive reading controls', () => {
  it('lets a tactile action and its sublabel wrap without suppressing user text scaling', async () => {
    const onPress = jest.fn();
    await render(<TactileButton label="Continue today's training" sublabel="Resume your saved progress" onPress={onPress} />);
    for (const text of ["Continue today's training", 'Resume your saved progress']) {
      const label = screen.getByText(text);
      expect(label.props.numberOfLines).toBeUndefined();
      expect(label.props.allowFontScaling).not.toBe(false);
      expect(label.props.maxFontSizeMultiplier).not.toBe(1);
      expect(stylesAbove(label).some((style) => style.flexShrink === 1 && style.minWidth === 0)).toBe(true);
    }
    await fireEvent.press(screen.getByRole('button', { name: "Continue today's training" }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('keeps the compact tactile face at an accessible touch height', async () => {
    await render(<TactileButton compact label="Retry" onPress={() => {}} />);
    const face = stylesAbove(screen.getByText('Retry')).find((style) => style.minHeight !== undefined);
    expect(Number(face?.minHeight)).toBeGreaterThanOrEqual(48);
  });

  it('renders crisp white ink on primary CTAs and explicit high-legibility tokens (no opacity: 0.5) when disabled', async () => {
    const view = await render(
      <TactileButton testID="cta-btn" label="Begin Daily Quest" sublabel="Memory Grid" onPress={() => {}} />,
    );
    expect(StyleSheet.flatten(screen.getByText('Begin Daily Quest').props.style)).toMatchObject({
      color: '#FFFFFF',
    });
    expect(StyleSheet.flatten(screen.getByText('Memory Grid').props.style)).toMatchObject({
      color: '#FFFFFF',
    });

    await view.rerender(
      <TactileButton testID="cta-btn" label="Begin Daily Quest" sublabel="Memory Grid" disabled onPress={() => {}} />,
    );
    const rootStyle = StyleSheet.flatten(screen.getByTestId('cta-btn').props.style) ?? {};
    expect(rootStyle.opacity).toBeUndefined();
    expect(StyleSheet.flatten(screen.getByText('Begin Daily Quest').props.style)).toMatchObject({
      color: BRIO_LIGHT.disabledInk,
    });
    const face = stylesAbove(screen.getByText('Begin Daily Quest')).find(
      (style) => style.backgroundColor === BRIO_LIGHT.disabledFill,
    );
    expect(face).toBeDefined();
  });

  it('honors OS Reduce Motion in TactileButton without running spring press animations', async () => {
    resetReducedMotionStoreForTests();
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    const springSpy = jest.spyOn(Animated, 'spring');
    await render(<TactileButton testID="cta-motion" label="Play" onPress={() => {}} />);
    await waitFor(() => expect(AccessibilityInfo.isReduceMotionEnabled).toHaveBeenCalled());
    const btn = screen.getByTestId('cta-motion');
    await fireEvent(btn, 'pressIn');
    await fireEvent(btn, 'pressOut');
    expect(springSpy).not.toHaveBeenCalled();
  });

  it('reflows intrinsic difficulty keys instead of shrinking five labels into a fixed row', async () => {
    const onSelect = jest.fn();
    await render(<DifficultySelector gameId="logic-code-cracker" selected="normal" onSelect={onSelect} />);
    const group = screen.getByLabelText('Difficulty');
    expect(StyleSheet.flatten(group.props.style)).toMatchObject({ flexWrap: 'wrap' });
    for (const label of ['Easy', 'Normal', 'Hard', 'Expert', 'Adaptive']) {
      const text = screen.getByText(label);
      expect(text.props.adjustsFontSizeToFit).not.toBe(true);
      expect(text.props.numberOfLines).toBeUndefined();
      const key = stylesAbove(text).find((style) => style.minHeight !== undefined);
      expect(Number(key?.minHeight)).toBeGreaterThanOrEqual(48);
    }
    await fireEvent.press(screen.getByTestId('logic-code-cracker.difficulty.expert'));
    expect(onSelect).toHaveBeenCalledWith('expert');
  });

  it('pauses continuous WorldBackdrop and FloatingBob Animated.loop effects when a tab is unfocused', async () => {
    resetReducedMotionStoreForTests();
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
    const loopSpy = jest.spyOn(Animated, 'loop');
    const isFocusedSpy = jest.spyOn(ExpoRouter, 'useIsFocused').mockReturnValue(false);

    // 1. Unfocused tab: continuous ambient loops are paused (0 Animated.loop calls).
    await render(
      <>
        <WorldBackdrop scene="world" />
        <FloatingBob>
          <Text>Floating Island</Text>
        </FloatingBob>
      </>,
    );

    expect(screen.getByText('Floating Island')).toBeOnTheScreen();
    expect(loopSpy).not.toHaveBeenCalled();

    // 2. Focused tab: ambient loops start normally.
    isFocusedSpy.mockReturnValue(true);
    await render(
      <FloatingBob>
        <Text>Focused Island</Text>
      </FloatingBob>,
    );
    expect(loopSpy).toHaveBeenCalled();

    // 3. Outside NavigationContainer (useIsFocused throws): degrades safely to focused=true without crashing.
    loopSpy.mockClear();
    isFocusedSpy.mockImplementation(() => {
      throw new Error("Couldn't find a navigation object");
    });
    await render(
      <FloatingBob>
        <Text>Standalone Island</Text>
      </FloatingBob>,
    );
    expect(screen.getByText('Standalone Island')).toBeOnTheScreen();
    expect(loopSpy).toHaveBeenCalled();
  });
});
