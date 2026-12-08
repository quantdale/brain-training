/**
 * Comparison — direct-tap Left/Right split-card duel (+ centered `=` pill on
 * tie-capable rounds) for Quick Compare.
 *
 * The player taps the winning side directly (index 0 = Left card, index 1 =
 * Right card, index 2 = centered `=` pill on tie-capable rounds) instead of
 * hunting a separate option-button row. Both `onPressIn` (finger-down timing)
 * and `onPress` (screen-reader / keyboard / test fallback) are supported and
 * deduplicated per round so a single physical tap never double-fires.
 *
 * Feedback language: the question and both stimulus cards stay mounted during
 * the brief feedback pulse; highlights derive strictly from `lastVerdict`
 * (never tap optimism), combining soft fill, strong border, ✓/✕ glyph badge,
 * and verdict-prefixed `accessibilityLabel`.
 */
import { useEffect, useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { ThemedText } from '@/components/themed-text';
import { AppIcon, type AppIconName } from '@/components/ui/app-icon';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { testId } from '@/sdk';

import { GAME_ID } from '../types';
import type { CompareVerdict, QuickCompareRound } from '../types';

export interface ComparisonProps {
  readonly round: QuickCompareRound;
  readonly selectedIndex: number | null;
  readonly lastVerdict: CompareVerdict | null;
  readonly disabled: boolean;
  readonly onSelect: (index: number) => void;
  readonly testID: string;
}

type CardHighlight = 'correct' | 'wrong' | null;

export function Comparison({
  round,
  selectedIndex,
  lastVerdict,
  disabled,
  onSelect,
  testID,
}: ComparisonProps) {
  const theme = useTheme();
  const pressInHandledRef = useRef(false);

  // Reset the pressIn dedupe flag whenever a new round mounts or re-enables.
  useEffect(() => {
    pressInHandledRef.current = false;
  }, [round, disabled]);

  const handlePressIn = (index: number) => {
    if (disabled) return;
    pressInHandledRef.current = true;
    onSelect(index);
  };

  const handlePress = (index: number) => {
    if (disabled) return;
    if (pressInHandledRef.current) {
      pressInHandledRef.current = false;
      return;
    }
    onSelect(index);
  };

  /** Resolved-round highlight for `index`; null while the round is open. */
  const highlightFor = (index: number): CardHighlight => {
    if (lastVerdict === null) {
      return null;
    }
    if (index === round.correctIndex) {
      return 'correct';
    }
    return lastVerdict === 'incorrect' && index === selectedIndex ? 'wrong' : null;
  };

  const cardTokens = (highlight: CardHighlight) => {
    const backgroundColor =
      highlight === 'correct'
        ? theme.successSoft
        : highlight === 'wrong'
          ? theme.dangerSoft
          : theme.surface;
    const borderColor =
      highlight === 'correct'
        ? theme.success
        : highlight === 'wrong'
          ? theme.danger
          : theme.borderStrong;
    const valueColor =
      highlight === 'correct'
        ? theme.successSoftText
        : highlight === 'wrong'
          ? theme.dangerSoftText
          : theme.text;
    const badgeIcon: AppIconName | null =
      highlight === 'correct' ? 'check' : highlight === 'wrong' ? 'close' : null;
    const badgeFill =
      highlight === 'correct' ? theme.success : highlight === 'wrong' ? theme.danger : null;
    const badgeOn =
      highlight === 'correct' ? theme.successOn : highlight === 'wrong' ? theme.dangerOn : null;
    return { backgroundColor, borderColor, valueColor, badgeIcon, badgeFill, badgeOn };
  };

  const labelWithVerdict = (base: string, highlight: CardHighlight) =>
    highlight === 'correct'
      ? `Correct: ${base}`
      : highlight === 'wrong'
        ? `Wrong pick: ${base}`
        : base;

  const leftHighlight = highlightFor(0);
  const rightHighlight = highlightFor(1);
  const tieHighlight = round.hasTieOption ? highlightFor(2) : null;

  const leftTokens = cardTokens(leftHighlight);
  const rightTokens = cardTokens(rightHighlight);
  const tieTokens = cardTokens(tieHighlight);

  return (
    <View style={styles.container} testID={testID}>
      <ThemedText
        type="headline"
        themeColor="text"
        style={styles.question}
        testID={`${testID}-question`}>
        {round.question}
      </ThemedText>

      <View style={styles.duelRow} testID={`${testID}-cards`} accessible={false}>
        <Pressable
          testID={testId(GAME_ID, 'option', '0')}
          accessibilityRole="button"
          accessibilityLabel={labelWithVerdict(`Left: ${round.left.display}`, leftHighlight)}
          accessibilityState={{ disabled, selected: leftHighlight === 'correct' }}
          disabled={disabled}
          onPressIn={() => handlePressIn(0)}
          onPress={() => handlePress(0)}
          style={({ pressed }) => [
            styles.duelCard,
            {
              backgroundColor: leftTokens.backgroundColor,
              borderColor: leftTokens.borderColor,
              borderWidth: leftHighlight !== null ? 3 : 2,
              opacity: pressed || (disabled && leftHighlight !== 'correct') ? 0.65 : 1,
            },
          ]}>
          <ThemedText type="small" themeColor="textSecondary">
            Left
          </ThemedText>
          <ThemedText
            type="title"
            style={[styles.cardValue, { color: leftTokens.valueColor }]}
            testID={`${testID}-left-value`}>
            {round.left.display}
          </ThemedText>
          {leftTokens.badgeIcon !== null &&
          leftTokens.badgeFill !== null &&
          leftTokens.badgeOn !== null ? (
            <View
              testID={`${testId(GAME_ID, 'option', '0')}.verdict`}
              style={[styles.badge, { backgroundColor: leftTokens.badgeFill }]}
              importantForAccessibility="no-hide-descendants">
              <AppIcon
                name={leftTokens.badgeIcon}
                size={16}
                color={leftTokens.badgeOn}
                testID={`status-icon-${leftTokens.badgeIcon}`}
              />
            </View>
          ) : null}
        </Pressable>

        {round.hasTieOption ? (
          <Pressable
            testID={testId(GAME_ID, 'option', '2')}
            accessibilityRole="button"
            accessibilityLabel={labelWithVerdict('Equal', tieHighlight)}
            accessibilityState={{ disabled, selected: tieHighlight === 'correct' }}
            disabled={disabled}
            onPressIn={() => handlePressIn(2)}
            onPress={() => handlePress(2)}
            style={({ pressed }) => [
              styles.tiePill,
              {
                backgroundColor: tieTokens.backgroundColor,
                borderColor: tieTokens.borderColor,
                borderWidth: tieHighlight !== null ? 3 : 2,
                opacity: pressed || (disabled && tieHighlight !== 'correct') ? 0.65 : 1,
              },
            ]}>
            <ThemedText type="title" style={{ color: tieTokens.valueColor }}>
              =
            </ThemedText>
            {tieTokens.badgeIcon !== null &&
            tieTokens.badgeFill !== null &&
            tieTokens.badgeOn !== null ? (
              <View
                testID={`${testId(GAME_ID, 'option', '2')}.verdict`}
                style={[styles.tieBadge, { backgroundColor: tieTokens.badgeFill }]}
                importantForAccessibility="no-hide-descendants">
                <AppIcon
                  name={tieTokens.badgeIcon}
                  size={14}
                  color={tieTokens.badgeOn}
                  testID={`status-icon-${tieTokens.badgeIcon}`}
                />
              </View>
            ) : null}
          </Pressable>
        ) : null}

        <Pressable
          testID={testId(GAME_ID, 'option', '1')}
          accessibilityRole="button"
          accessibilityLabel={labelWithVerdict(`Right: ${round.right.display}`, rightHighlight)}
          accessibilityState={{ disabled, selected: rightHighlight === 'correct' }}
          disabled={disabled}
          onPressIn={() => handlePressIn(1)}
          onPress={() => handlePress(1)}
          style={({ pressed }) => [
            styles.duelCard,
            {
              backgroundColor: rightTokens.backgroundColor,
              borderColor: rightTokens.borderColor,
              borderWidth: rightHighlight !== null ? 3 : 2,
              opacity: pressed || (disabled && rightHighlight !== 'correct') ? 0.65 : 1,
            },
          ]}>
          <ThemedText type="small" themeColor="textSecondary">
            Right
          </ThemedText>
          <ThemedText
            type="title"
            style={[styles.cardValue, { color: rightTokens.valueColor }]}
            testID={`${testID}-right-value`}>
            {round.right.display}
          </ThemedText>
          {rightTokens.badgeIcon !== null &&
          rightTokens.badgeFill !== null &&
          rightTokens.badgeOn !== null ? (
            <View
              testID={`${testId(GAME_ID, 'option', '1')}.verdict`}
              style={[styles.badge, { backgroundColor: rightTokens.badgeFill }]}
              importantForAccessibility="no-hide-descendants">
              <AppIcon
                name={rightTokens.badgeIcon}
                size={16}
                color={rightTokens.badgeOn}
                testID={`status-icon-${rightTokens.badgeIcon}`}
              />
            </View>
          ) : null}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.three,
  },
  question: {
    textAlign: 'center',
  },
  duelRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: Spacing.two,
    justifyContent: 'center',
  },
  duelCard: {
    flex: 1,
    minHeight: 164,
    gap: Spacing.two,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.four,
    paddingHorizontal: Spacing.two,
    borderRadius: Radii.large,
  },
  cardValue: {
    textAlign: 'center',
  },
  tiePill: {
    alignSelf: 'center',
    width: 56,
    minWidth: MIN_TOUCH_TARGET,
    minHeight: 56,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: Spacing.two,
    right: Spacing.two,
    width: Spacing.four,
    height: Spacing.four,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tieBadge: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 22,
    height: 22,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
