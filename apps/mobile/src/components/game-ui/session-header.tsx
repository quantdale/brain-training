/**
 * SessionHeader — Floating sculpted game HUD strip.
 *
 * Translucent frosted HUD pill floating over each game's painted realm biome:
 * crisp Manrope round counter (or custom leading node), luminous 8px
 * `<ShinyProgressBar>`, jewel-styled tabular JetBrainsMono score pill, and a
 * pinned trailing pause control that never wraps away from its edge.
 * Preserves all props, layout invariants, and testIDs.
 */

import { StyleSheet, Text, View } from 'react-native';

import { ShinyProgressBar } from '@/brio/components';
import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
import { Spacing } from '@/theme/tokens';

/** Round progress shown as a luminous progress bar in the HUD centre. */
export interface SessionProgress {
  /** Completed units (rounds answered). */
  value: number;
  /** Total units in the session. */
  total: number;
}

export interface SessionHeaderProps {
  /** Render the strip in stage presentation. */
  onStage?: boolean;
  /** Optional realm accent colour for the luminous progress meter. */
  accentColor?: string;
  /** Custom leading content (round chip, exit control). Wins over `round`. */
  children?: React.ReactNode;
  /** Plain round label, e.g. `Round 3 of 12`. */
  round?: string;
  /** Session progress; renders the centre bar when provided. */
  progress?: SessionProgress;
  /** Formatted score, rendered as the HUD's right-hand metric. */
  score?: string;
  /**
   * testID for the score metric. Game-screen suites and the automation harness
   * address `<gameId>.score`, so the host passes it through.
   */
  scoreTestID?: string;
  /** Rendered at the right edge (the pause control). */
  trailing?: React.ReactNode;
}

/**
 * Floating translucent game HUD strip with luminous progress bar and jewel score pill.
 */
export function SessionHeader({
  onStage = false,
  accentColor,
  children,
  round,
  progress,
  score,
  scoreTestID,
  trailing,
}: SessionHeaderProps) {
  const t = useBrioTheme();

  const stripBg = onStage ? t.cardGlassStrong : t.cardGlass;
  const barColor = accentColor ?? t.primary;
  const scorePillBg = t.amberSoft;
  const scorePillBorder = hexAlpha(t.amber, t.dark ? 0.44 : 0.36);
  const scorePillLip = hexAlpha(t.amberLip, t.dark ? 0.56 : 0.38);

  return (
    <View
      style={[
        styles.strip,
        {
          backgroundColor: stripBg,
          borderColor: t.border,
          borderBottomColor: t.cardLip,
          boxShadow: t.dark
            ? '0 8px 22px rgba(4, 7, 22, 0.38)'
            : '0 6px 18px rgba(56, 40, 24, 0.08)',
        },
      ]}>
      <View style={styles.info}>
        {children !== undefined ? (
          children
        ) : round !== undefined ? (
          <Text
            numberOfLines={1}
            style={[
              styles.roundText,
              { color: t.ink, fontFamily: BrioFonts.display },
            ]}>
            {round}
          </Text>
        ) : null}

        {progress !== undefined && progress.total > 0 ? (
          <View
            style={styles.progress}
            testID="session-progress"
            accessibilityRole="progressbar"
            accessibilityLabel={`Round progress, ${progress.value} of ${progress.total}`}
            accessibilityValue={{
              min: 0,
              max: progress.total,
              now: Math.min(progress.value, progress.total),
            }}>
            <ShinyProgressBar
              progress={Math.min(progress.value / progress.total, 1)}
              height={8}
              color={barColor}
              trackColor={t.track}
            />
          </View>
        ) : null}

        {score !== undefined ? (
          <View
            style={[
              styles.scorePill,
              {
                backgroundColor: scorePillBg,
                borderColor: scorePillBorder,
                borderBottomColor: scorePillLip,
              },
            ]}>
            <Text
              numberOfLines={1}
              testID={scoreTestID}
              style={[
                styles.scoreText,
                { color: t.amberText, fontFamily: BrioFonts.monoBold },
              ]}>
              {score}
            </Text>
          </View>
        ) : null}
      </View>

      {trailing !== undefined ? (
        <View style={styles.trailing} testID="session-header-trailing">
          {trailing}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  strip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.twoHalf,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 18,
    borderWidth: 1,
    borderBottomWidth: 2,
  },
  info: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
  },
  trailing: {
    flexShrink: 0,
    flexGrow: 0,
  },
  roundText: {
    fontSize: 13.5,
    fontWeight: '700',
    letterSpacing: -0.1,
    fontVariant: ['tabular-nums'],
    flexShrink: 1,
  },
  progress: {
    flex: 1,
    minWidth: 68,
    justifyContent: 'center',
  },
  scorePill: {
    borderRadius: 999,
    borderWidth: 1,
    borderBottomWidth: 2,
    paddingHorizontal: 11,
    paddingVertical: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scoreText: {
    fontSize: 13.5,
    fontWeight: '800',
    letterSpacing: -0.2,
    fontVariant: ['tabular-nums'],
  },
});
