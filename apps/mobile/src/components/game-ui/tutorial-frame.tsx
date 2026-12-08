/**
 * TutorialFrame — shared tutorial step wrapper (task 10.2).
 *
 * Games keep their own tutorial content/mechanics; this component just
 * provides the consistent shell so per-game copies do not each reinvent the
 * same surface + testID wrapper. Campaign 055 restyles it as a game reveal:
 * the panel radius drops to `Radii.medium` (shape role: overlay/sheet scale
 * without the giant-rounded-card feel) and a top accent rail marks the
 * surface as the game's own voice.
 */
import type { PropsWithChildren } from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';

import { testId } from '@/sdk';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { useTheme } from '@/hooks/use-theme';
import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { Radii, Spacing } from '@/constants/theme';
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
   * interactive tutorial body in Atelier emerald (`correct`) or amber (`wrong`)
   * soft surface.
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
  const theme = useTheme();
  const { height } = useWindowDimensions();
  const isCorrect = feedback?.status === 'correct';

  return (
    <ThemedView type="surface" style={styles.card} testID={testId(gameId, 'tutorial')}>
      <View style={[styles.rail, { backgroundColor: theme.accent }]} />
      {onSkip ? (
        <View style={styles.skipRow}>
          <Pressable
            onPress={onSkip}
            accessibilityRole="button"
            accessibilityLabel={skipLabel}
            testID={testId(gameId, 'tutorial-skip')}
            style={({ pressed }) => [styles.skipButton, pressed ? styles.skipButtonPressed : null]}
          >
            <ThemedText type="label" themeColor="textSecondary">
              {skipLabel}
            </ThemedText>
          </Pressable>
        </View>
      ) : null}
      {/* An explicit height avoids the old auto-height ScrollView measuring
          cycle. Short tutorials keep intrinsic sizing; long steps can scroll
          independently inside the scrolling route, including at 2× text. */}
      {scrollable ? (
        <ScrollView
          testID={testId(gameId, 'tutorial-scroll')}
          style={{ height: Math.min(600, Math.max(120, height - 112)) }}
          // Game routes already scroll through ScreenShell. On Android the
          // inner demo must claim nested vertical drags, including when the
          // route is at its bottom edge, or that ancestor consumes
          // the swipe and leaves the demo's answer boards unreachable.
          nestedScrollEnabled
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
        >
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
              backgroundColor: isCorrect ? theme.successSoft : theme.warningSoft,
              borderTopColor: isCorrect ? theme.success : theme.warning,
            },
          ]}
        >
          <View style={styles.feedbackHeader}>
            <View
              accessibilityElementsHidden
              importantForAccessibility="no"
              style={[
                styles.feedbackBadge,
                { backgroundColor: isCorrect ? theme.success : theme.warning },
              ]}
            >
              <ThemedText
                type="label"
                style={{ color: isCorrect ? theme.successOn : theme.warningOn }}
              >
                {isCorrect ? '✓' : '!'}
              </ThemedText>
            </View>
            <ThemedText
              type="body"
              testID={testId(gameId, 'tutorial-feedback-message')}
              accessibilityLabel={`${isCorrect ? 'Correct' : 'Try again'}. ${feedback.message}`}
              style={[
                styles.feedbackMessage,
                { color: isCorrect ? theme.successSoftText : theme.warningSoftText },
              ]}
            >
              {feedback.message}
            </ThemedText>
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
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: Radii.medium,
    // Keeps the full-bleed rail clipped to the card's corners.
    overflow: 'hidden',
    // Intrinsic steps must contribute their full height to ScreenShell's
    // scroll range. A percent height cap plus overflow:hidden clips the last
    // controls at large font scales. Long interactive demos retain their
    // bounded, nested ScrollView above (Campaign 077).
  },
  rail: {
    height: 3,
  },
  skipRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.one,
  },
  skipButton: {
    minHeight: MIN_TOUCH_TARGET,
    minWidth: MIN_TOUCH_TARGET,
    paddingHorizontal: Spacing.two,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radii.small,
  },
  skipButtonPressed: {
    opacity: 0.65,
  },
  body: {
    padding: Spacing.four,
    gap: Spacing.three,
  },
  feedbackDrawer: {
    borderTopWidth: 2,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
    gap: Spacing.three,
  },
  feedbackHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  feedbackBadge: {
    width: 24,
    height: 24,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedbackMessage: {
    flex: 1,
    fontWeight: '600',
  },
  feedbackActionRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
});
