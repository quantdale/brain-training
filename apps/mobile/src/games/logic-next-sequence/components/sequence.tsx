/**
 * SequenceChips — the visible terms of a puzzle rendered as number chips with
 * crisp SVG difference/ratio jump arcs between terms, followed by a slot for
 * the missing next term.
 *
 * `nextValue === null` renders subtle unlabeled connector arcs + the open "?"
 * slot (question phase); a revealed `nextValue` labels each arc with its exact
 * difference (`+d`) or ratio (`×r`) jump, respecting reduced-motion settings.
 */
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, StyleSheet, View } from 'react-native';
import Svg, { Path, Text as SvgText } from 'react-native-svg';

import { testId } from '@/sdk';
import { ThemedText } from '@/components/themed-text';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { GAME_ID } from '../types';
import type { RecipeFamily } from '../types';

export interface SequenceChipsProps {
  terms: readonly number[];
  /** Null = the open "?" slot; a number = the revealed continuation. */
  nextValue: number | null;
  /** Optional recipe family so ratio arcs render `×r` for geometric patterns. */
  family?: RecipeFamily;
  /** Semantic testID of the chip row container. */
  testID: string;
}

function jumpLabel(from: number, to: number, family?: RecipeFamily): string {
  if (family === 'geometric' && from > 0 && to % from === 0) {
    return `×${to / from}`;
  }
  const diff = to - from;
  return diff >= 0 ? `+${diff}` : `${diff}`;
}

export function SequenceChips({ terms, nextValue, family, testID }: SequenceChipsProps) {
  const theme = useTheme();
  const [arcOpacity] = useState(() => new Animated.Value(1));

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((reduced) => {
        if (!active) return;
        if (reduced) {
          arcOpacity.setValue(1);
          return;
        }
        arcOpacity.setValue(0.35);
        Animated.timing(arcOpacity, {
          toValue: 1,
          duration: 220,
          useNativeDriver: true,
        }).start();
      })
      .catch(() => {
        if (active) arcOpacity.setValue(1);
      });
    return () => {
      active = false;
    };
  }, [terms, nextValue, arcOpacity]);

  const allValues = nextValue === null ? terms : [...terms, nextValue];
  const slotCount = terms.length + 1;
  const arcCount = Math.max(0, allValues.length - 1);
  const svgWidth = slotCount * 56;
  const svgHeight = 32;

  return (
    <View style={styles.wrapper} testID={testID} accessibilityLabel="Number sequence">
      {arcCount > 0 ? (
        <Animated.View
          style={[styles.arcsWrap, { opacity: arcOpacity }]}
          accessible={false}
          importantForAccessibility="no-hide-descendants">
          <Svg
            width="100%"
            height={svgHeight}
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            testID={testId(GAME_ID, 'sequence-arcs')}>
            {Array.from({ length: arcCount }, (_, i) => {
              const x1 = i * 56 + 28;
              const x2 = (i + 1) * 56 + 28;
              const cx = (x1 + x2) / 2;
              return (
                <Path
                  key={`arc-${i}`}
                  d={`M ${x1} ${svgHeight - 4} Q ${cx} 8 ${x2} ${svgHeight - 4}`}
                  fill="none"
                  stroke={nextValue !== null ? theme.logic : theme.border}
                  strokeWidth={1.75}
                  strokeDasharray={nextValue === null ? '4 3' : undefined}
                />
              );
            })}
            {nextValue !== null
              ? Array.from({ length: arcCount }, (_, i) => {
                  const cx = i * 56 + 56;
                  const label = jumpLabel(allValues[i], allValues[i + 1], family);
                  return (
                    <SvgText
                      key={`lbl-${i}`}
                      x={cx}
                      y={12}
                      fontSize="10"
                      fontWeight="600"
                      fill={theme.textSecondary}
                      textAnchor="middle">
                      {label}
                    </SvgText>
                  );
                })
              : null}
          </Svg>
        </Animated.View>
      ) : null}

      <View style={styles.row}>
        {terms.map((value, index) => (
          <View
            key={index}
            style={[styles.chip, { backgroundColor: theme.surface, borderColor: theme.border }]}
            testID={testId(GAME_ID, 'sequence', 'term', String(index))}>
            <ThemedText type="bodyLarge" style={styles.number}>
              {value}
            </ThemedText>
          </View>
        ))}
        <View
          style={[styles.chip, { backgroundColor: theme.logicSoft, borderColor: theme.logic }]}
          testID={testId(GAME_ID, 'sequence', 'next')}>
          <ThemedText
            type="bodyLarge"
            themeColor={nextValue === null ? 'textSecondary' : 'text'}
            style={styles.number}>
            {nextValue === null ? '?' : nextValue}
          </ThemedText>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: Spacing.one,
  },
  arcsWrap: {
    width: '100%',
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  chip: {
    minWidth: 48,
    paddingVertical: Spacing.twoHalf,
    paddingHorizontal: Spacing.three,
    borderRadius: Radii.medium,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  number: {
    fontVariant: ['tabular-nums'],
  },
});
