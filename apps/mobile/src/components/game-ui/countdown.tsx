import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import type { Clock } from '@/sdk';

export interface CountdownProps {
  deadlineMs: number;
  windowMs: number;
  clock: Clock;
  testID: string;
  label?: string;
}

const TICK_MS = 50;

export function Countdown({ deadlineMs, windowMs, clock, testID, label }: CountdownProps) {
  const theme = useTheme();
  const [remaining, setRemaining] = useState(() =>
    Math.max(0, deadlineMs - clock.now()),
  );

  useEffect(() => {
    // INVARIANT: Clear interval at zero so reflex windows stop churning state; the game expiry timer owns resolution and accessibilityValue updates at most once per second without a live region.
    const timer = setInterval(() => {
      const left = Math.max(0, deadlineMs - clock.now());
      setRemaining(left);
      if (left <= 0) {
        clearInterval(timer);
      }
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [deadlineMs, clock]);

  const fraction = windowMs > 0 ? Math.min(1, remaining / windowMs) : 0;
  const fillColor = fraction < 1 / 3 ? theme.warning : theme.textSecondary;

  const wholeSeconds = Math.ceil(remaining / 1000);

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="timer"
      accessibilityLabel={label ?? `${Math.round(fraction * 100)} percent of the window left`}
      accessibilityValue={{ text: `${wholeSeconds} ${wholeSeconds === 1 ? 'second' : 'seconds'}` }}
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

export function useWindowDeadline(
  active: boolean,
  durationMs: number,
  clock: Clock,
  resetKey: string | number,
): number | null {
  const [stored, setStored] = useState<WindowState>(() => ({
    key: resetKey,
    active,
    remainingMs: Math.max(0, durationMs),
    startedAtMs: clock.now(),
  }));

  let current = stored;
  if (current.key !== resetKey) {
    current = { key: resetKey, active, remainingMs: Math.max(0, durationMs), startedAtMs: clock.now() };
  } else if (current.active !== active) {
    current = active
      ? { ...current, active, startedAtMs: clock.now() }
      : {
          ...current,
          active,
          remainingMs: Math.max(0, current.remainingMs - Math.max(0, clock.now() - current.startedAtMs)),
        };
  }
  if (current !== stored) {
    setStored(current);
  }

  return active ? current.startedAtMs + current.remainingMs : null;
}

interface WindowState {
  key: string | number;
  active: boolean;
  remainingMs: number;
  startedAtMs: number;
}
