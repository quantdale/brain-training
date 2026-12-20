/**
 * FeedbackPanel — Calm Elevate Verdict Card for Fast Math.
 *
 * Renders muted sage (`#2E7D5B`), muted crimson (`#C43E4B`), or muted amber
 * feedback pills with dual-coded vector glyph badges, a crisp 1px hairline
 * JetBrainsMono equation strip, and a steel-cobalt expected answer chip.
 */
import { useEffect, useState } from 'react';
import { Animated, Platform, StyleSheet, Text, View } from 'react-native';

import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
import { usePrefersReducedMotion } from '@/components/game-ui';
import { AppIcon } from '@/components/ui/app-icon';
import { Radii, Spacing } from '@/constants/theme';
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

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const STEEL_COBALT = '#3562AD';
const STEEL_COBALT_DARK = '#6D9AE0';

export function FeedbackPanel({
  outcome,
  problem,
  enteredAnswer,
  isLastProblem,
  onNext,
}: FeedbackPanelProps) {
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [enterScale] = useState(() => new Animated.Value(reducedMotion ? 1 : 0.96));
  const [enterOpacity] = useState(() => new Animated.Value(reducedMotion ? 1 : 0));
  const [shakeX] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (reducedMotion) {
      enterScale.setValue(1);
      enterOpacity.setValue(1);
      shakeX.setValue(0);
      return;
    }
    enterScale.setValue(0.96);
    enterOpacity.setValue(0);
    shakeX.setValue(0);

    const animations: Animated.CompositeAnimation[] = [
      Animated.spring(enterScale, {
        toValue: 1,
        friction: 6.5,
        tension: 260,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(enterOpacity, {
        toValue: 1,
        duration: 140,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ];

    if (outcome === 'incorrect') {
      animations.push(
        Animated.sequence([
          Animated.timing(shakeX, { toValue: -5, duration: 36, useNativeDriver: USE_NATIVE_DRIVER }),
          Animated.timing(shakeX, { toValue: 5, duration: 36, useNativeDriver: USE_NATIVE_DRIVER }),
          Animated.timing(shakeX, { toValue: -3, duration: 32, useNativeDriver: USE_NATIVE_DRIVER }),
          Animated.timing(shakeX, { toValue: 3, duration: 32, useNativeDriver: USE_NATIVE_DRIVER }),
          Animated.timing(shakeX, { toValue: 0, duration: 30, useNativeDriver: USE_NATIVE_DRIVER }),
        ]),
      );
    }

    const anim = Animated.parallel(animations);
    anim.start();
    return () => {
      anim.stop();
    };
  }, [outcome, problem.left, problem.right, reducedMotion, enterScale, enterOpacity, shakeX]);

  // Verdicts change fill AND icon/shape, never colour alone.
  const verdict =
    outcome === 'correct'
      ? {
          title: 'Correct!',
          icon: 'check' as const,
          accent: t.mint,
          soft: t.mintSoft,
          borderTint: hexAlpha(t.mint, t.dark ? 0.42 : 0.28),
          glyphColor: '#FFFFFF',
          pillInk: '#FFFFFF',
          testID: 'feedback-correct',
        }
      : outcome === 'incorrect'
        ? {
            title: 'Not quite',
            icon: 'close' as const,
            accent: t.coral,
            soft: t.coralSoft,
            borderTint: hexAlpha(t.coral, t.dark ? 0.42 : 0.28),
            glyphColor: '#FFFFFF',
            pillInk: '#FFFFFF',
            testID: 'feedback-incorrect',
          }
        : {
            title: "Time's up",
            icon: 'time' as const,
            accent: t.amber,
            soft: t.amberSoft,
            borderTint: hexAlpha(t.amber, t.dark ? 0.42 : 0.3),
            glyphColor: '#FFFFFF',
            pillInk: '#FFFFFF',
            testID: 'feedback-timeout',
          };

  const cobalt = t.dark ? STEEL_COBALT_DARK : STEEL_COBALT;
  const expected =
    outcome === 'correct' ? null : `The answer was ${problem.answer}`;

  return (
    <Animated.View
      style={[
        styles.card,
        {
          backgroundColor: t.surface,
          borderColor: verdict.borderTint,
          opacity: enterOpacity,
          transform: [{ translateX: shakeX }, { scale: enterScale }],
        },
      ]}
      testID={testId(GAME_ID, 'feedback')}>
      {/* Calm verdict pill header */}
      <View style={[styles.verdictStage, { backgroundColor: verdict.soft }]}>
        <View
          style={[
            styles.verdictPill,
            { backgroundColor: verdict.accent },
          ]}>
          <View
            style={styles.badge}
            importantForAccessibility="no-hide-descendants">
            <AppIcon
              name={verdict.icon}
              size={16}
              color={verdict.glyphColor}
              testID={`status-icon-${verdict.icon}`}
            />
          </View>
          <Text
            style={[styles.verdictTitle, { color: verdict.pillInk }]}
            testID={testId(GAME_ID, verdict.testID)}>
            {verdict.title}
          </Text>
        </View>
      </View>

      {/* Clean tabular JetBrainsMono equation summary strip */}
      <View
        style={[
          styles.equationStrip,
          { backgroundColor: t.surfaceAlt, borderColor: t.border },
        ]}>
        <Text
          style={[styles.equationText, { color: t.ink }]}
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
          <View
            style={[
              styles.expectedPill,
              {
                backgroundColor: t.domains.math.soft,
                borderColor: t.domains.math.softBorder,
              },
            ]}>
            <Text
              style={[styles.expectedText, { color: cobalt }]}
              testID={testId(GAME_ID, 'feedback-expected-answer')}>
              {expected}
            </Text>
          </View>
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
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
    gap: Spacing.twoHalf,
    paddingBottom: Spacing.three,
  },
  verdictStage: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.three,
    paddingVertical: 14,
  },
  verdictPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 8,
    paddingRight: 16,
    paddingVertical: 7,
    borderRadius: Radii.pill,
  },
  badge: {
    width: 26,
    height: 26,
    borderRadius: Radii.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  verdictTitle: {
    fontFamily: BrioFonts.display,
    fontSize: 17,
    lineHeight: 21,
    fontWeight: '700',
    letterSpacing: -0.15,
  },
  equationStrip: {
    marginHorizontal: Spacing.three,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: Spacing.three,
    paddingVertical: 14,
    alignItems: 'center',
    gap: 8,
  },
  equationText: {
    fontFamily: BrioFonts.mono,
    fontSize: 23,
    lineHeight: 29,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  expectedPill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: Radii.pill,
    borderWidth: 1,
  },
  expectedText: {
    fontFamily: BrioFonts.sans,
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '600',
  },
  actionRow: {
    paddingHorizontal: Spacing.three,
    alignItems: 'center',
  },
});
