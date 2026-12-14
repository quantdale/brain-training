/**
 * FeedbackPegs — Crisp Sage (exact) & Ochre (misplaced) Feedback Pips
 * for Code Cracker tabletop deduction rows.
 *
 * Dual-coded via solid sage ceramic dots vs crisp amber hollow rings AND
 * explicit numeric caption (`N exact · M color only`) so zero-match rows and
 * color-vision-deficient players get unmistakable feedback in both Light and
 * Dark modes.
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
                        borderColor: t.mintLip,
                        borderWidth: 1,
                      }
                    : {
                        backgroundColor: t.amberSoft,
                        borderColor: t.amber,
                        borderWidth: 2,
                      },
                ]}
              />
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
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radii.pill,
    borderWidth: 1,
  },
  row: {
    flexDirection: 'row',
    gap: Spacing.oneHalf,
    alignItems: 'center',
  },
  pip: {
    width: 12,
    height: 12,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  caption: {
    fontFamily: BrioFonts.mono,
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
});
