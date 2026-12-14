/**
 * SessionHeader — BRIO floating Duolingo × Brilliant game HUD strip.
 *
 * Crisp Manrope round counter (or custom leading node), glossy 10px
 * `<ShinyProgressBar>` in electric indigo, bold tabular JetBrainsMono score
 * pill, and a pinned trailing pause control that never wraps away from its
 * edge. Preserves all props, layout invariants, and testIDs.
 */

import { StyleSheet, Text, View } from 'react-native';

import { ShinyProgressBar } from '@/brio/components';
import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
import { Spacing } from '@/theme/tokens';

/** Round progress shown as a glossy progress bar in the HUD centre. */
export interface SessionProgress {
  /** Completed units (rounds answered). */
  value: number;
  /** Total units in the session. */
  total: number;
}

export interface SessionHeaderProps {
  /** Render the strip in stage (dark arena) presentation. */
  onStage?: boolean;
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
 * Floating game HUD strip with glossy progress bar and tactile score pill.
 */
export function SessionHeader({
  onStage = false,
  children,
  round,
  progress,
  score,
  scoreTestID,
  trailing,
}: SessionHeaderProps) {
  const t = useBrioTheme();
  const isDarkStage = onStage || t.dark;

  const stripBg = onStage
    ? 'rgba(24, 30, 52, 0.72)'
    : 'transparent';
  const stripBorder = onStage
    ? 'rgba(255, 255, 255, 0.12)'
    : 'transparent';
  const roundInk = isDarkStage ? 'rgba(245, 247, 255, 0.82)' : t.inkSecondary;
  const trackBg = onStage
    ? 'rgba(255, 255, 255, 0.18)'
    : t.track;
  const barColor = isDarkStage ? '#818CF8' : t.primary;
  const scorePillBg = onStage
    ? 'rgba(99, 102, 241, 0.24)'
    : t.primarySoft;
  const scorePillBorder = onStage
    ? 'rgba(129, 140, 248, 0.42)'
    : hexAlpha(t.primary, t.dark ? 0.42 : 0.2);
  const scoreInk = isDarkStage ? '#EEF2FF' : t.primarySoftText;

  return (
    <View
      style={[
        styles.strip,
        {
          backgroundColor: stripBg,
          borderColor: stripBorder,
          borderWidth: onStage ? 1 : 0,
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
              { color: roundInk, fontFamily: BrioFonts.display },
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
              height={10}
              color={barColor}
              trackColor={trackBg}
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
              },
            ]}>
            <Text
              numberOfLines={1}
              testID={scoreTestID}
              style={[
                styles.scoreText,
                { color: scoreInk, fontFamily: BrioFonts.mono },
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
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 18,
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
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: -0.1,
    fontVariant: ['tabular-nums'],
    flexShrink: 1,
  },
  progress: {
    flex: 1,
    minWidth: 64,
    justifyContent: 'center',
  },
  scorePill: {
    borderRadius: 999,
    borderWidth: 1.5,
    paddingHorizontal: 11,
    paddingVertical: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scoreText: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: -0.3,
    fontVariant: ['tabular-nums'],
  },
});
