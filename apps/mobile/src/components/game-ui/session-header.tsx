/**
 * SessionHeader — PRISM minimal floating HUD strip shared by every game.
 *
 * Zero heavy borders: whisper-quiet Manrope round readout (or custom leading
 * node), razor-thin smooth luminous progress track (`height: 4`), bold tabular
 * JetBrainsMono score readout, and a pinned trailing pause control that never
 * wraps away from its edge. Preserves all props, layout invariants, and testIDs.
 */

import { StyleSheet, Text, View } from 'react-native';

import { ProgressBar } from '@/components/ui/progress-bar';
import { PrismFonts, usePrismTheme } from '@/prism/theme';
import { Spacing } from '@/theme/tokens';

/** Round progress shown as a razor-thin bar in the HUD centre. */
export interface SessionProgress {
  /** Completed units (rounds answered). */
  value: number;
  /** Total units in the session. */
  total: number;
}

export interface SessionHeaderProps {
  /** Render the strip in stage (obsidian studio) presentation. */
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
 * Minimal floating HUD strip. Score carries the tabular numeric emphasis;
 * round readout and razor-thin progress track stay whisper-quiet.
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
  const p = usePrismTheme();
  const isDarkStage = onStage || p.dark;
  const stripBg = onStage
    ? 'rgba(255, 255, 255, 0.04)'
    : 'transparent';
  const roundInk = isDarkStage ? 'rgba(247, 248, 250, 0.62)' : p.inkSecondary;
  const scoreInk = isDarkStage ? '#F7F8FA' : p.ink;
  const trackBg = onStage
    ? 'rgba(255, 255, 255, 0.22)'
    : p.dark
      ? 'rgba(255, 255, 255, 0.14)'
      : 'rgba(17, 24, 39, 0.14)';

  return (
    <View
      style={[
        styles.strip,
        {
          backgroundColor: stripBg,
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
              { color: roundInk, fontFamily: PrismFonts.sans },
            ]}>
            {round}
          </Text>
        ) : null}

        {progress !== undefined && progress.total > 0 ? (
          <View style={styles.progress}>
            <ProgressBar
              value={Math.min(progress.value / progress.total, 1)}
              height={4}
              tone="accent"
              trackColor={trackBg}
              testID="session-progress"
              accessibilityLabel={`Round progress, ${progress.value} of ${progress.total}`}
            />
          </View>
        ) : null}

        {score !== undefined ? (
          <Text
            numberOfLines={1}
            testID={scoreTestID}
            style={[
              styles.scoreText,
              { color: scoreInk, fontFamily: PrismFonts.mono },
            ]}>
            {score}
          </Text>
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
    borderRadius: 16,
  },
  info: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 12,
  },
  trailing: {
    flexShrink: 0,
    flexGrow: 0,
  },
  roundText: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.2,
    fontVariant: ['tabular-nums'],
    flexShrink: 1,
  },
  progress: {
    flex: 1,
    minWidth: 64,
  },
  scoreText: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.3,
    fontVariant: ['tabular-nums'],
  },
});
