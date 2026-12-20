import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { TactileButton } from '@/brio/components';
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

  it('reflows intrinsic difficulty keys instead of shrinking five labels into a fixed row', async () => {
    const onSelect = jest.fn();
    await render(<DifficultySelector gameId="logic-order-path" selected="normal" onSelect={onSelect} />);
    const group = screen.getByLabelText('Difficulty');
    expect(StyleSheet.flatten(group.props.style)).toMatchObject({ flexWrap: 'wrap' });
    for (const label of ['Easy', 'Normal', 'Hard', 'Expert', 'Adaptive']) {
      const text = screen.getByText(label);
      expect(text.props.adjustsFontSizeToFit).not.toBe(true);
      expect(text.props.numberOfLines).toBeUndefined();
      const key = stylesAbove(text).find((style) => style.minHeight !== undefined);
      expect(Number(key?.minHeight)).toBeGreaterThanOrEqual(48);
    }
    await fireEvent.press(screen.getByTestId('logic-order-path.difficulty.expert'));
    expect(onSelect).toHaveBeenCalledWith('expert');
  });
});
