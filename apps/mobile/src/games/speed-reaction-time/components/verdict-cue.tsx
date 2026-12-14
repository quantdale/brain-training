/**
 * VerdictCue — "Millisecond Telemetry Plate" for Reaction Time.
 *
 * Presents the reducer's authoritative `roundOutcome` through multiple
 * channels at once — nocturnal telemetry plate with status border, spring-pop
 * filled glyph badge (✓ / ✕ / ⏱), uppercase telemetry code, visible label,
 * and (when `reactionTimeMs` is provided) a speed-band badge (`<220ms LIGHTNING`,
 * `<280ms RAZOR`, `<360ms SHARP`, etc.) + oversized tabular ms readout.
 *
 * Non-interactive and fixed-height when empty (`outcome === null`) so showing
 * or clearing the cue never shifts layout or steals taps. Respects reduced
 * motion.
 */
import { useEffect, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';

import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { ThemedText } from '@/components/themed-text';
import { AppIcon, type AppIconName } from '@/components/ui/app-icon';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useCortexTheme } from '@/reboot/theme';
import { testId } from '@/sdk';

import { GAME_ID } from '../types';
import type { RoundOutcome } from '../types';

export interface VerdictCueProps {
  /** Reducer outcome of the just-resolved round; null while a round is live. */
  readonly outcome: RoundOutcome | null;
  /** Optional measured reaction time (ms) for telemetry readout & speed band. */
  readonly reactionTimeMs?: number | null;
}

type VerdictFamily = 'success' | 'danger' | 'warning';

interface SpeedBand {
  readonly label: string;
  readonly accent: 'phosphor' | 'emerald' | 'brass' | 'coral';
}

function resolveSpeedBand(ms: number): SpeedBand {
  if (ms < 220) return { label: 'LIGHTNING', accent: 'phosphor' };
  if (ms < 280) return { label: 'RAZOR', accent: 'emerald' };
  if (ms < 360) return { label: 'SHARP', accent: 'brass' };
  if (ms < 500) return { label: 'SOLID', accent: 'brass' };
  return { label: 'STEADY', accent: 'coral' };
}

/** Outcome copy: visible label, telemetry code, glyph badge, accessible name. */
const OUTCOME_COPY: Record<
  RoundOutcome,
  {
    readonly label: string;
    readonly code: string;
    readonly icon: AppIconName;
    readonly family: VerdictFamily;
    readonly accessibilityLabel: string;
  }
> = {
  passed: {
    label: 'Passed',
    code: 'REFLEX · LOCKED',
    icon: 'check',
    family: 'success',
    accessibilityLabel: 'Last round: passed',
  },
  withheld: {
    label: 'Held',
    code: 'WITHHOLD · CLEAN',
    icon: 'check',
    family: 'success',
    accessibilityLabel: 'Last round: held',
  },
  failed: {
    label: 'Too slow',
    code: 'WINDOW · MISSED',
    icon: 'close',
    family: 'danger',
    accessibilityLabel: 'Last round: too slow',
  },
  timeout: {
    label: 'Timed out',
    code: 'SIGNAL · EXPIRED',
    icon: 'time',
    family: 'warning',
    accessibilityLabel: 'Last round: timed out',
  },
  'false-start': {
    label: 'False start',
    code: 'TRIGGER · EARLY',
    icon: 'close',
    family: 'danger',
    accessibilityLabel: 'Last round: false start',
  },
  'no-go-false-start': {
    label: 'Tapped ✕',
    code: 'HAZARD · BREACH',
    icon: 'close',
    family: 'danger',
    accessibilityLabel: 'Last round: tapped the no-go signal',
  },
};

