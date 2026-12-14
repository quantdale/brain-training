/**
 * TutorialFrame — BRIO welcoming Brilliant-style interactive tutorial stage.
 *
 * Tactile 3D-edged card with a bright header bar, chunky Skip pill, clean
 * interactive stage, and a crisp emerald / coral instant feedback banner with
 * physical 3D `<TactileButton>` actions. Preserves all props and testIDs.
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
          borderBottomColor: t.cardLip,
        },
      ]}>
      <View
        style={[
          styles.headerBar,
          {
            backgroundColor: t.dark ? t.surfaceAlt : t.primarySoft,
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
                backgroundColor: t.primary,
                borderBottomColor: t.primaryLip,
              },
            ]}>
            <Sparkles size={15} color={t.primaryOn} strokeWidth={2.4} />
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
                backgroundColor: pressed ? t.surfaceAlt : t.surface,
                borderColor: t.border,
                borderBottomColor: t.cardLip,
              },
              pressed ? { transform: [{ translateY: 1 }] } : null,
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
                  borderBottomColor: isCorrect ? t.mintLip : t.coralLip,
                },
              ]}>
              {isCorrect ? (
                <Check size={15} color="#FFFFFF" strokeWidth={3} />
              ) : (
                <AlertCircle size={15} color="#FFFFFF" strokeWidth={2.6} />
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
    borderRadius: 26,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    overflow: 'hidden',
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1.5,
  },
  headerLeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexShrink: 1,
  },
  headerIconChip: {
    width: 30,
    height: 30,
    borderRadius: 10,
    borderBottomWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  skipButton: {
    minHeight: MIN_TOUCH_TARGET - 8,
    minWidth: MIN_TOUCH_TARGET,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    borderWidth: 1.5,
    borderBottomWidth: 2.5,
  },
  skipLabel: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: -0.1,
  },
  body: {
    padding: 22,
    gap: Spacing.three,
  },
  feedbackDrawer: {
    borderTopWidth: 1.5,
    paddingHorizontal: 20,
    paddingVertical: 18,
    gap: 16,
  },
  feedbackHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  feedbackBadge: {
    width: 28,
    height: 28,
    borderRadius: 999,
    borderBottomWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedbackMessage: {
    flex: 1,
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '700',
  },
});
