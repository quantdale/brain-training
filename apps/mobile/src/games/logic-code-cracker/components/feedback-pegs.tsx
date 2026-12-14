/**
 * FeedbackPegs — BRIO Crisp Emerald (exact) & Amber (misplaced) Feedback Pips
 * for Code Cracker tabletop deduction rows.
 *
 * Dual-coded via glossy solid emerald marble pegs (with specular dot + lip)
 * vs crisp amber hollow rings AND explicit numeric caption
 * (`N exact · M color only`) so zero-match rows and color-vision-deficient
 * players get unmistakable feedback in both Daylight and Midnight modes.
 */
import { StyleSheet, Text, View } from 'react-native';

import { BrioFonts, useBrioTheme } from '@/brio/theme';
import { Radii, Spacing } from '@/constants/theme';
import { testId } from '@/sdk';

import type { GuessFeedback } from '../types';

export interface FeedbackPegsProps {
  feedback: GuessFeedback;
  testID?: string;
}

export function FeedbackPegs({ feedback, testID }: FeedbackPegsProps) {
  const t = useBrioTheme();
  const total = feedback.exact + feedback.colorOnly;

  return (
    <View
      style={[
        styles.panel,
        {
          backgroundColor: t.surfaceAlt,
          borderColor: t.border,
        },
      ]}
      testID={testID}
      accessible
      accessibilityRole="text"
      accessibilityLabel={`${feedback.exact} exact, ${feedback.colorOnly} color only`}>
      {total > 0 ? (
        <View style={styles.row}>
          {Array.from({ length: total }, (_, i) => {
            const isExact = i < feedback.exact;
            return (
              <View
                key={`match-${i}`}
                testID={isExact ? testId(testID ?? '', 'exact') : testId(testID ?? '', 'color-only')}
                style={[
                  styles.pip,
                  isExact
                    ? {
                        backgroundColor: t.mint,
                        borderColor: 'rgba(255, 255, 255, 0.45)',
                        borderWidth: 1,
                        borderBottomWidth: 2,
                        borderBottomColor: t.mintLip,
                      }
                    : {
                        backgroundColor: t.amberSoft,
                        borderColor: t.amber,
                        borderWidth: 2.4,
                      },
                ]}>
                {isExact ? <View style={styles.pipSpecular} pointerEvents="none" /> : null}
              </View>
            );
          })}
        </View>
      ) : null}
      <Text style={[styles.caption, { color: t.inkSecondary }]}>
        {feedback.exact} exact · {feedback.colorOnly} color only
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: Radii.pill,
    borderWidth: 1.25,
  },
  row: {
    flexDirection: 'row',
    gap: Spacing.oneHalf,
    alignItems: 'center',
  },
  pip: {
    width: 14,
    height: 14,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  pipSpecular: {
    width: 4.5,
    height: 3.5,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.88)',
    transform: [{ translateX: -1.5 }, { translateY: -2 }],
  },
  caption: {
    fontFamily: BrioFonts.mono,
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
});
