import { useMemo, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { useTheme } from '@/hooks/use-theme';
import { Spacing, type ThemeColor } from '@/theme/tokens';
import { useAnimatedProgress } from './motion';

const DEFAULT_SEGMENTS = 56;

export interface ProgressRingProps {
  value: number;
  size?: number;
  stroke?: number;
  segments?: number;
  tone?: ThemeColor;
  children?: ReactNode;
  label?: string;
  testID?: string;
}

export function ProgressRing({
  value,
  size = Spacing.six * 2,
  stroke = Spacing.one,
  segments = DEFAULT_SEGMENTS,
  tone = 'accent',
  children,
  label,
  testID,
}: ProgressRingProps) {
  const theme = useTheme();
  const reducedMotion = usePrefersReducedMotion();
  const clamped = Number.isNaN(value) ? 0 : Math.min(1, Math.max(0, value));
  const count = Math.max(1, Math.floor(segments));
  const { numericValue } = useAnimatedProgress(clamped, { withNumericValue: true });
  const effective = reducedMotion ? clamped : (numericValue ?? clamped);
  const filled = Math.round(effective * count);
  const percent = Math.round(clamped * 100);

  const tickLength = Spacing.twoHalf;
  const radius = Math.max(0, (size - tickLength) / 2 - stroke);
  const centre = size / 2;
  const ticks: ReactNode[] = useMemo(() => {
    const nodes: ReactNode[] = [];
    for (let index = 0; index < count; index += 1) {
      const degrees = (index / count) * 360;
      nodes.push(
        <View
          key={index}
          testID={testID ? `${testID}-tick-${index}` : undefined}
          style={{
            position: 'absolute',
            left: centre - stroke / 2,
            top: centre - tickLength / 2,
            width: stroke,
            height: tickLength,
            borderRadius: stroke / 2,
            backgroundColor: index < filled ? theme[tone] : theme.border,
            transform: [{ rotate: `${degrees}deg` }, { translateY: -radius }],
          }}
        />,
      );
    }
    return nodes;
  }, [filled, count, centre, radius, stroke, tickLength, testID, tone, theme]);

  return (
    <View
      testID={testID}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: percent }}
      accessibilityLabel={label ?? `${percent} percent`}
      style={{ width: size, height: size }}>
      {ticks}
      <View style={[StyleSheet.absoluteFill, styles.centre]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  centre: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
