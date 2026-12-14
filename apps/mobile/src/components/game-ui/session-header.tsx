/**
 * SessionHeader — CORTEX observatory instrument strip shared by every game.
 *
 * One compact architectural strip: monospaced round indicator (or custom
 * game-supplied leading node), phosphor/emerald progress rail, bold tabular
 * score readout, and a pinned trailing pause control that never wraps away
 * from its edge. Preserves all props and testIDs.
 */

import { StyleSheet, Text, View } from 'react-native';

import { ProgressBar } from '@/components/ui/progress-bar';
import { useCortexTheme } from '@/reboot/theme';
import { Fonts, Spacing } from '@/theme/tokens';

/** Round progress shown as a segmented bar in the HUD centre. */
export interface SessionProgress {
  /** Completed units (rounds answered). */
  value: number;
  /** Total units in the session. */
  total: number;
}

export interface SessionHeaderProps {
  /** Render the strip in stage (nocturnal observatory) presentation. */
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
 * Observatory instrument bar. Score carries the numeric emphasis; round label
 * and progress rail stay quiet and architectural.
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
  const p = useCortexTheme();
  const barBg = onStage ? p.stageRaised : p.vellum;
  const barBorder = onStage ? p.stageBorder : p.rule;
  const roundInk = onStage ? p.stageMuted : p.muted;
  const scoreInk = onStage ? p.phosphor : p.ink;
  const trackBg = onStage ? 'rgba(216, 255, 90, 0.14)' : p.field;

  return (
    <View
      style={[
        styles.strip,
        {
          backgroundColor: barBg,
          borderColor: barBorder,
        },
      ]}>
      <View style={styles.info}>
        {children !== undefined ? (
          children
        ) : round !== undefined ? (
          <View
            style={[
              styles.roundPlate,
              {
                backgroundColor: onStage ? p.stage : p.field,
                borderColor: barBorder,
              },
            ]}>
            <Text
              numberOfLines={1}
              style={[
                styles.roundText,
                { color: roundInk, fontFamily: Fonts.mono },
              ]}>
              {round}
            </Text>
          </View>
        ) : null}

        {progress !== undefined && progress.total > 0 ? (
          <View style={styles.progress}>
            <ProgressBar
              value={Math.min(progress.value / progress.total, 1)}
              height={7}
              tone="success"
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
              { color: scoreInk, fontFamily: Fonts.mono },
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
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    borderWidth: 1,
  },
  info: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.two,
  },
  trailing: {
    flexShrink: 0,
    flexGrow: 0,
  },
  roundPlate: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    flexShrink: 1,
  },
  roundText: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    fontVariant: ['tabular-nums'],
  },
  progress: {
    flex: 1,
    minWidth: 64,
  },
  scoreText: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.2,
    fontVariant: ['tabular-nums'],
  },
});
