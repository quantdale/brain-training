/**
 * ProblemDisplay — Clean Elevate Mental Math Studio Card.
 *
 * Crisp white/charcoal 1px hairline card with a calm steel-cobalt (`#3562AD`)
 * operator chip, bold tabular JetBrainsMono digits (`42px`), and a clean
 * hairline answer slot that responds subtly on every digit tap.
 */
import { useEffect, useState } from 'react';
import { Animated, Platform, StyleSheet, Text, View } from 'react-native';

import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
import { usePrefersReducedMotion } from '@/components/game-ui';
import { Spacing } from '@/constants/theme';
import { testId } from '@/sdk';

import { GAME_ID } from '../types';
import type { MathProblem } from '../types';

export interface ProblemDisplayProps {
  problem: MathProblem;
  /** Digits currently entered by the player. */
  input: string;
}

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const STEEL_COBALT = '#3562AD';
const STEEL_COBALT_DARK = '#6D9AE0';

export function ProblemDisplay({ problem, input }: ProblemDisplayProps) {
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [popScale] = useState(() => new Animated.Value(1));
  const hasInput = input.length > 0;

  useEffect(() => {
    if (reducedMotion) {
      popScale.setValue(1);
      return;
    }
    popScale.setValue(hasInput ? 1.05 : 0.97);
    const anim = Animated.spring(popScale, {
      toValue: 1,
      friction: 6,
      tension: 260,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => {
      anim.stop();
    };
  }, [input, hasInput, reducedMotion, popScale]);

  const cobalt = t.dark ? STEEL_COBALT_DARK : STEEL_COBALT;
  const slotBg = hasInput
    ? t.dark
      ? hexAlpha(STEEL_COBALT_DARK, 0.16)
      : t.domains.math.soft
    : t.surfaceAlt;
  const slotBorder = hasInput ? cobalt : t.border;

  return (
    <View
      style={[
        styles.stage,
        {
          backgroundColor: t.surface,
          borderColor: t.border,
        },
      ]}>
      {/* Quiet steel-cobalt operator chip */}
      <View
        importantForAccessibility="no-hide-descendants"
        style={[styles.badgeHeader, { pointerEvents: 'none' }]}>
        <View
          style={[
            styles.cobaltBadge,
            {
              backgroundColor: t.domains.math.soft,
              borderColor: t.domains.math.softBorder,
            },
          ]}>
          <View style={[styles.badgeDot, { backgroundColor: cobalt }]} />
          <Text style={[styles.badgeGlyph, { color: t.domains.math.softText }]}>
            {problem.secondOperator !== undefined
              ? `${problem.operator} ${problem.secondOperator}`
              : problem.operator}
          </Text>
        </View>
      </View>

      {/* Bold giant tabular JetBrainsMono equation readout */}
      <View style={styles.row} testID={testId(GAME_ID, 'problem-text')} accessible>
        <Text
          style={[styles.operand, { color: t.ink }]}
          testID={testId(GAME_ID, 'problem-left')}>
          {problem.left}
        </Text>
        <Text style={[styles.operator, { color: cobalt }]}>
          {problem.operator}
        </Text>
        <Text
          style={[styles.operand, { color: t.ink }]}
          testID={testId(GAME_ID, 'problem-right')}>
          {problem.right}
        </Text>
        {problem.secondOperator !== undefined ? (
          <>
            <Text
              style={[styles.operator, { color: cobalt }]}
              testID={testId(GAME_ID, 'problem-second-op')}>
              {problem.secondOperator}
            </Text>
            <Text
              style={[styles.operand, { color: t.ink }]}
              testID={testId(GAME_ID, 'problem-second-operand')}>
              {problem.secondOperand}
            </Text>
          </>
        ) : null}
        <Text style={[styles.equals, { color: t.inkSecondary }]}>=</Text>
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
              { color: hasInput ? cobalt : t.inkMuted },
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
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: Spacing.three,
    paddingTop: 14,
    paddingBottom: 22,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },
  badgeHeader: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  cobaltBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: 99,
    borderWidth: 1,
  },
  badgeDot: {
    width: 6,
    height: 6,
    borderRadius: 99,
  },
  badgeGlyph: {
    fontFamily: BrioFonts.mono,
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    flexWrap: 'wrap',
  },
  operand: {
    fontFamily: BrioFonts.mono,
    fontSize: 42,
    lineHeight: 50,
    fontWeight: '800',
    letterSpacing: -1.2,
    fontVariant: ['tabular-nums'],
  },
  operator: {
    fontFamily: BrioFonts.mono,
    fontSize: 32,
    lineHeight: 40,
    fontWeight: '700',
  },
  equals: {
    fontFamily: BrioFonts.mono,
    fontSize: 32,
    lineHeight: 40,
    fontWeight: '600',
  },
  answerSlot: {
    minWidth: 84,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  answerText: {
    fontFamily: BrioFonts.mono,
    fontSize: 40,
    lineHeight: 46,
    fontWeight: '800',
    letterSpacing: -0.6,
    fontVariant: ['tabular-nums'],
  },
});
