/**
 * ProblemDisplay — PRISM Cobalt Glass Monumental Equation Stage for Fast Math.
 *
 * Renders `left op right =` centered inside a sleek obsidian/alabaster vitrine
 * with a subtle cobalt glass top sheen (`#60A5FA`), crisp high-contrast tabular
 * numerals, and a luminous cobalt glass answer slot that springs on digit entry.
 */
import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { usePrefersReducedMotion } from '@/components/game-ui';
import { Colors, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { PRISM_DARK, PRISM_LIGHT, PrismFonts, hexAlpha } from '@/prism/theme';
import { testId } from '@/sdk';

import { GAME_ID } from '../types';
import type { MathProblem } from '../types';

export interface ProblemDisplayProps {
  problem: MathProblem;
  /** Digits currently entered by the player. */
  input: string;
}

const COBALT_GLASS = '#60A5FA';
const COBALT_LIGHT = '#2563EB';

export function ProblemDisplay({ problem, input }: ProblemDisplayProps) {
  const theme = useTheme();
  const p = theme.background === Colors.dark.background ? PRISM_DARK : PRISM_LIGHT;
  const reducedMotion = usePrefersReducedMotion();
  const popScale = useRef(new Animated.Value(1)).current;
  const hasInput = input.length > 0;

  useEffect(() => {
    if (reducedMotion) {
      popScale.setValue(1);
      return;
    }
    popScale.setValue(hasInput ? 1.07 : 0.96);
    const anim = Animated.spring(popScale, {
      toValue: 1,
      friction: 6,
      tension: 260,
      useNativeDriver: true,
    });
    anim.start();
    return () => {
      anim.stop();
    };
  }, [input, hasInput, reducedMotion, popScale]);

  const cobalt = p.dark ? COBALT_GLASS : COBALT_LIGHT;
  const slotBg = hasInput
    ? hexAlpha(cobalt, p.dark ? 0.16 : 0.10)
    : p.dark
      ? 'rgba(255, 255, 255, 0.04)'
      : p.surfaceRaised;
  const slotBorder = hasInput ? cobalt : p.rim;

  return (
    <View
      style={[
        styles.stage,
        {
          backgroundColor: p.surface,
          borderColor: p.hairline,
        },
      ]}>
      {/* Subtle cobalt glass top optical sheen */}
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.cobaltSheen,
          { backgroundColor: hexAlpha(COBALT_GLASS, p.dark ? 0.65 : 0.5) },
        ]}
      />

      {/* Monumental centered equation readout */}
      <View style={styles.row} testID={testId(GAME_ID, 'problem-text')} accessible>
        <Text style={[styles.operand, { color: p.ink }]} testID={testId(GAME_ID, 'problem-left')}>
          {problem.left}
        </Text>
        <Text style={[styles.operator, { color: p.inkSecondary }]}>
          {problem.operator}
        </Text>
        <Text style={[styles.operand, { color: p.ink }]} testID={testId(GAME_ID, 'problem-right')}>
          {problem.right}
        </Text>
        {problem.secondOperator !== undefined ? (
          <>
            <Text
              style={[styles.operator, { color: p.inkSecondary }]}
              testID={testId(GAME_ID, 'problem-second-op')}>
              {problem.secondOperator}
            </Text>
            <Text
              style={[styles.operand, { color: p.ink }]}
              testID={testId(GAME_ID, 'problem-second-operand')}>
              {problem.secondOperand}
            </Text>
          </>
        ) : null}
        <Text style={[styles.equals, { color: cobalt }]}>=</Text>
        <Animated.View
          style={[
            styles.answerSlot,
            {
              backgroundColor: slotBg,
              borderColor: slotBorder,
              transform: [{ scale: popScale }],
            },
          ]}>
          <Text
            style={[
              styles.answerText,
              { color: hasInput ? cobalt : p.inkMuted },
            ]}
            testID={testId(GAME_ID, 'answer-input')}
            accessibilityLabel={`Your answer: ${hasInput ? input : 'empty'}`}>
            {hasInput ? input : '?'}
          </Text>
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: {
    position: 'relative',
    alignSelf: 'stretch',
    borderRadius: 24,
    borderWidth: 1,
    paddingHorizontal: Spacing.three,
    paddingVertical: 26,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  cobaltSheen: {
    position: 'absolute',
    top: 0,
    left: 36,
    right: 36,
    height: 2,
    borderRadius: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    flexWrap: 'wrap',
  },
  operand: {
    fontFamily: PrismFonts.sans,
    fontSize: 44,
    lineHeight: 50,
    fontWeight: '700',
    letterSpacing: -1.2,
    fontVariant: ['tabular-nums'],
  },
  operator: {
    fontFamily: PrismFonts.mono,
    fontSize: 32,
    lineHeight: 38,
    fontWeight: '600',
  },
  equals: {
    fontFamily: PrismFonts.mono,
    fontSize: 34,
    lineHeight: 40,
    fontWeight: '700',
  },
  answerSlot: {
    minWidth: 80,
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  answerText: {
    fontFamily: PrismFonts.mono,
    fontSize: 40,
    lineHeight: 46,
    fontWeight: '700',
    letterSpacing: -0.6,
    fontVariant: ['tabular-nums'],
  },
});
