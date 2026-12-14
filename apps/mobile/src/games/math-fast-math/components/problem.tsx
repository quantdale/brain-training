/**
 * ProblemDisplay — Braun / Teenage-Engineering-inspired Recessed Tactical Display.
 *
 * Renders `left op right =` inside a nocturnal instrument bezel with crisp
 * tabular numerals and a glowing phosphor-lime answer slot that pops with a
 * spring scale animation as digits are typed. Semantic testIDs and accessible
 * labels are preserved for autonomous QA.
 */
import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { usePrefersReducedMotion } from '@/components/game-ui';
import { Fonts, Radii, Spacing } from '@/constants/theme';
import { useCortexTheme } from '@/reboot/theme';
import { testId } from '@/sdk';

import { GAME_ID } from '../types';
import type { MathProblem } from '../types';

export interface ProblemDisplayProps {
  problem: MathProblem;
  /** Digits currently entered by the player. */
  input: string;
}

export function ProblemDisplay({ problem, input }: ProblemDisplayProps) {
  const p = useCortexTheme();
  const reducedMotion = usePrefersReducedMotion();
  const popScale = useRef(new Animated.Value(1)).current;
  const hasInput = input.length > 0;

  useEffect(() => {
    if (reducedMotion) {
      popScale.setValue(1);
      return;
    }
    popScale.setValue(hasInput ? 1.09 : 0.96);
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

  const phosphorFill = p.dark ? 'rgba(216, 255, 90, 0.14)' : 'rgba(199, 235, 72, 0.16)';

  return (
    <View
      style={[
        styles.housing,
        {
          backgroundColor: p.stage,
          borderColor: p.stageBorder,
        },
      ]}>
      {/* Recessed top instrument plate */}
      <View style={styles.plateRow} importantForAccessibility="no-hide-descendants">
        <View style={styles.plateLeft}>
          <View style={[styles.led, { backgroundColor: hasInput ? p.phosphor : p.stageMuted }]} />
          <Text style={[styles.plateLabel, { color: p.stageMuted }]}>EQUATION</Text>
        </View>
        <Text style={[styles.plateCode, { color: p.stageMuted }]}>
          {hasInput ? 'INPUT LIVE' : 'AWAITING'}
        </Text>
      </View>

      {/* Hairline divider */}
      <View style={[styles.divider, { backgroundColor: p.stageBorder }]} />

      {/* Equation readout */}
      <View style={styles.row} testID={testId(GAME_ID, 'problem-text')} accessible>
        <Text style={[styles.operand, { color: p.stageInk }]} testID={testId(GAME_ID, 'problem-left')}>
          {problem.left}
        </Text>
        <Text style={[styles.operator, { color: p.stageMuted }]}>
          {problem.operator}
        </Text>
        <Text style={[styles.operand, { color: p.stageInk }]} testID={testId(GAME_ID, 'problem-right')}>
          {problem.right}
        </Text>
        {problem.secondOperator !== undefined ? (
          <>
            <Text
              style={[styles.operator, { color: p.stageMuted }]}
              testID={testId(GAME_ID, 'problem-second-op')}>
              {problem.secondOperator}
            </Text>
            <Text
              style={[styles.operand, { color: p.stageInk }]}
              testID={testId(GAME_ID, 'problem-second-operand')}>
              {problem.secondOperand}
            </Text>
          </>
        ) : null}
        <Text style={[styles.operator, { color: p.brass }]}>=</Text>
        <Animated.View
          style={[
            styles.answerSlot,
            {
              backgroundColor: hasInput ? phosphorFill : p.stageRaised,
              borderColor: hasInput ? p.phosphor : p.stageBorder,
              transform: [{ scale: popScale }],
            },
          ]}>
          <Text
            style={[
              styles.answerText,
              { color: hasInput ? p.phosphor : p.stageMuted },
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
  housing: {
    alignSelf: 'stretch',
    borderRadius: Radii.large,
    borderWidth: 1.5,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.oneHalf,
    paddingBottom: Spacing.twoHalf,
    gap: Spacing.oneHalf,
  },
  plateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  plateLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.oneHalf,
  },
  led: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  plateLabel: {
    fontFamily: Fonts.mono,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.8,
  },
  plateCode: {
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '600',
    letterSpacing: 1.2,
  },
  divider: {
    height: 1,
    width: '100%',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.twoHalf,
    flexWrap: 'wrap',
    paddingVertical: Spacing.one,
  },
  operand: {
    fontFamily: Fonts.sans,
    fontSize: 40,
    lineHeight: 46,
    fontWeight: '800',
    letterSpacing: -1,
    fontVariant: ['tabular-nums'],
  },
  operator: {
    fontFamily: Fonts.mono,
    fontSize: 32,
    lineHeight: 38,
    fontWeight: '700',
  },
  answerSlot: {
    minWidth: 74,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    borderRadius: Radii.medium,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  answerText: {
    fontFamily: Fonts.mono,
    fontSize: 38,
    lineHeight: 44,
    fontWeight: '800',
    letterSpacing: -0.5,
    fontVariant: ['tabular-nums'],
  },
});