export function VerdictCue({ outcome, reactionTimeMs }: VerdictCueProps) {
  const theme = useTheme();
  const p = useCortexTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (reducedMotion || outcome === null) {
      scale.setValue(1);
      return;
    }
    scale.setValue(0.84);
    const pop = Animated.spring(scale, {
      toValue: 1,
      friction: 5,
      tension: 210,
      useNativeDriver: true,
    });
    pop.start();
    return () => {
      pop.stop();
    };
  }, [reducedMotion, scale, outcome]);

  if (outcome === null) {
    return (
      <View
        style={[styles.plate, styles.plateEmpty, { borderColor: p.rule }]}
        importantForAccessibility="no-hide-descendants"
      />
    );
  }

  const copy = OUTCOME_COPY[outcome];
  const accentColor =
    copy.family === 'success'
      ? p.phosphor
      : copy.family === 'warning'
        ? p.brass
        : p.coral;
  const badgeOn =
    copy.family === 'success'
      ? p.phosphorInk
      : copy.family === 'warning'
        ? p.stage
        : theme.dangerOn;

  const hasTelemetry =
    reactionTimeMs !== undefined &&
    reactionTimeMs !== null &&
    Number.isFinite(reactionTimeMs);
  const roundedMs = hasTelemetry ? Math.round(reactionTimeMs) : null;
  const speedBand = roundedMs !== null ? resolveSpeedBand(roundedMs) : null;
  const bandBg =
    speedBand?.accent === 'phosphor'
      ? p.phosphor
      : speedBand?.accent === 'emerald'
        ? p.emerald
        : speedBand?.accent === 'brass'
          ? p.brass
          : p.coral;
  const bandInk =
    speedBand?.accent === 'phosphor' || speedBand?.accent === 'brass'
      ? p.phosphorInk
      : '#FFFFFF';

  return (
    <Animated.View
      testID={testId(GAME_ID, 'verdict-cue')}
      style={[
        styles.plate,
        {
          backgroundColor: p.stage,
          borderColor: accentColor,
          transform: [{ scale }],
        },
      ]}
      accessible
      accessibilityLabel={copy.accessibilityLabel}
      accessibilityLiveRegion="polite">
      {/* Top telemetry header row */}
      <View style={styles.headerRow}>
        <View
          style={[styles.badge, { backgroundColor: accentColor }]}
          importantForAccessibility="no-hide-descendants">
          <AppIcon name={copy.icon} size={16} color={badgeOn} testID={`status-icon-${copy.icon}`} />
        </View>
        <View style={styles.titleBlock}>
          <ThemedText type="caption" style={[styles.code, { color: accentColor }]}>
            {copy.code}
          </ThemedText>
          <ThemedText type="headline" style={[styles.label, { color: p.stageInk }]}>
            {copy.label}
          </ThemedText>
        </View>
        {speedBand !== null ? (
          <View style={[styles.bandPill, { backgroundColor: bandBg }]}>
            <ThemedText type="caption" style={[styles.bandText, { color: bandInk }]}>
              {speedBand.label}
            </ThemedText>
          </View>
        ) : null}
      </View>

      {/* Oversized tabular ms telemetry readout when reaction time is supplied */}
      {roundedMs !== null ? (
        <View style={[styles.telemetryRow, { borderTopColor: p.stageBorder }]}>
          <ThemedText type="numeralLg" style={[styles.msValue, { color: p.stageInk }]}>
            {roundedMs}
          </ThemedText>
          <ThemedText type="smallBold" style={[styles.msUnit, { color: p.stageMuted }]}>
            MS
          </ThemedText>
        </View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  plate: {
    alignSelf: 'stretch',
    minHeight: MIN_TOUCH_TARGET + 12,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
    borderRadius: Radii.large,
    borderWidth: 2,
    borderBottomWidth: 4,
    gap: 10,
  },
  plateEmpty: {
    borderWidth: 1.5,
    borderBottomWidth: 1.5,
    borderStyle: 'dashed',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  badge: {
    width: 34,
    height: 34,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleBlock: {
    flex: 1,
    gap: 1,
  },
  code: {
    fontWeight: '800',
    fontSize: 10,
    letterSpacing: 1.6,
  },
  label: {
    fontWeight: '800',
    fontSize: 18,
    lineHeight: 22,
  },
  bandPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radii.pill,
  },
  bandText: {
    fontWeight: '900',
    fontSize: 10,
    letterSpacing: 1.4,
  },
  telemetryRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    gap: 6,
    paddingTop: 8,
    borderTopWidth: 1,
  },
  msValue: {
    fontSize: 42,
    lineHeight: 46,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },
  msUnit: {
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 1.6,
  },
});
