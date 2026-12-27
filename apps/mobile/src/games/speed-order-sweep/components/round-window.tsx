import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import type { Clock } from '@/sdk';

export interface RoundWindowProps {
  deadlineMs: number;
  windowMs: number;
  clock: Clock;
  testID: string;
}

const TICK_MS = 50;

export function RoundWindow({ deadlineMs, windowMs, clock, testID }: RoundWindowProps) {
  const theme = useTheme();
  const [remaining, setRemaining] = useState(() =>
    Math.max(0, deadlineMs - clock.now()),
  );

  useEffect(() => {
    const timer = setInterval(() => {
      setRemaining(Math.max(0, deadlineMs - clock.now()));
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [deadlineMs, clock]);

  const fraction = windowMs > 0 ? Math.min(1, remaining / windowMs) : 0;
  const fillColor = fraction < 1 / 3 ? theme.warning : theme.info;

  return (
    <View
      testID={testID}
      accessibilityLabel={`${Math.round(fraction * 100)} percent of the round window left`}
      style={[styles.track, { backgroundColor: theme.border }]}>
      <View
        testID={`${testID}-fill`}
        style={[styles.fill, { width: `${fraction * 100}%`, backgroundColor: fillColor }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 4,
  },
});
