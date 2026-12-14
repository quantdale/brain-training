/**
 * FeedbackPegs — PRISM Luminous Emerald (exact) & Amber-Ring (color-only)
 * feedback pips for Code Cracker deduction rows.
 *
 * Dual-coded via filled emerald crystal orb (with specular dot) vs hollow
 * amber precision ring AND explicit numeric caption (`N exact · M color only`)
 * so zero-match rows and color-vision-deficient players get unmistakable
 * feedback with ≥3:1 surface contrast in both Light and Dark themes.
 */
import { StyleSheet, Text, View } from 'react-native';

import { Colors, Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { PRISM_DARK, PRISM_LIGHT, PrismFonts } from '@/prism/theme';
import { testId } from '@/sdk';

import type { GuessFeedback } from '../types';

export interface FeedbackPegsProps {
  feedback: GuessFeedback;
  testID?: string;
}

export function FeedbackPegs({ feedback, testID }: FeedbackPegsProps) {
  const theme = useTheme();
  const p = theme.background === Colors.dark.background ? PRISM_DARK : PRISM_LIGHT;
  const total = feedback.exact + feedback.colorOnly;

  return (
    <View
      style={[
        styles.panel,
        {
          backgroundColor: p.surfaceRaised,
          borderColor: p.hairline,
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
                        backgroundColor: theme.success,
                        borderColor: 'rgba(255, 255, 255, 0.42)',
                        borderWidth: 1,
                      }
                    : {
                        backgroundColor: 'transparent',
                        borderColor: theme.warning,
                        borderWidth: 2.2,
                      },
                ]}>
                {isExact ? <View style={styles.pipSpecular} pointerEvents="none" /> : null}
              </View>
            );
          })}
        </View>
      ) : null}
      <Text style={[styles.caption, { color: p.inkSecondary }]}>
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
    width: 13,
    height: 13,
    borderRadius: 6.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pipSpecular: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.82)',
    transform: [{ translateX: -1.5 }, { translateY: -1.5 }],
  },
  caption: {
    fontFamily: PrismFonts.mono,
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
});
