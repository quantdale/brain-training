/**
 * CORTEX Expedition Checkpoint Card — Inline Leg Complete Beat between
 * workout legs 1..N-1.
 *
 * Nocturnal observatory header with emerald/phosphor CHECKPOINT CLEARED stamp,
 * oversized tabular score/accuracy readout, tactile +XP and +Coins pills,
 * bespoke Nano Banana domain artwork preview for the upcoming room, and a
 * tactile 3D "Continue to Next Stop →" primary CTA.
 */
import { Check, Coins, Sparkles } from 'lucide-react-native';
import { useEffect, useMemo } from 'react';
import {
  Animated,
  Easing,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { launchAnimation } from '@/components/ui/motion';
import { Motion, Spacing, type DomainName } from '@/constants/theme';
import { CORTEX_DOMAIN_BY_KEY } from '@/reboot/artwork';
import { LiveSparkPulse, MonoLabel, TactileKey } from '@/reboot/primitives';
import { useCortexTheme } from '@/reboot/theme';
import { Fonts } from '@/theme/tokens';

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
  const p = useCortexTheme();
  const prefersReducedMotion = usePrefersReducedMotion();
  const entrance = useMemo(() => new Animated.Value(prefersReducedMotion ? 1 : 0), [prefersReducedMotion]);

  useEffect(() => {
    if (prefersReducedMotion) {
      entrance.setValue(1);
      return;
    }
    return launchAnimation(
      Animated.timing(entrance, {
        toValue: 1,
        duration: Motion.entrance,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    );
  }, [entrance, prefersReducedMotion]);

  const statSummary = [
    accuracyPercent !== null && accuracyPercent !== undefined
      ? `${Math.round(accuracyPercent)}%`
      : null,
    scoreLabel ?? null,
  ]
    .filter((part): part is string => part !== null && part.length > 0)
    .join(' · ');

  const nextDomainMeta = CORTEX_DOMAIN_BY_KEY[nextDomainTone ?? 'memory'];
  const nextDomainPigment = p.domains[nextDomainTone ?? 'memory'];

  return (
    <Animated.View
      testID={testID}
      style={[
        styles.root,
        {
          opacity: entrance,
          transform: [
            {
              translateY: entrance.interpolate({
                inputRange: [0, 1],
                outputRange: [16, 0],
              }),
            },
          ],
        },
      ]}>
      <View
        accessibilityLiveRegion="polite"
        style={[
          styles.card,
          {
            backgroundColor: p.vellum,
            borderColor: p.rule,
          },
        ]}>
        {/* Nocturnal Observatory Header */}
        <View
          style={[
            styles.observatoryHeader,
            {
              backgroundColor: p.stage,
              borderBottomColor: p.stageBorder,
            },
          ]}>
          <View style={styles.stampRow}>
            <View
              testID={`${testID}-check`}
              style={[
                styles.stampPill,
                {
                  backgroundColor: 'rgba(62, 224, 154, 0.14)',
                  borderColor: 'rgba(62, 224, 154, 0.36)',
                },
              ]}>
              <Check size={13} color={p.phosphor} strokeWidth={3} />
              <MonoLabel color={p.phosphor} size={10}>
                CHECKPOINT CLEARED
              </MonoLabel>
            </View>
            <LiveSparkPulse color={p.phosphor} size={6} />
          </View>

          <Text
            testID="workout-beat-game-name"
            style={[
              styles.completedTitle,
              {
                color: p.stageInk,
                fontFamily: Fonts.sans,
              },
            ]}>
            {completedGameName}
          </Text>

          <View style={styles.metricsRow}>
            {statSummary.length > 0 ? (
              <Text
                testID="workout-beat-score"
                style={[
                  styles.scoreHero,
                  {
                    color: p.phosphor,
                    fontFamily: Fonts.sans,
                  },
                ]}>
                {statSummary}
              </Text>
            ) : null}

            <View style={styles.pills}>
              <View
                testID="workout-beat-xp"
                style={[
                  styles.rewardPill,
                  {
                    backgroundColor: p.stageRaised,
                    borderColor: p.stageBorder,
                  },
                ]}>
                <Sparkles size={13} color={p.phosphor} strokeWidth={2.3} />
                <Text
                  style={[
                    styles.rewardPillText,
                    { color: p.stageInk, fontFamily: Fonts.mono },
                  ]}>
                  +{xp} XP
                </Text>
              </View>

              {currency > 0 ? (
                <View
                  testID="workout-beat-coins"
                  style={[
                    styles.rewardPill,
                    {
                      backgroundColor: 'rgba(245, 200, 66, 0.14)',
                      borderColor: 'rgba(245, 200, 66, 0.36)',
                    },
                  ]}>
                  <Coins size={13} color={p.brass} strokeWidth={2.3} />
                  <Text
                    style={[
                      styles.rewardPillText,
                      { color: p.brass, fontFamily: Fonts.mono },
                    ]}>
                    +{currency}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
        </View>

        {/* Body: Up Next Preview Banner + Actions */}
        <View style={styles.body}>
          <View
            testID="workout-beat-up-next"
            style={[
              styles.upNextBanner,
              {
                backgroundColor: p.field,
                borderColor: p.rule,
              },
            ]}>
            <View
              style={[
                styles.artworkFrame,
                { borderColor: nextDomainPigment.base },
              ]}>
              <Image
                source={nextDomainMeta.artwork}
                style={styles.artworkImage}
                resizeMode="cover"
                accessibilityIgnoresInvertColors
              />
            </View>

            <View style={styles.upNextCopy}>
              <View style={styles.upNextMetaRow}>
                <MonoLabel color={p.muted} size={10}>
                  UP NEXT · {nextDomainMeta.chapter}
                </MonoLabel>
                {nextDomainLabel ? (
                  <View
                    testID="workout-beat-next-domain"
                    style={[
                      styles.domainChip,
                      {
                        backgroundColor: nextDomainPigment.soft,
                      },
                    ]}>
                    <Text
                      style={[
                        styles.domainChipText,
                        {
                          color: nextDomainPigment.softText,
                          fontFamily: Fonts.mono,
                        },
                      ]}>
                      {nextDomainLabel}
                    </Text>
                  </View>
                ) : null}
              </View>

              <Text
                numberOfLines={2}
                style={[
                  styles.nextGameTitle,
                  {
                    color: p.ink,
                    fontFamily: Fonts.sans,
                  },
                ]}>
                {nextGameName}
              </Text>
            </View>
          </View>

          <View style={styles.actions}>
            <TactileKey
              testID="workout-continue-next-leg"
              label="Continue to Next Stop"
              trailing="→"
              variant="primary"
              disabled={busy}
              onPress={onContinue}
            />

            <View style={styles.secondaryActions}>
              {canSkipNext && onSkipNext ? (
                <Pressable
                  testID="workout-beat-skip-next"
                  disabled={busy}
                  onPress={onSkipNext}
                  accessibilityRole="button"
                  accessibilityHint={`Skip ${nextGameName} and move to the following leg`}
                  style={({ pressed }) => [
                    styles.subtleButton,
                    {
                      backgroundColor: pressed ? p.field : 'transparent',
                      borderColor: p.rule,
                      opacity: busy ? 0.45 : 1,
                    },
                  ]}>
                  <Text
                    style={[
                      styles.subtleButtonText,
                      { color: p.inkSecondary, fontFamily: Fonts.sans },
                    ]}>
                    Skip next
                  </Text>
                </Pressable>
              ) : null}

              <Pressable
                testID="workout-beat-exit"
                onPress={onExit}
                accessibilityRole="button"
                accessibilityHint="Exit workout and return to Today"
                style={({ pressed }) => [
                  styles.subtleButton,
                  {
                    backgroundColor: pressed ? p.field : 'transparent',
                    borderColor: 'transparent',
                  },
                ]}>
                <Text
                  style={[
                    styles.subtleButtonText,
                    { color: p.muted, fontFamily: Fonts.sans },
                  ]}>
                  Take a break
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'center',
    paddingVertical: Spacing.three,
  },
  card: {
    borderRadius: 22,
    borderWidth: 1,
    overflow: 'hidden',
  },
  observatoryHeader: {
    paddingHorizontal: 22,
    paddingTop: 20,
    paddingBottom: 22,
    borderBottomWidth: 1,
    gap: 12,
  },
  stampRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stampPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  completedTitle: {
    fontSize: 26,
    lineHeight: 30,
    fontWeight: '800',
    letterSpacing: -0.7,
  },
  metricsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 12,
    marginTop: 2,
  },
  scoreHero: {
    fontSize: 32,
    lineHeight: 36,
    fontWeight: '800',
    letterSpacing: -1,
    fontVariant: ['tabular-nums'],
  },
  pills: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rewardPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  rewardPillText: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.4,
    fontVariant: ['tabular-nums'],
  },
  body: {
    padding: 20,
    gap: 18,
  },
  upNextBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
  artworkFrame: {
    width: 64,
    height: 64,
    borderRadius: 12,
    borderWidth: 1.5,
    overflow: 'hidden',
  },
  artworkImage: {
    width: '100%',
    height: '100%',
  },
  upNextCopy: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  upNextMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
  },
  domainChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  domainChipText: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  nextGameTitle: {
    fontSize: 18,
    lineHeight: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  actions: {
    gap: 10,
  },
  secondaryActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 10,
  },
  subtleButton: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subtleButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
