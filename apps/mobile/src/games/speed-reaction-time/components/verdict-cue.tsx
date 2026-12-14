/**
 * VerdictCue — PRISM Precision Millisecond Readout Capsule for Reaction Time.
 *
 * Presents the reducer's authoritative `roundOutcome` via multi-channel
 * cues (hairline luminous accent frame + vector glyph badge + editorial label +
 * speed band pill + huge tabular `JetBrainsMono` millisecond readout).
 *
 * Non-interactive and fixed-height when empty (`outcome === null`) so showing
 * or clearing the cue never shifts layout or steals taps. Respects reduced motion.
 */
import { useEffect, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { AppIcon, type AppIconName } from '@/components/ui/app-icon';
import { Colors, Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { PRISM_DARK, PRISM_LIGHT, PrismFonts, hexAlpha } from '@/prism/theme';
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
  readonly tone: 'cyan' | 'emerald' | 'gold' | 'coral';
}

const SOLAR_GOLD = '#FDE047';
const OPTICAL_CYAN = '#22D3EE';

function resolveSpeedBand(ms: number): SpeedBand {
  if (ms < 220) return { label: 'LIGHTNING', tone: 'cyan' };
  if (ms < 280) return { label: 'RAZOR', tone: 'emerald' };
  if (ms < 360) return { label: 'SHARP', tone: 'gold' };
  if (ms < 500) return { label: 'SOLID', tone: 'gold' };
  return { label: 'STEADY', tone: 'coral' };
}

/** Outcome copy: visible label, glyph badge, accessible name. */
const OUTCOME_COPY: Record<
  RoundOutcome,
  {
    readonly label: string;
    readonly icon: AppIconName;
    readonly family: VerdictFamily;
    readonly accessibilityLabel: string;
  }
> = {
  passed: {
    label: 'Passed',
    icon: 'check',
    family: 'success',
    accessibilityLabel: 'Last round: passed',
  },
  withheld: {
    label: 'Held',
    icon: 'check',
    family: 'success',
    accessibilityLabel: 'Last round: held',
  },
  failed: {
    label: 'Too slow',
    icon: 'close',
    family: 'danger',
    accessibilityLabel: 'Last round: too slow',
  },
  timeout: {
    label: 'Timed out',
    icon: 'time',
    family: 'warning',
    accessibilityLabel: 'Last round: timed out',
  },
  'false-start': {
    label: 'False start',
    icon: 'close',
    family: 'danger',
    accessibilityLabel: 'Last round: false start',
  },
  'no-go-false-start': {
    label: 'Tapped ✕',
    icon: 'close',
    family: 'danger',
    accessibilityLabel: 'Last round: tapped the no-go signal',
  },
};

export function VerdictCue({ outcome, reactionTimeMs }: VerdictCueProps) {
  const theme = useTheme();
  const p = theme.background === Colors.dark.background ? PRISM_DARK : PRISM_LIGHT;
  const reducedMotion = usePrefersReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (reducedMotion || outcome === null) {
      scale.setValue(1);
      return;
    }
    scale.setValue(0.9);
    const pop = Animated.spring(scale, {
      toValue: 1,
      friction: 6,
      tension: 240,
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
        style={[
          styles.capsule,
          styles.capsuleEmpty,
          {
            backgroundColor: p.dark ? 'rgba(255, 255, 255, 0.02)' : 'rgba(12, 13, 17, 0.02)',
            borderColor: p.hairline,
          },
        ]}
        importantForAccessibility="no-hide-descendants"
      />
    );
  }

  const copy = OUTCOME_COPY[outcome];
  const accentColor =
    copy.family === 'success'
      ? p.dark
        ? OPTICAL_CYAN
        : p.emerald
      : copy.family === 'warning'
        ? p.amber
        : p.coral;

  const badgeInk = copy.family === 'danger' ? '#FFFFFF' : '#050608';

  const hasTelemetry =
    reactionTimeMs !== undefined &&
    reactionTimeMs !== null &&
    Number.isFinite(reactionTimeMs);
  const roundedMs = hasTelemetry ? Math.round(reactionTimeMs) : null;
  const speedBand = roundedMs !== null ? resolveSpeedBand(roundedMs) : null;

  const bandColor =
    speedBand?.tone === 'cyan'
      ? OPTICAL_CYAN
      : speedBand?.tone === 'emerald'
        ? p.emerald
        : speedBand?.tone === 'gold'
          ? p.dark
            ? SOLAR_GOLD
            : p.amber
          : p.coral;

  return (
    <Animated.View
      testID={testId(GAME_ID, 'verdict-cue')}
      style={[
        styles.capsule,
        {
          backgroundColor: p.surface,
          borderColor: hexAlpha(accentColor, p.dark ? 0.52 : 0.42),
          transform: [{ scale }],
        },
      ]}
      accessible
      accessibilityLabel={copy.accessibilityLabel}
      accessibilityLiveRegion="polite">
      {/* Subtle top optical hairline glow */}
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[styles.topHairline, { backgroundColor: hexAlpha(accentColor, 0.6) }]}
      />

      {/* Verdict header row */}
      <View style={styles.headerRow}>
        <View
          style={[styles.badge, { backgroundColor: accentColor }]}
          importantForAccessibility="no-hide-descendants">
          <AppIcon name={copy.icon} size={16} color={badgeInk} testID={`status-icon-${copy.icon}`} />
        </View>
        <Text style={[styles.label, { color: p.ink }]}>{copy.label}</Text>
        {speedBand !== null ? (
          <View
            style={[
              styles.bandPill,
              {
                backgroundColor: hexAlpha(bandColor, p.dark ? 0.16 : 0.12),
                borderColor: hexAlpha(bandColor, 0.4),
              },
            ]}>
            <Text style={[styles.bandText, { color: bandColor }]}>{speedBand.label}</Text>
          </View>
        ) : null}
      </View>

      {/* Huge tabular JetBrainsMono millisecond readout */}
      {roundedMs !== null ? (
        <View style={[styles.readoutRow, { borderTopColor: p.hairline }]}>
          <Text style={[styles.msValue, { color: p.ink }]}>{roundedMs}</Text>
          <Text style={[styles.msUnit, { color: p.inkMuted }]}>ms</Text>
        </View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  capsule: {
    position: 'relative',
    alignSelf: 'stretch',
    minHeight: MIN_TOUCH_TARGET + 12,
    paddingHorizontal: Spacing.three,
    paddingVertical: 14,
    borderRadius: 22,
    borderWidth: 1,
    gap: 10,
    overflow: 'hidden',
  },
  capsuleEmpty: {
    borderWidth: 1,
  },
  topHairline: {
    position: 'absolute',
    top: 0,
    left: 28,
    right: 28,
    height: 1.5,
    borderRadius: 1,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  badge: {
    width: 30,
    height: 30,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    flex: 1,
    fontFamily: PrismFonts.sans,
    fontWeight: '700',
    fontSize: 17,
    lineHeight: 22,
    letterSpacing: -0.2,
  },
  bandPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radii.pill,
    borderWidth: 1,
  },
  bandText: {
    fontFamily: PrismFonts.mono,
    fontWeight: '700',
    fontSize: 10,
    letterSpacing: 1.4,
  },
  readoutRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    gap: 6,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  msValue: {
    fontFamily: PrismFonts.mono,
    fontSize: 48,
    lineHeight: 54,
    fontWeight: '700',
    letterSpacing: -1.5,
    fontVariant: ['tabular-nums'],
  },
  msUnit: {
    fontFamily: PrismFonts.mono,
    fontSize: 16,
    fontWeight: '600',
    letterSpacing: 0.5,
  },
});
