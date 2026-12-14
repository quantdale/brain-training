/**
 * VerdictCue — Calm Elevate Millisecond Readout & Verdict Badge.
 *
 * Presents the reducer's authoritative `roundOutcome` in a clean 1px hairline
 * capsule with circular vector status badge (`AppIcon`), accessible verbal
 * label, verdict pill, and crisp tabular `JetBrainsMono` millisecond readout.
 *
 * Non-interactive and fixed-height when empty (`outcome === null`) so showing
 * or clearing the cue never shifts layout or steals taps. Respects reduced motion.
 */
import { useEffect, useState } from 'react';
import { Animated, Platform, StyleSheet, Text, View } from 'react-native';

import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { AppIcon, type AppIconName } from '@/components/ui/app-icon';
import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
import { Radii, Spacing } from '@/constants/theme';
import { testId } from '@/sdk';

import { GAME_ID } from '../types';
import type { RoundOutcome } from '../types';

export interface VerdictCueProps {
  /** Reducer outcome of the just-resolved round; null while a round is live. */
  readonly outcome: RoundOutcome | null;
  /** Optional measured reaction time (ms) for telemetry readout & speed band. */
  readonly reactionTimeMs?: number | null;
}

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

type VerdictFamily = 'success' | 'danger' | 'warning';
type BadgeTone = 'mint' | 'sky' | 'amber' | 'coral';

interface ArcadeBadge {
  readonly label: string;
  readonly tone: BadgeTone;
}

function resolveSpeedBand(ms: number): ArcadeBadge {
  if (ms < 220) return { label: 'LIGHTNING!', tone: 'sky' };
  if (ms < 320) return { label: 'SHARP!', tone: 'mint' };
  if (ms < 460) return { label: 'SOLID!', tone: 'amber' };
  return { label: 'STEADY', tone: 'coral' };
}

/** Outcome copy: visible label, glyph badge, joyful arcade callout, accessible name. */
const OUTCOME_COPY: Record<
  RoundOutcome,
  {
    readonly label: string;
    readonly icon: AppIconName;
    readonly family: VerdictFamily;
    readonly defaultBadge: ArcadeBadge;
    readonly accessibilityLabel: string;
  }
> = {
  passed: {
    label: 'Passed',
    icon: 'check',
    family: 'success',
    defaultBadge: { label: 'SHARP!', tone: 'mint' },
    accessibilityLabel: 'Last round: passed',
  },
  withheld: {
    label: 'Held',
    icon: 'check',
    family: 'success',
    defaultBadge: { label: 'CLEAN HOLD!', tone: 'mint' },
    accessibilityLabel: 'Last round: held',
  },
  failed: {
    label: 'Too slow',
    icon: 'close',
    family: 'danger',
    defaultBadge: { label: 'TOO SLOW!', tone: 'coral' },
    accessibilityLabel: 'Last round: too slow',
  },
  timeout: {
    label: 'Timed out',
    icon: 'time',
    family: 'warning',
    defaultBadge: { label: 'TIME UP!', tone: 'amber' },
    accessibilityLabel: 'Last round: timed out',
  },
  'false-start': {
    label: 'False start',
    icon: 'close',
    family: 'danger',
    defaultBadge: { label: 'TOO SOON!', tone: 'coral' },
    accessibilityLabel: 'Last round: false start',
  },
  'no-go-false-start': {
    label: 'Tapped ✕',
    icon: 'close',
    family: 'danger',
    defaultBadge: { label: 'TOO SOON!', tone: 'coral' },
    accessibilityLabel: 'Last round: tapped the no-go signal',
  },
};

