/**
 * TutorialFrame — CORTEX architectural tutorial step wrapper.
 *
 * Brilliant.org-inspired interactive frame with a bold top accent bar,
 * monospaced GUIDED PRACTICE header, spacious body, and a high-contrast
 * emerald/amber inline feedback drawer. Preserves all props and testIDs.
 */
import { AlertCircle, Check } from 'lucide-react-native';
import type { PropsWithChildren } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { Spacing } from '@/constants/theme';
import { MonoLabel } from '@/reboot/primitives';
import { useCortexTheme } from '@/reboot/theme';
import { testId } from '@/sdk';
import { Fonts } from '@/theme/tokens';
import { GameButton } from './game-button';

/** Inline Brilliant-style feedback drawer model for interactive tutorials. */
export interface TutorialFeedback {
  readonly status: 'correct' | 'wrong';
  readonly message: string;
  /** Optional primary action label inside the feedback drawer (e.g. "Start Playing"). */
  readonly actionLabel?: string;
  /** Optional handler invoked when the feedback drawer action button is pressed. */
  readonly onAction?: () => void;
}

export interface TutorialFrameProps extends PropsWithChildren {
  gameId: string;
  /** Long interactive steps need a bounded viewport rather than clipped choices. */
  scrollable?: boolean;
  /**
   * Optional Brilliant-style inline feedback drawer rendered below the
   * interactive tutorial body in high-contrast emerald (`correct`) or amber
   * (`wrong`) surface.
   */
  feedback?: TutorialFeedback | null;
  /**
   * Optional instant bypass handler (experienced players & QA). When provided,
   * renders an accessible Skip control at the top right of the frame.
   */
  onSkip?: () => void;
  /** Label for the optional Skip control; defaults to `'Skip'`. */
  skipLabel?: string;
}

export function TutorialFrame({
  gameId,
  children,
  scrollable = false,
  feedback = null,
  onSkip,
  skipLabel = 'Skip',
}: TutorialFrameProps) {
  const p = useCortexTheme();
  const { height } = useWindowDimensions();
  const isCorrect = feedback?.status === 'correct';
  const accentBarColor = p.dark ? p.phosphor : p.ctaBg;

  return (
    <View
      testID={testId(gameId, 'tutorial')}
      style={[
        styles.card,
        {
          backgroundColor: p.vellum,
          borderColor: p.rule,
        },
      ]}>
      <View style={[styles.rail, { backgroundColor: accentBarColor }]} />

      <View
        style={[
          styles.headerBar,
          { borderBottomColor: p.rule },
        ]}>
        <MonoLabel color={p.muted} size={10}>
          GUIDED PRACTICE
        </MonoLabel>
        {onSkip ? (
          <Pressable
            onPress={onSkip}
            accessibilityRole="button"
            accessibilityLabel={skipLabel}
            testID={testId(gameId, 'tutorial-skip')}
            style={({ pressed }) => [
              styles.skipButton,
              {
                backgroundColor: pressed ? p.field : 'transparent',
                borderColor: p.rule,
              },
            ]}>
            <Text
              style={[
                styles.skipLabel,
                { color: p.inkSecondary, fontFamily: Fonts.mono },
              ]}>
              {skipLabel}
            </Text>
          </Pressable>
        ) : null}
      </View>

      {scrollable ? (
        <ScrollView
          testID={testId(gameId, 'tutorial-scroll')}
          style={{ height: Math.min(600, Math.max(120, height - 112)) }}
          nestedScrollEnabled
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      ) : (
        <View style={styles.body}>{children}</View>
      )}

      {feedback ? (
        <View
          testID={testId(gameId, 'tutorial-feedback')}
          accessibilityLiveRegion="polite"
          style={[
            styles.feedbackDrawer,
            {
              backgroundColor: isCorrect ? p.emeraldSoft : p.brassSoft,
              borderTopColor: isCorrect ? p.emerald : p.brass,
            },
          ]}>
          <View style={styles.feedbackHeader}>
            <View
              accessibilityElementsHidden
              importantForAccessibility="no"
              style={[
                styles.feedbackBadge,
                { backgroundColor: isCorrect ? p.emerald : p.brass },
              ]}>
              {isCorrect ? (
                <Check size={14} color="#FFFFFF" strokeWidth={3} />
              ) : (
                <AlertCircle size={14} color="#FFFFFF" strokeWidth={2.6} />
              )}
            </View>
            <Text
              testID={testId(gameId, 'tutorial-feedback-message')}
              accessibilityLabel={`${isCorrect ? 'Correct' : 'Try again'}. ${feedback.message}`}
              style={[
                styles.feedbackMessage,
                {
                  color: isCorrect ? p.emerald : p.brassInk,
                  fontFamily: Fonts.sans,
                },
              ]}>
              {feedback.message}
            </Text>
          </View>
          {feedback.actionLabel && feedback.onAction ? (
            <View style={styles.feedbackActionRow}>
              <GameButton
                label={feedback.actionLabel}
                onPress={feedback.onAction}
                variant={isCorrect ? 'primary' : 'secondary'}
                testID={testId(gameId, 'tutorial-feedback-action')}
              />
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 18,
    borderWidth: 1.5,
    overflow: 'hidden',
  },
  rail: {
    height: 5,
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  skipButton: {
    minHeight: MIN_TOUCH_TARGET - 8,
    minWidth: MIN_TOUCH_TARGET,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    borderWidth: 1,
  },
  skipLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  body: {
    padding: 22,
    gap: Spacing.three,
  },
  feedbackDrawer: {
    borderTopWidth: 2,
    paddingHorizontal: 20,
    paddingVertical: 16,
    gap: 14,
  },
  feedbackHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  feedbackBadge: {
    width: 26,
    height: 26,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedbackMessage: {
    flex: 1,
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
  },
  feedbackActionRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
});
