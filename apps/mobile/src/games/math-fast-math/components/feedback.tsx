/**
 * FeedbackPanel — BRIO Celebratory Tactile Verdict Card for Fast Math.
 *
 * Renders snappy celebratory emerald (`#10B981`), punchy coral (`#FF4D6D`), or
 * warm sunburst amber (`#FF9500`) feedback pills with dual-coded vector glyph
 * badges, a clean JetBrainsMono equation strip, and an electric cobalt expected
 * answer chip, then advances to the next problem or results.
 */
import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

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

const ELECTRIC_COBALT = '#3B82F6';
const ELECTRIC_COBALT_DARK = '#60A5FA';

export function FeedbackPanel({
  outcome,
  problem,
  enteredAnswer,
  isLastProblem,
  onNext,
}: FeedbackPanelProps) {
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const enterScale = useRef(new Animated.Value(reducedMotion ? 1 : 0.92)).current;
  const enterOpacity = useRef(new Animated.Value(reducedMotion ? 1 : 0)).current;
  const shakeX = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reducedMotion) {
      enterScale.setValue(1);
      enterOpacity.setValue(1);
      shakeX.setValue(0);
      return;
    }
    enterScale.setValue(outcome === 'correct' ? 0.9 : 0.95);
    enterOpacity.setValue(0);
    shakeX.setValue(0);

    const animations: Animated.CompositeAnimation[] = [
      Animated.spring(enterScale, {
        toValue: 1,
        friction: outcome === 'correct' ? 5.5 : 6.5,
        tension: 260,
        useNativeDriver: true,
      }),
      Animated.timing(enterOpacity, {
        toValue: 1,
        duration: 140,
        useNativeDriver: true,
      }),
    ];

    if (outcome === 'incorrect') {
      animations.push(
        Animated.sequence([
          Animated.timing(shakeX, { toValue: -6, duration: 38, useNativeDriver: true }),
          Animated.timing(shakeX, { toValue: 6, duration: 38, useNativeDriver: true }),
          Animated.timing(shakeX, { toValue: -3.5, duration: 34, useNativeDriver: true }),
          Animated.timing(shakeX, { toValue: 3.5, duration: 34, useNativeDriver: true }),
          Animated.timing(shakeX, { toValue: 0, duration: 30, useNativeDriver: true }),
        ]),
      );
    }

    const anim = Animated.parallel(animations);
    anim.start();
    return () => {
      anim.stop();
    };
  }, [outcome, problem.left, problem.right, reducedMotion, enterScale, enterOpacity, shakeX]);

  // Verdicts change fill, lip, AND icon/shape, never colour alone.
  const verdict =
    outcome === 'correct'
      ? {
          title: 'Correct!',
          icon: 'check' as const,
          accent: '#10B981',
          lip: '#047857',
          soft: t.mintSoft,
          borderTint: hexAlpha('#10B981', t.dark ? 0.52 : 0.4),
          glyphColor: '#FFFFFF',
          pillInk: '#FFFFFF',
          testID: 'feedback-correct',
        }
      : outcome === 'incorrect'
        ? {
            title: 'Not quite',
            icon: 'close' as const,
            accent: '#FF4D6D',
            lip: '#C9184A',
            soft: t.coralSoft,
            borderTint: hexAlpha('#FF4D6D', t.dark ? 0.52 : 0.4),
            glyphColor: '#FFFFFF',
            pillInk: '#FFFFFF',
            testID: 'feedback-incorrect',
          }
        : {
            title: "Time's up",
            icon: 'time' as const,
            accent: t.amber,
            lip: t.amberLip,
            soft: t.amberSoft,
            borderTint: hexAlpha(t.amber, t.dark ? 0.52 : 0.42),
            glyphColor: t.dark ? '#1C1404' : '#FFFFFF',
            pillInk: t.dark ? '#1C1404' : '#FFFFFF',
            testID: 'feedback-timeout',
          };

  const cobalt = t.dark ? ELECTRIC_COBALT_DARK : ELECTRIC_COBALT;
  const expected =
    outcome === 'correct' ? null : `The answer was ${problem.answer}`;

  return (
    <Animated.View
      style={[
        styles.card,
        {
          backgroundColor: t.surface,
          borderColor: verdict.borderTint,
          borderBottomColor: t.dark ? verdict.lip : verdict.borderTint,
          opacity: enterOpacity,
          transform: [{ translateX: shakeX }, { scale: enterScale }],
        },
      ]}
      testID={testId(GAME_ID, 'feedback')}>
      {/* Snappy celebratory 3D feedback pill header */}
      <View style={[styles.verdictStage, { backgroundColor: verdict.soft }]}>
        <View
          style={[
            styles.verdictPill,
            {
              backgroundColor: verdict.accent,
              borderBottomColor: verdict.lip,
            },
          ]}>
          <View
            style={styles.pillSpecular}
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
          />
          <View
            style={styles.badge}
            importantForAccessibility="no-hide-descendants">
            <AppIcon
              name={verdict.icon}
              size={18}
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
    borderRadius: 26,
    borderWidth: 1.5,
    borderBottomWidth: 5,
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
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 10,
    paddingRight: 18,
    paddingVertical: 8,
    borderRadius: Radii.pill,
    borderBottomWidth: 3.5,
    overflow: 'hidden',
  },
  pillSpecular: {
    position: 'absolute',
    top: 2,
    left: 16,
    right: 16,
    height: 2,
    borderRadius: 99,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
  },
  badge: {
    width: 28,
    height: 28,
    borderRadius: Radii.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  verdictTitle: {
    fontFamily: BrioFonts.display,
    fontSize: 19,
    lineHeight: 23,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  equationStrip: {
    marginHorizontal: Spacing.three,
    borderRadius: 18,
    borderWidth: 1.5,
    paddingHorizontal: Spacing.three,
    paddingVertical: 14,
    alignItems: 'center',
    gap: 8,
  },
  equationText: {
    fontFamily: BrioFonts.mono,
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '800',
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
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '700',
  },
  actionRow: {
    paddingHorizontal: Spacing.three,
    alignItems: 'center',
  },
});
