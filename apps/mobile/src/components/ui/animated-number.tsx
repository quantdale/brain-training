import { StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Motion, type ThemeColor, type TypographyName } from '@/theme/tokens';
import { useAnimatedProgress } from './motion';

export interface AnimatedNumberProps {
  value: number;
  format?: (n: number) => string;
  duration?: number;
  type?: TypographyName;
  themeColor?: ThemeColor;
  testID?: string;
}

export function AnimatedNumber({
  value,
  format = (n: number) => Math.round(n).toString(),
  duration = Motion.entrance,
  type = 'numeralLg',
  themeColor = 'text',
  testID,
}: AnimatedNumberProps) {
  const { numericValue } = useAnimatedProgress(value, { duration, withNumericValue: true });
  const current = numericValue ?? value;

  return (
    <ThemedText type={type} themeColor={themeColor} testID={testID} style={styles.numeral}>
      {format(current)}
    </ThemedText>
  );
}

const styles = StyleSheet.create({
  numeral: {
    fontVariant: ['tabular-nums'],
  },
});
