/**
 * EquationDisplay — renders simple (`a ? b = c`), 2-op precedence
 * (`a ? b op c = d` / `a op b ? c = d`), and balanced (`a ? b = c op d` /
 * `a op b = c ? d`) equations with a highlighted missing-operator slot.
 *
 * While playing (`reveal` is null) the slot shows `?` and the accessible label
 * reads "question mark". After a round resolves, the parent passes the operator
 * to reveal and both the visual glyph AND `accessibilityLabel` truthfully
 * announce the revealed operator.
 */
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { testId } from '@/sdk';

import { GAME_ID, OPERATOR_GLYPHS } from '../types';
import type { Equation, EquationKind, Operator } from '../types';

const OPERATOR_SPOKEN: Readonly<Record<Operator, string>> = {
  '+': 'plus',
  '-': 'minus',
  '*': 'times',
  '/': 'divided by',
};

export interface EquationDisplayProps {
  equation: Equation;
  /** Operator to reveal in the slot; null while the round is open. */
  reveal?: Operator | null;
  /** Semantic id for the container (e.g. `tutorial-equation`). */
  testID?: string;
}

/** Build a truthful screen-reader label for both open and revealed equations. */
export function buildEquationAccessibilityLabel(
  equation: Equation,
  reveal: Operator | null,
): string {
  const slotWord = reveal !== null ? OPERATOR_SPOKEN[reveal] : 'question mark';
  const kind: EquationKind = equation.kind ?? 'simple';

  if (kind === 'precedence' && equation.fixedOperator !== undefined && equation.d !== undefined) {
    const fixedWord = OPERATOR_SPOKEN[equation.fixedOperator];
    const op0Word = equation.missingSlot === 0 ? slotWord : fixedWord;
    const op1Word = equation.missingSlot === 1 ? slotWord : fixedWord;
    return `${equation.a} ${op0Word} ${equation.b} ${op1Word} ${equation.c} equals ${equation.d}`;
  }

  if (kind === 'balance' && equation.fixedOperator !== undefined && equation.d !== undefined) {
    const fixedWord = OPERATOR_SPOKEN[equation.fixedOperator];
    const op0Word = equation.missingSlot === 0 ? slotWord : fixedWord;
    const op1Word = equation.missingSlot === 1 ? slotWord : fixedWord;
    return `${equation.a} ${op0Word} ${equation.b} equals ${equation.c} ${op1Word} ${equation.d}`;
  }

  return `${equation.a} ${slotWord} ${equation.b} equals ${equation.c}`;
}

export function EquationDisplay({
  equation,
  reveal = null,
  testID: containerTestId = testId(GAME_ID, 'equation'),
}: EquationDisplayProps) {
  const theme = useTheme();
  const glyph = reveal !== null ? OPERATOR_GLYPHS[reveal] : '?';
  const kind: EquationKind = equation.kind ?? 'simple';

  const slot = (
    <View
      style={[
        styles.slot,
        {
          borderColor: reveal !== null ? theme.math : theme.border,
          borderStyle: reveal !== null ? 'solid' : 'dashed',
        },
      ]}>
      <ThemedText
        type="headline"
        themeColor={reveal !== null ? 'accentText' : 'textSecondary'}
        testID={testId(GAME_ID, 'operator-slot')}>
        {glyph}
      </ThemedText>
    </View>
  );

  const label = buildEquationAccessibilityLabel(equation, reveal);

  if (kind === 'precedence' && equation.fixedOperator !== undefined && equation.d !== undefined) {
    const fixedGlyph = OPERATOR_GLYPHS[equation.fixedOperator];
    return (
      <View style={styles.row} testID={containerTestId} accessibilityLabel={label} accessible>
        <ThemedText type="headline">{equation.a}</ThemedText>
        {equation.missingSlot === 0 ? slot : <ThemedText type="headline">{fixedGlyph}</ThemedText>}
        <ThemedText type="headline">{equation.b}</ThemedText>
        {equation.missingSlot === 1 ? slot : <ThemedText type="headline">{fixedGlyph}</ThemedText>}
        <ThemedText type="headline">{equation.c}</ThemedText>
        <ThemedText type="headline">=</ThemedText>
        <ThemedText type="headline">{equation.d}</ThemedText>
      </View>
    );
  }

  if (kind === 'balance' && equation.fixedOperator !== undefined && equation.d !== undefined) {
    const fixedGlyph = OPERATOR_GLYPHS[equation.fixedOperator];
    return (
      <View style={styles.row} testID={containerTestId} accessibilityLabel={label} accessible>
        <ThemedText type="headline">{equation.a}</ThemedText>
        {equation.missingSlot === 0 ? slot : <ThemedText type="headline">{fixedGlyph}</ThemedText>}
        <ThemedText type="headline">{equation.b}</ThemedText>
        <ThemedText type="headline">=</ThemedText>
        <ThemedText type="headline">{equation.c}</ThemedText>
        {equation.missingSlot === 1 ? slot : <ThemedText type="headline">{fixedGlyph}</ThemedText>}
        <ThemedText type="headline">{equation.d}</ThemedText>
      </View>
    );
  }

  return (
    <View style={styles.row} testID={containerTestId} accessibilityLabel={label} accessible>
      <ThemedText type="headline">{equation.a}</ThemedText>
      {slot}
      <ThemedText type="headline">{equation.b}</ThemedText>
      <ThemedText type="headline">=</ThemedText>
      <ThemedText type="headline">{equation.c}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.three,
  },
  slot: {
    minWidth: 52,
    height: 52,
    borderRadius: Radii.medium,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.two,
  },
});
