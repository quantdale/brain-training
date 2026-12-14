/**
 * TutorialFrame — PRISM spacious Brilliant-style guided tutorial sheet.
 *
 * Pure obsidian / alabaster gallery sheet with an Instrument Serif title,
 * whisper-quiet skip pill, clean interactive stage, and a tactile emerald/amber
 * inline feedback drawer with LuminousButton actions. Preserves all props and
 * testIDs.
 */
import { AlertCircle, ArrowRight, Check } from 'lucide-react-native';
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
import { LuminousButton, SerifHeading } from '@/prism/primitives';
import { PrismFonts, hexAlpha, usePrismTheme } from '@/prism/theme';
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
  const p = usePrismTheme();
  const { height } = useWindowDimensions();
  const isCorrect = feedback?.status === 'correct';
  const feedbackAccent = isCorrect ? p.emerald : p.amber;
  const feedbackBg = isCorrect ? p.emeraldSoft : p.amberSoft;

  return (
    <View
      testID={testId(gameId, 'tutorial')}
      style={[
        styles.sheet,
        {
          backgroundColor: p.surface,
          borderColor: p.hairline,
        },
      ]}>
      <View
        style={[
          styles.headerBar,
          { borderBottomColor: p.hairline },
        ]}>
        <SerifHeading size={24} color={p.ink}>
          Guided practice
        </SerifHeading>
        {onSkip ? (
          <Pressable
            onPress={onSkip}
            accessibilityRole="button"
            accessibilityLabel={skipLabel}
            testID={testId(gameId, 'tutorial-skip')}
            style={({ pressed }) => [
              styles.skipButton,
              {
                backgroundColor: pressed
                  ? p.surfaceRaised
                  : p.dark
                    ? 'rgba(255, 255, 255, 0.06)'
                    : 'rgba(12, 13, 17, 0.05)',
                borderColor: p.hairline,
              },
            ]}>
            <Text
              style={[
                styles.skipLabel,
                { color: p.inkSecondary, fontFamily: PrismFonts.sans },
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
              borderTopColor: hexAlpha(feedbackAccent, 0.3),
            },
          ]}>
          <View style={styles.feedbackHeader}>
            <View
              accessibilityElementsHidden
              importantForAccessibility="no"
              style={[
                styles.feedbackBadge,
                { backgroundColor: feedbackAccent },
              ]}>
              {isCorrect ? (
                <Check size={14} color="#050608" strokeWidth={3} />
              ) : (
                <AlertCircle size={14} color="#050608" strokeWidth={2.6} />
              )}
            </View>
            <Text
              testID={testId(gameId, 'tutorial-feedback-message')}
              accessibilityLabel={`${isCorrect ? 'Correct' : 'Try again'}. ${feedback.message}`}
              style={[
                styles.feedbackMessage,
                {
                  color: p.ink,
                  fontFamily: PrismFonts.sans,
                },
              ]}>
              {feedback.message}
            </Text>
          </View>
          {feedback.actionLabel && feedback.onAction ? (
            <LuminousButton
              label={feedback.actionLabel}
              onPress={feedback.onAction}
              variant={isCorrect ? 'luminous' : 'glass'}
              trailing={
                isCorrect ? (
                  <ArrowRight size={17} color={p.ctaInk} strokeWidth={2.2} />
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
    borderRadius: 28,
    borderWidth: 1,
    overflow: 'hidden',
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 22,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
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
    padding: 24,
    gap: Spacing.three,
  },
  feedbackDrawer: {
    borderTopWidth: 1,
    paddingHorizontal: 22,
    paddingVertical: 18,
    gap: 16,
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
    lineHeight: 22,
    fontWeight: '600',
  },
});
