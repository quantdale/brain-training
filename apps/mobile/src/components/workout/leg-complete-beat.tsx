/**
 * Inline Leg Complete Beat between workout legs 1..N-1 (Change 083 / Task 1.4).
 *
 * Replaces pushing standalone Results or returning to Home between legs.
 * Uses `useFadeSlideIn` (ADR-0008, respecting `reduceAnimations`), shows the
 * completed leg's tabular accuracy/score and +XP pill, previews "Up Next"
 * with its domain badge, and offers a single primary "Continue →" pill CTA
 * plus a subtle "Take a break" exit link.
 */
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { AppIcon, Badge, Button, Card } from '@/components/ui';
import { useFadeSlideIn } from '@/components/ui/motion';
import { Radii, Spacing, type DomainName } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const AnimatedView = Animated?.View ?? View;

export interface LegCompleteBeatProps {
  /** Completed game display name. */
  readonly completedGameName: string;
  /** Optional formatted score string (e.g. "420 pts"). */
  readonly scoreLabel?: string;
  /** Optional accuracy/normalized percentage 0..100. */
  readonly accuracyPercent?: number | null;
  /** XP earned for the completed leg. */
  readonly xp: number;
  /** Coins earned for the completed leg, when > 0. */
  readonly currency?: number;
  /** Next leg game display name. */
  readonly nextGameName: string;
  /** Next leg domain display label (e.g. "Math"). */
  readonly nextDomainLabel?: string;
  /** Next leg domain theme tone key (e.g. "math"). */
  readonly nextDomainTone?: DomainName;
  /** Advance directly into the next leg inside `/workout/[key]`. */
  readonly onContinue: () => void;
  /** Whether the upcoming leg can still be skipped. */
  readonly canSkipNext?: boolean;
  /** Optional handler to skip the upcoming leg when skips remain. */
  readonly onSkipNext?: () => void;
  /** Disables forward/skip actions while an async workout mutation is in flight. */
  readonly busy?: boolean;
  /** Pause/leave the workout cleanly (completed legs stay saved). */
  readonly onExit: () => void;
  readonly testID?: string;
}

export function LegCompleteBeat({
  completedGameName,
  scoreLabel,
  accuracyPercent,
  xp,
  currency = 0,
  nextGameName,
  nextDomainLabel,
  nextDomainTone,
  onContinue,
  canSkipNext = false,
  onSkipNext,
  busy = false,
  onExit,
  testID = 'workout-leg-complete-beat',
}: LegCompleteBeatProps) {
  const theme = useTheme();
  const { animatedStyle } = useFadeSlideIn(true, 14);

  const statSummary = [
    accuracyPercent !== null && accuracyPercent !== undefined
      ? `${Math.round(accuracyPercent)}%`
      : null,
    scoreLabel ?? null,
  ]
    .filter((part): part is string => part !== null && part.length > 0)
    .join(' · ');

  return (
    <AnimatedView
      style={[styles.root, animatedStyle as StyleProp<ViewStyle>]}
      testID={testID}>
      <Card
        variant="raised"
        padding="lg"
        style={styles.card}
        accessibilityLiveRegion="polite">
        <View style={styles.headerRow}>
          <View
            style={[
              styles.checkBadge,
              { backgroundColor: theme.successSoft },
            ]}
            testID={`${testID}-check`}>
            <AppIcon name="check" size={22} color={theme.successSoftText} />
          </View>
          <View style={styles.headerText}>
            <ThemedText type="eyebrow" themeColor="successText">
              Leg complete
            </ThemedText>
            <ThemedText type="headline" testID="workout-beat-game-name">
              {completedGameName}
            </ThemedText>
          </View>
        </View>

        <View style={styles.metricsRow}>
          {statSummary.length > 0 ? (
            <ThemedText
              type="numeral"
              themeColor="text"
              testID="workout-beat-score"
              style={styles.tabular}>
              {statSummary}
            </ThemedText>
          ) : null}
          <View style={styles.pills}>
            <Badge
              label={`+${xp} XP`}
              tone="xp"
              size="md"
              testID="workout-beat-xp"
            />
            {currency > 0 ? (
              <Badge
                label={`+${currency}`}
                tone="currency"
                size="md"
                icon={<AppIcon name="coins" size={14} color={theme.currencySoftText} />}
                testID="workout-beat-coins"
              />
            ) : null}
          </View>
        </View>

        <View
          style={[
            styles.upNextBox,
            {
              backgroundColor: theme.surfaceSunken,
              borderColor: theme.border,
            },
          ]}
          testID="workout-beat-up-next">
          <View style={styles.upNextText}>
            <ThemedText type="label" themeColor="text">
              Up Next: {nextGameName}
            </ThemedText>
          </View>
          {nextDomainLabel ? (
            <Badge
              label={nextDomainLabel}
              tone={nextDomainTone ?? 'accent'}
              size="sm"
              testID="workout-beat-next-domain"
            />
          ) : null}
        </View>

        <View style={styles.actions}>
          <Button
            testID="workout-continue-next-leg"
            label="Continue →"
            size="lg"
            disabled={busy}
            onPress={onContinue}
            accessibilityHint={`Continue to ${nextGameName}`}
          />
          {canSkipNext && onSkipNext ? (
            <Button
              testID="workout-beat-skip-next"
              label="Skip next"
              variant="secondary"
              size="sm"
              disabled={busy}
              onPress={onSkipNext}
              accessibilityHint={`Skip ${nextGameName} and move to the following leg`}
            />
          ) : null}
          <Button
            testID="workout-beat-exit"
            label="Take a break"
            variant="ghost"
            size="sm"
            onPress={onExit}
            accessibilityHint="Exit workout and return to Today"
          />
        </View>
      </Card>
    </AnimatedView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'center',
    paddingVertical: Spacing.three,
  },
  card: {
    gap: Spacing.three,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.twoHalf,
  },
  checkBadge: {
    width: 44,
    height: 44,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: {
    flex: 1,
    gap: Spacing.half,
  },
  metricsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  pills: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.oneHalf,
  },
  upNextBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.twoHalf,
    borderRadius: Radii.medium,
    borderWidth: StyleSheet.hairlineWidth,
  },
  upNextText: {
    flex: 1,
    gap: Spacing.half,
  },
  actions: {
    gap: Spacing.oneHalf,
    marginTop: Spacing.one,
  },
});
