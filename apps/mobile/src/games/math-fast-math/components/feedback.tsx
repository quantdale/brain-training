/**
 * FeedbackPanel — PRISM Optical Verdict Card shown after each Fast Math answer.
 *
 * Uses emerald hit / coral miss / amber timeout emphasis with dual-coded vector
 * glyph badges, a crisp centered equation strip, and cobalt expected-answer
 * highlight, then advances to the next problem or results.
 */
import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { usePrefersReducedMotion } from '@/components/game-ui';
import { AppIcon } from '@/components/ui/app-icon';
import { Colors, Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { PRISM_DARK, PRISM_LIGHT, PrismFonts, hexAlpha } from '@/prism/theme';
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

const COBALT_DARK = '#60A5FA';
const COBALT_LIGHT = '#2563EB';

export function FeedbackPanel({
  outcome,
  problem,
  enteredAnswer,
  isLastProblem,
  onNext,
}: FeedbackPanelProps) {
  const theme = useTheme();
  const p = theme.background === Colors.dark.background ? PRISM_DARK : PRISM_LIGHT;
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
        tension: 240,
        useNativeDriver: true,
      }),
      Animated.timing(enterOpacity, {
        toValue: 1,
        duration: 150,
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
          icon: 'check' as const,
          accent: p.emerald,
          soft: p.emeraldSoft,
          glyphColor: p.dark ? '#041C14' : '#FFFFFF',
          testID: 'feedback-correct',
        }
      : outcome === 'incorrect'
        ? {
            title: 'Not quite',
            icon: 'close' as const,
            accent: p.coral,
            soft: p.coralSoft,
            glyphColor: '#FFFFFF',
            testID: 'feedback-incorrect',
          }
        : {
            title: "Time's up",
            icon: 'time' as const,
            accent: p.amber,
            soft: p.amberSoft,
            glyphColor: p.dark ? '#1C1404' : '#FFFFFF',
            testID: 'feedback-timeout',
          };

  const cobalt = p.dark ? COBALT_DARK : COBALT_LIGHT;
  const expected =
    outcome === 'correct' ? null : `The answer was ${problem.answer}`;

  return (
    <Animated.View
      style={[
        styles.card,
        {
          backgroundColor: p.surface,
          borderColor: hexAlpha(verdict.accent, p.dark ? 0.5 : 0.38),
          opacity: enterOpacity,
          transform: [{ scale: enterScale }],
        },
      ]}
      testID={testId(GAME_ID, 'feedback')}>
      {/* Top optical accent hairline */}
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[styles.topBar, { backgroundColor: verdict.accent }]}
      />

      {/* Verdict header */}
      <View style={[styles.verdictBar, { backgroundColor: verdict.soft }]}>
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

      {/* Clean equation summary strip */}
      <View
        style={[
          styles.equationStrip,
          { backgroundColor: p.surfaceRaised, borderColor: p.hairline },
        ]}>
        <Text
          style={[styles.equationText, { color: p.ink }]}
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
            style={[styles.expectedText, { color: cobalt }]}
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
    position: 'relative',
    alignSelf: 'stretch',
    borderRadius: 24,
    borderWidth: 1,
    overflow: 'hidden',
    gap: Spacing.twoHalf,
    paddingBottom: Spacing.three,
  },
  topBar: {
    height: 2,
    width: '100%',
  },
  verdictBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: Spacing.three,
    paddingVertical: 14,
  },
  badge: {
    width: 32,
    height: 32,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  verdictTitle: {
    fontFamily: PrismFonts.sans,
    fontSize: 20,
    lineHeight: 24,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  equationStrip: {
    marginHorizontal: Spacing.three,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: Spacing.three,
    paddingVertical: 14,
    alignItems: 'center',
    gap: 6,
  },
  equationText: {
    fontFamily: PrismFonts.mono,
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  expectedText: {
    fontFamily: PrismFonts.sans,
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '700',
  },
  actionRow: {
    paddingHorizontal: Spacing.three,
    alignItems: 'center',
  },
});