export function VerdictCue({ outcome, reactionTimeMs }: VerdictCueProps) {
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (reducedMotion || outcome === null) {
      scale.setValue(1);
      return;
    }
    scale.setValue(0.95);
    const pop = Animated.spring(scale, {
      toValue: 1,
      friction: 6.5,
      tension: 260,
      useNativeDriver: USE_NATIVE_DRIVER,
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
          {
            backgroundColor: t.surfaceAlt,
            borderColor: t.border,
          },
        ]}
        importantForAccessibility="no-hide-descendants"
      />
    );
  }

  const copy = OUTCOME_COPY[outcome];
  const palette =
    copy.family === 'success'
      ? {
          accent: t.mint,
          soft: t.mintSoft,
          text: t.mintText,
        }
      : copy.family === 'warning'
        ? {
            accent: t.amber,
            soft: t.amberSoft,
            text: t.amberText,
          }
        : {
            accent: t.coral,
            soft: t.coralSoft,
            text: t.coralText,
          };

  const hasTelemetry =
    reactionTimeMs !== undefined &&
    reactionTimeMs !== null &&
    Number.isFinite(reactionTimeMs);
  const roundedMs = hasTelemetry ? Math.round(reactionTimeMs) : null;
  const badge =
    roundedMs !== null ? resolveSpeedBand(roundedMs) : copy.defaultBadge;

  const badgeColors =
    badge.tone === 'sky'
      ? { bg: t.skySoft, border: hexAlpha(t.sky, 0.36), text: t.skyText }
      : badge.tone === 'mint'
        ? { bg: t.mintSoft, border: hexAlpha(t.mint, 0.36), text: t.mintText }
        : badge.tone === 'amber'
          ? { bg: t.amberSoft, border: hexAlpha(t.amber, 0.36), text: t.amberText }
          : { bg: t.coralSoft, border: hexAlpha(t.coral, 0.36), text: t.coralText };

  return (
    <Animated.View
      testID={testId(GAME_ID, 'verdict-cue')}
      style={[
        styles.capsule,
        {
          backgroundColor: t.surface,
          borderColor: hexAlpha(palette.accent, t.dark ? 0.44 : 0.3),
          transform: [{ scale }],
        },
      ]}
      accessible
      accessibilityLabel={copy.accessibilityLabel}
      accessibilityLiveRegion="polite">
      {/* Quiet top accent line */}
      <View
        importantForAccessibility="no-hide-descendants"
        style={[styles.topBar, { pointerEvents: 'none', backgroundColor: palette.accent }]}
      />

      {/* Verdict header row */}
      <View style={styles.headerRow}>
        <View
          style={[
            styles.iconBadge,
            { backgroundColor: palette.accent },
          ]}
          importantForAccessibility="no-hide-descendants">
          <AppIcon
            name={copy.icon}
            size={16}
            color="#FFFFFF"
            testID={`status-icon-${copy.icon}`}
          />
        </View>
        <Text style={[styles.label, { color: t.ink }]}>{copy.label}</Text>
        <View
          style={[
            styles.bandPill,
            {
              backgroundColor: badgeColors.bg,
              borderColor: badgeColors.border,
            },
          ]}>
          <Text style={[styles.bandText, { color: badgeColors.text }]}>
            {badge.label}
          </Text>
        </View>
      </View>

      {/* Tabular JetBrainsMono millisecond readout */}
      {roundedMs !== null ? (
        <View
          style={[
            styles.readoutRow,
            {
              backgroundColor: palette.soft,
              borderColor: hexAlpha(palette.accent, t.dark ? 0.3 : 0.2),
            },
          ]}>
          <Text style={[styles.msValue, { color: t.ink }]}>{roundedMs}</Text>
          <Text style={[styles.msUnit, { color: palette.text }]}>ms</Text>
        </View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  capsule: {
    position: 'relative',
    alignSelf: 'stretch',
    minHeight: MIN_TOUCH_TARGET + 16,
    paddingHorizontal: Spacing.three,
    paddingTop: 14,
    paddingBottom: 14,
    borderRadius: 16,
    borderWidth: 1,
    gap: 10,
    overflow: 'hidden',
  },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 24,
    right: 24,
    height: 3,
    borderBottomLeftRadius: 3,
    borderBottomRightRadius: 3,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconBadge: {
    width: 30,
    height: 30,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    flex: 1,
    fontFamily: BrioFonts.display,
    fontWeight: '700',
    fontSize: 17,
    lineHeight: 21,
    letterSpacing: -0.15,
  },
  bandPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radii.pill,
    borderWidth: 1,
  },
  bandText: {
    fontFamily: BrioFonts.mono,
    fontWeight: '700',
    fontSize: 11,
    letterSpacing: 1.1,
  },
  readoutRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
  },
  msValue: {
    fontFamily: BrioFonts.mono,
    fontSize: 44,
    lineHeight: 50,
    fontWeight: '800',
    letterSpacing: -1.3,
    fontVariant: ['tabular-nums'],
  },
  msUnit: {
    fontFamily: BrioFonts.mono,
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
});
