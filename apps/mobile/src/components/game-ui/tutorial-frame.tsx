/**
 * TutorialFrame — Calm Elevate-style interactive tutorial stage.
 *
 * Clean 1px hairline card (`t.surface`, `t.border`) with a restrained neutral
 * header bar, crisp Skip pill, focused interactive stage, and a calm sage /
 * crimson inline feedback banner. Preserves all props and testIDs.
 */
import { AlertCircle, ArrowRight, Check, Sparkles } from 'lucide-react-native';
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
import { TactileButton } from '@/brio/components';
import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
import { Spacing } from '@/constants/theme';
import { testId } from '@/sdk';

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
   * interactive tutorial body in high-contrast emerald (`correct`) or coral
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
  const t = useBrioTheme();
  const { height } = useWindowDimensions();
  const isCorrect = feedback?.status === 'correct';
  const feedbackAccent = isCorrect ? t.mint : t.coral;
  const feedbackBg = isCorrect ? t.mintSoft : t.coralSoft;
  const feedbackText = isCorrect ? t.mintText : t.coralText;

  return (
    <View
      testID={testId(gameId, 'tutorial')}
      style={[
        styles.sheet,
        {
          backgroundColor: t.surface,
          borderColor: t.border,
        },
      ]}>
      <View
        style={[
          styles.headerBar,
          {
            backgroundColor: t.surfaceAlt,
            borderBottomColor: t.border,
          },
        ]}>
        <View style={styles.headerLeading}>
          <View
            accessibilityElementsHidden
            importantForAccessibility="no"
            style={[
              styles.headerIconChip,
              {
                backgroundColor: t.primarySoft,
              },
            ]}>
            <Sparkles size={14} color={t.primary} strokeWidth={2.2} />
          </View>
          <Text
            style={[
              styles.headerTitle,
              { color: t.ink, fontFamily: BrioFonts.display },
            ]}>
            Guided practice
          </Text>
        </View>

        {onSkip ? (
          <Pressable
            onPress={onSkip}
            accessibilityRole="button"
            accessibilityLabel={skipLabel}
            testID={testId(gameId, 'tutorial-skip')}
            style={({ pressed }) => [
              styles.skipButton,
              {
                backgroundColor: pressed ? t.track : t.surface,
                borderColor: t.border,
              },
            ]}>
            <Text
              style={[
                styles.skipLabel,
                { color: t.inkSecondary, fontFamily: BrioFonts.display },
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
              backgroundColor: feedbackBg,
              borderTopColor: hexAlpha(feedbackAccent, t.dark ? 0.42 : 0.32),
            },
          ]}>
          <View style={styles.feedbackHeader}>
            <View
              accessibilityElementsHidden
              importantForAccessibility="no"
              style={[
                styles.feedbackBadge,
                {
                  backgroundColor: feedbackAccent,
                },
              ]}>
              {isCorrect ? (
                <Check size={14} color="#FFFFFF" strokeWidth={2.8} />
              ) : (
                <AlertCircle size={14} color="#FFFFFF" strokeWidth={2.4} />
              )}
            </View>
            <Text
              testID={testId(gameId, 'tutorial-feedback-message')}
              accessibilityLabel={`${isCorrect ? 'Correct' : 'Try again'}. ${feedback.message}`}
              style={[
                styles.feedbackMessage,
                {
                  color: feedbackText,
                  fontFamily: BrioFonts.sans,
                },
              ]}>
              {feedback.message}
            </Text>
          </View>
          {feedback.actionLabel && feedback.onAction ? (
            <TactileButton
              label={feedback.actionLabel}
              onPress={feedback.onAction}
              tone={isCorrect ? 'mint' : 'coral'}
              rightIcon={
                isCorrect ? (
                  <ArrowRight size={17} color="#FFFFFF" strokeWidth={2.5} />
                ) : undefined
              }
              testID={testId(gameId, 'tutorial-feedback-action')}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  headerLeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexShrink: 1,
  },
  headerIconChip: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  skipButton: {
    minHeight: MIN_TOUCH_TARGET - 8,
    minWidth: MIN_TOUCH_TARGET,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    borderWidth: 1,
  },
  skipLabel: {
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: -0.1,
  },
  body: {
    padding: 20,
    gap: Spacing.three,
  },
  feedbackDrawer: {
    borderTopWidth: 1,
    paddingHorizontal: 18,
    paddingVertical: 16,
    gap: 14,
  },
  feedbackHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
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
    fontSize: 14.5,
    lineHeight: 21,
    fontWeight: '600',
  },
});
