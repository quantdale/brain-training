/**
 * ProblemDisplay — BRIO Brilliant × Elevate Mental Math Studio Card.
 *
 * Big clean Daylight Studio white / Midnight Arcade card with a crisp electric
 * cobalt (`#3B82F6`) accent badge, bold giant tabular JetBrainsMono digits
 * (`44px`), and a tactile cobalt answer keywell that pops on every digit tap.
 */
import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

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

const ELECTRIC_COBALT = '#3B82F6';
const ELECTRIC_COBALT_DARK = '#60A5FA';
const ELECTRIC_COBALT_LIP = '#1D5ED4';

export function ProblemDisplay({ problem, input }: ProblemDisplayProps) {
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const popScale = useRef(new Animated.Value(1)).current;
  const hasInput = input.length > 0;

  useEffect(() => {
    if (reducedMotion) {
      popScale.setValue(1);
      return;
    }
    popScale.setValue(hasInput ? 1.08 : 0.95);
    const anim = Animated.spring(popScale, {
      toValue: 1,
      friction: 5.5,
      tension: 270,
      useNativeDriver: true,
    });
    anim.start();
    return () => {
      anim.stop();
    };
  }, [input, hasInput, reducedMotion, popScale]);

  const cobalt = t.dark ? ELECTRIC_COBALT_DARK : ELECTRIC_COBALT;
  const cobaltBadgeBg = ELECTRIC_COBALT;
  const slotBg = hasInput
    ? t.dark
      ? hexAlpha(ELECTRIC_COBALT, 0.22)
      : '#EFF6FF'
    : t.surfaceAlt;
  const slotBorder = hasInput ? cobalt : t.border;
  const slotLip = hasInput
    ? t.dark
      ? '#1E40AF'
      : '#93C5FD'
    : t.cardLip;

  return (
    <View
      style={[
        styles.stage,
        {
          backgroundColor: t.surface,
          borderColor: t.border,
          borderBottomColor: t.cardLip,
        },
      ]}>
      {/* Electric cobalt top studio accent badge */}
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={styles.badgeHeader}>
        <View
          style={[
            styles.cobaltBadge,
            {
              backgroundColor: cobaltBadgeBg,
              borderBottomColor: ELECTRIC_COBALT_LIP,
            },
          ]}>
          <View style={styles.badgeDot} />
          <Text style={styles.badgeGlyph}>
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
              borderBottomColor: slotLip,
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
    borderRadius: 26,
    borderWidth: 1.5,
    borderBottomWidth: 5,
    paddingHorizontal: Spacing.three,
    paddingTop: 14,
    paddingBottom: 24,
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
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 99,
    borderBottomWidth: 2.5,
  },
  badgeDot: {
    width: 6,
    height: 6,
    borderRadius: 99,
    backgroundColor: '#BFDBFE',
  },
  badgeGlyph: {
    fontFamily: BrioFonts.mono,
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.6,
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
    fontSize: 44,
    lineHeight: 52,
    fontWeight: '800',
    letterSpacing: -1.4,
    fontVariant: ['tabular-nums'],
  },
  operator: {
    fontFamily: BrioFonts.mono,
    fontSize: 34,
    lineHeight: 42,
    fontWeight: '800',
  },
  equals: {
    fontFamily: BrioFonts.mono,
    fontSize: 34,
    lineHeight: 42,
    fontWeight: '700',
  },
  answerSlot: {
    minWidth: 88,
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 18,
    borderWidth: 2,
    borderBottomWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  answerText: {
    fontFamily: BrioFonts.mono,
    fontSize: 42,
    lineHeight: 48,
    fontWeight: '800',
    letterSpacing: -0.8,
    fontVariant: ['tabular-nums'],
  },
});
