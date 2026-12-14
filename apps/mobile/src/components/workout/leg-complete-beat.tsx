/**
 * LegCompleteBeat — Calm Elevate Between-Game Beat Card for workout legs 1..N-1.
 *
 * Serene ceramic `BRIO_ART.heroVictoryChest` emblem (1px hairline border),
 * subtle `<ConfettiBurst />`, crisp Manrope "Nice work!" headline, quiet
 * tabular score % / +XP / +coins pills, hairline Next Game preview card, poised
 * `<TactileButton>` "Continue" CTA, and quiet "Skip next" / "Take a break"
 * actions. Preserves all exported props, busy disabling, accessibility labels,
 * and testIDs.
 */
import { ArrowRight, Check, Coins, Sparkles, Target } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import {
  Animated,
  Easing,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { BRIO_ART, getBrioWorldByKey } from '@/brio/artwork';
import {
  ConfettiBurst,
  FloatingBob,
  TactileButton,
} from '@/brio/components';
import { BrioFonts, useBrioTheme } from '@/brio/theme';
import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { launchAnimation } from '@/components/ui/motion';
import { Motion, type DomainName } from '@/constants/theme';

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
  const t = useBrioTheme();
  const mintOn = (t as { mintOn?: string }).mintOn ?? '#FFFFFF';
  const prefersReducedMotion = usePrefersReducedMotion();
  const [burstTick, setBurstTick] = useState(0);
  const entrance = useMemo(
    () => new Animated.Value(prefersReducedMotion ? 1 : 0),
    [prefersReducedMotion],
  );

  useEffect(() => {
    setBurstTick(1);
  }, []);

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
        useNativeDriver: Platform.OS !== 'web',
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

  const nextDomainKey: DomainName = nextDomainTone ?? 'memory';
  const nextWorld = getBrioWorldByKey(nextDomainKey);
  const nextSwatch = t.domains[nextDomainKey];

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
            backgroundColor: t.surface,
            borderColor: t.border,
          },
        ]}>
        {/* Serene Milestone Hero */}
        <View style={styles.heroBlock}>
          <View style={styles.artStage}>
            <ConfettiBurst trigger={burstTick} count={10} radius={72} />
            <FloatingBob amplitude={2.5} duration={3600}>
              <View
                style={[
                  styles.artFrame,
                  {
                    backgroundColor: t.surfaceAlt,
                    borderColor: t.border,
                  },
                ]}>
                <Image
                  source={BRIO_ART.heroVictoryChest}
                  style={styles.artImage}
                  resizeMode="cover"
                  accessibilityIgnoresInvertColors
                />
              </View>
            </FloatingBob>

            <View
              testID={`${testID}-check`}
              style={[
                styles.checkSeal,
                {
                  backgroundColor: t.mint,
                  borderColor: t.surface,
                },
              ]}>
              <Check size={14} color={mintOn} strokeWidth={2.8} />
            </View>
          </View>

          <Text
            style={[
              styles.headline,
              { color: t.ink, fontFamily: BrioFonts.display },
            ]}>
            Nice work!
          </Text>

          <Text
            testID="workout-beat-game-name"
            numberOfLines={1}
            style={[
              styles.completedName,
              { color: t.inkSecondary, fontFamily: BrioFonts.sans },
            ]}>
            {completedGameName}
          </Text>

          {/* Quiet Reward Pills */}
          <View style={styles.rewardRow}>
            {statSummary.length > 0 ? (
              <View
                style={[
                  styles.rewardPill,
                  {
                    backgroundColor: t.surfaceAlt,
                    borderColor: t.border,
                  },
                ]}>
                <Target size={13} color={t.primary} strokeWidth={2.2} />
                <Text
                  testID="workout-beat-score"
                  style={[
                    styles.rewardPillText,
                    { color: t.ink, fontFamily: BrioFonts.mono },
                  ]}>
                  {statSummary}
                </Text>
              </View>
            ) : null}

            <View
              testID="workout-beat-xp"
              style={[
                styles.rewardPill,
                {
                  backgroundColor: t.surfaceAlt,
                  borderColor: t.border,
                },
              ]}>
              <Sparkles size={13} color={t.mint} strokeWidth={2.2} />
              <Text
                style={[
                  styles.rewardPillText,
                  { color: t.ink, fontFamily: BrioFonts.mono },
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
                    backgroundColor: t.surfaceAlt,
                    borderColor: t.border,
                  },
                ]}>
                <Coins size={13} color={t.amber} strokeWidth={2.2} />
                <Text
                  style={[
                    styles.rewardPillText,
                    { color: t.ink, fontFamily: BrioFonts.mono },
                  ]}>
                  +{currency} coins
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        {/* Next Game Preview Card */}
        <View
          testID="workout-beat-up-next"
          style={[
            styles.nextCard,
            {
              backgroundColor: t.surfaceAlt,
              borderColor: t.border,
            },
          ]}>
          <View
            style={[
              styles.nextWorldFrame,
              {
                backgroundColor: t.dark ? nextWorld.darkBg : nextWorld.pastelBg,
                borderColor: t.border,
              },
            ]}>
            <Image
              source={nextWorld.art}
              style={styles.nextWorldArt}
              resizeMode="cover"
              accessibilityIgnoresInvertColors
            />
          </View>

          <View style={styles.nextInfo}>
            <View style={styles.nextMetaRow}>
              <Text
                style={[
                  styles.upNextLabel,
                  { color: t.inkMuted, fontFamily: BrioFonts.sans },
                ]}>
                UP NEXT
              </Text>
              {nextDomainLabel ? (
                <View
                  testID="workout-beat-next-domain"
                  style={[
                    styles.domainPill,
                    {
                      backgroundColor: t.dark ? nextSwatch.soft : t.surface,
                      borderColor: nextSwatch.softBorder,
                    },
                  ]}>
                  <Text
                    style={[
                      styles.domainPillText,
                      { color: nextSwatch.softText, fontFamily: BrioFonts.sans },
                    ]}>
                    {nextDomainLabel}
                  </Text>
                </View>
              ) : null}
            </View>

            <Text
              numberOfLines={2}
              style={[
                styles.nextGameName,
                { color: t.ink, fontFamily: BrioFonts.display },
              ]}>
              {nextGameName}
            </Text>
          </View>
        </View>

        {/* Actions */}
        <View style={styles.actions}>
          <TactileButton
            testID="workout-continue-next-leg"
            label="Continue"
            tone="primary"
            disabled={busy}
            rightIcon={
              <ArrowRight size={19} color={t.primaryOn} strokeWidth={2.6} />
            }
            onPress={onContinue}
          />

          <View style={styles.secondaryActions}>
            {canSkipNext && onSkipNext ? (
              <Pressable
                testID="workout-beat-skip-next"
                disabled={busy}
                onPress={onSkipNext}
                accessibilityRole="button"
                accessibilityState={{ disabled: busy }}
                accessibilityHint={`Skip ${nextGameName} and move to the following leg`}
                style={({ pressed }) => [
                  styles.subtleButton,
                  {
                    backgroundColor: pressed ? t.surfaceAlt : 'transparent',
                    opacity: busy ? 0.45 : 1,
                  },
                ]}>
                <Text
                  style={[
                    styles.subtleButtonText,
                    { color: t.inkSecondary, fontFamily: BrioFonts.sans },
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
                  backgroundColor: pressed ? t.surfaceAlt : 'transparent',
                },
              ]}>
              <Text
                style={[
                  styles.subtleButtonText,
                  { color: t.inkMuted, fontFamily: BrioFonts.sans },
                ]}>
                Take a break
              </Text>
            </Pressable>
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
    paddingVertical: 10,
  },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 22,
    paddingTop: 26,
    paddingBottom: 20,
    gap: 20,
    overflow: 'hidden',
  },
  heroBlock: {
    alignItems: 'center',
    gap: 8,
    width: '100%',
  },
  artStage: {
    width: 98,
    height: 98,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
    position: 'relative',
  },
  artFrame: {
    width: 84,
    height: 84,
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
  },
  artImage: {
    width: '100%',
    height: '100%',
  },
  checkSeal: {
    position: 'absolute',
    right: 2,
    bottom: 2,
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headline: {
    fontSize: 28,
    lineHeight: 33,
    fontWeight: '800',
    letterSpacing: -0.6,
    textAlign: 'center',
  },
  completedName: {
    fontSize: 15,
    fontWeight: '600',
    letterSpacing: -0.15,
    textAlign: 'center',
  },
  rewardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 6,
  },
  rewardPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  rewardPillText: {
    fontSize: 12.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  nextCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    width: '100%',
  },
  nextWorldFrame: {
    width: 56,
    height: 56,
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  nextWorldArt: {
    width: '100%',
    height: '100%',
  },
  nextInfo: {
    flex: 1,
    gap: 5,
  },
  nextMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  upNextLabel: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
    textTransform: 'uppercase',
  },
  domainPill: {
    paddingHorizontal: 9,
    paddingVertical: 2.5,
    borderRadius: 999,
    borderWidth: 1,
  },
  domainPillText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  nextGameName: {
    fontSize: 19,
    lineHeight: 23,
    fontWeight: '800',
    letterSpacing: -0.35,
  },
  actions: {
    width: '100%',
    gap: 10,
  },
  secondaryActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 12,
  },
  subtleButton: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 16,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subtleButtonText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
