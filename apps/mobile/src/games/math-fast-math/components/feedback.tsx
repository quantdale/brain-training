/**
 * FeedbackPanel — sleek high-contrast verdict bar shown after each Fast Math answer.
 *
 * Uses emerald hit / coral miss / brass timeout emphasis with dual-coded icon
 * badges and a recessed equation summary strip, then advances to the next
 * problem or results.
 */
import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { usePrefersReducedMotion } from '@/components/game-ui';
import { AppIcon } from '@/components/ui/app-icon';
import { Fonts, Radii, Spacing } from '@/constants/theme';
import { useCortexTheme } from '@/reboot/theme';
import { testId } from '@/sdk';

import { GAME_ID } from '../types';
import type { MathProblem, MathRoundOutcome } from '../types';
import { GameButton } from './button';

export interface FeedbackPanelProps {
  outcome: MathRoundOutcome;
  problem: MathProblem;
  /** The player's submitted digits (empty for a timeout with no input). */
  enteredAnswer: string;
  /** True when this was the last problem (button label + results route). */
  isLastProblem: boolean;
  onNext: () => void;
}

export function FeedbackPanel({
  outcome,
  problem,
  enteredAnswer,
  isLastProblem,
  onNext,
}: FeedbackPanelProps) {
  const p = useCortexTheme();
  const reducedMotion = usePrefersReducedMotion();
  const enterScale = useRef(new Animated.Value(reducedMotion ? 1 : 0.95)).current;
  const enterOpacity = useRef(new Animated.Value(reducedMotion ? 1 : 0)).current;

  useEffect(() => {
    if (reducedMotion) {
      enterScale.setValue(1);
      enterOpacity.setValue(1);
      return;
    }
    enterScale.setValue(0.95);
    enterOpacity.setValue(0);
    const anim = Animated.parallel([
      Animated.spring(enterScale, {
        toValue: 1,
        friction: 7,
        tension: 220,
        useNativeDriver: true,
      }),
      Animated.timing(enterOpacity, {
        toValue: 1,
        duration: 160,
        useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => {
      anim.stop();
    };
  }, [outcome, problem.left, problem.right, reducedMotion, enterScale, enterOpacity]);

  // Verdicts change fill AND icon/shape, never colour alone.
  const verdict =
    outcome === 'correct'
      ? {
          title: 'Correct!',
          code: 'HIT',
          icon: 'check' as const,
          accent: p.emerald,
          soft: p.emeraldSoft,
          glyphColor: p.dark ? '#062016' : '#FFFFFF',
          testID: 'feedback-correct',
        }
      : outcome === 'incorrect'
        ? {
            title: 'Not quite',
            code: 'MISS',
            icon: 'close' as const,
            accent: p.coral,
            soft: p.coralSoft,
            glyphColor: p.dark ? '#2B0908' : '#FFFFFF',
            testID: 'feedback-incorrect',
          }
        : {
            title: "Time's up",
            code: 'TIME',
            icon: 'time' as const,
            accent: p.brass,
            soft: p.brassSoft,
            glyphColor: p.dark ? '#241A04' : '#FFFFFF',
            testID: 'feedback-timeout',
          };

  const expected =
    outcome === 'correct' ? null : `The answer was ${problem.answer}`;

  return (
    <Animated.View
      style={[
        styles.card,
        {
          backgroundColor: p.vellum,
          borderColor: verdict.accent,
          opacity: enterOpacity,
          transform: [{ scale: enterScale }],
        },
      ]}
      testID={testId(GAME_ID, 'feedback')}>
      {/* High-contrast verdict header bar */}
      <View style={[styles.verdictBar, { backgroundColor: verdict.soft }]}>
        <View style={styles.verdictLeft}>
          <View
            style={[styles.badge, { backgroundColor: verdict.accent }]}
            importantForAccessibility="no-hide-descendants">
            <AppIcon
              name={verdict.icon}
              size={18}
              color={verdict.glyphColor}
              testID={`status-icon-${verdict.icon}`}
            />
          </View>
          <Text
            style={[styles.verdictTitle, { color: p.ink }]}
            testID={testId(GAME_ID, verdict.testID)}>
            {verdict.title}
          </Text>
        </View>
        <View style={[styles.codePill, { borderColor: verdict.accent }]}>
          <Text style={[styles.codeText, { color: verdict.accent }]}>
            {verdict.code}
          </Text>
        </View>
      </View>

      {/* Recessed equation readout */}
      <View
        style={[
          styles.equationStrip,
          { backgroundColor: p.stage, borderColor: p.stageBorder },
        ]}>
        <Text
          style={[styles.equationText, { color: p.stageInk }]}
          testID={testId(GAME_ID, 'feedback-problem')}>
          {problem.left} {problem.operator} {problem.right}
          {problem.secondOperator !== undefined
            ? ` ${problem.secondOperator} ${problem.secondOperand}`
            : ''}{' '}
          ={' '}
          {outcome === 'correct'
            ? String(problem.answer)
            : enteredAnswer.length > 0
              ? enteredAnswer
              : '—'}
        </Text>
        {expected !== null ? (
          <Text
            style={[styles.expectedText, { color: p.phosphor }]}
            testID={testId(GAME_ID, 'feedback-expected-answer')}>
            {expected}
          </Text>
        ) : null}
      </View>

      <View style={styles.actionRow}>
        <GameButton
          testID={testId(GAME_ID, 'next-problem')}
          label={isLastProblem ? 'See results' : 'Next problem'}
          onPress={onNext}
        />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    alignSelf: 'stretch',
    borderRadius: Radii.large,
    borderWidth: 2,
    overflow: 'hidden',
    gap: Spacing.twoHalf,
    paddingBottom: Spacing.three,
  },
  verdictBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.twoHalf,
  },
  verdictLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  badge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  verdictTitle: {
    fontFamily: Fonts.sans,
    fontSize: 20,
    lineHeight: 24,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  codePill: {
    borderWidth: 1.5,
    borderRadius: Radii.pill,
    paddingHorizontal: Spacing.two,
    paddingVertical: 2,
  },
  codeText: {
    fontFamily: Fonts.mono,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  equationStrip: {
    marginHorizontal: Spacing.three,
    borderRadius: Radii.medium,
    borderWidth: 1,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.twoHalf,
    alignItems: 'center',
    gap: Spacing.one,
  },
  equationText: {
    fontFamily: Fonts.mono,
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  expectedText: {
    fontFamily: Fonts.mono,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  actionRow: {
    paddingHorizontal: Spacing.three,
    alignItems: 'center',
  },
});
