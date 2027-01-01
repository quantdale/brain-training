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

export interface TutorialFeedback {
  readonly status: 'correct' | 'wrong';
  readonly message: string;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
}

export interface TutorialFrameProps extends PropsWithChildren {
  gameId: string;
  scrollable?: boolean;
  feedback?: TutorialFeedback | null;
  onSkip?: () => void;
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
  const compact = scrollable && height <= 740;
  const reservedHeight = feedback?.actionLabel && feedback.onAction ? 200 : 112;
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
          style={{ flexGrow: 0, maxHeight: Math.min(600, Math.max(120, height - reservedHeight)) }}
          nestedScrollEnabled
          contentContainerStyle={[styles.body, compact && styles.compactBody]}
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
            compact && styles.compactFeedback,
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
              compact={compact}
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
    paddingVertical: 6,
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
    flexShrink: 1,
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  skipButton: {
    minHeight: MIN_TOUCH_TARGET,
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
  compactBody: {
    paddingHorizontal: Spacing.twoHalf,
    paddingVertical: Spacing.two,
    gap: Spacing.two,
  },
  feedbackDrawer: {
    borderTopWidth: 1,
    paddingHorizontal: 18,
    paddingVertical: 16,
    gap: 14,
  },
  compactFeedback: {
    paddingVertical: Spacing.two,
    gap: Spacing.two,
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
