/**
 * LegCompleteBeat — BRIO Joyful Between-Game Celebration Card for workout legs
 * 1..N-1.
 *
 * Floating bespoke 3D Pip celebration artwork with radial ConfettiBurst, bold
 * Manrope "Nice work!" headline, tabular score % / +XP / +Gems reward pills,
 * tactile Next Game preview card with its 3D world sculpture, chunky 3D
 * TactileButton "Continue" CTA, and quiet "Skip next" / "Take a break" actions.
 * Preserves all exported props, busy disabling, accessibility labels, and testIDs.
 */
import { ArrowRight, Check, Gem, Sparkles, Target } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import {
  Animated,
  Easing,
  Image,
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
import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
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
  /** Coins/gems earned for the completed leg, when > 0. */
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
            borderBottomColor: t.cardLip,
          },
        ]}>
        {/* Joyful Celebration Hero */}
        <View style={styles.heroBlock}>
          <View style={styles.artStage}>
            <ConfettiBurst trigger={burstTick} count={18} radius={96} />
            <FloatingBob amplitude={5} duration={2600}>
              <View
                style={[
                  styles.artFrame,
                  {
                    backgroundColor: t.dark ? '#2B2014' : '#FFF7E6',
                    borderColor: hexAlpha(t.amber, t.dark ? 0.45 : 0.35),
                    borderBottomColor: t.dark ? t.amberLip : hexAlpha(t.amber, 0.45),
                  },
                ]}>
                <Image
                  source={BRIO_ART.pipCelebrate}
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
              <Check size={16} color="#FFFFFF" strokeWidth={3.2} />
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

          {/* Reward Pills */}
          <View style={styles.rewardRow}>
            {statSummary.length > 0 ? (
              <View
                style={[
                  styles.rewardPill,
                  {
                    backgroundColor: t.primarySoft,
                    borderColor: hexAlpha(t.primary, t.dark ? 0.38 : 0.22),
                  },
                ]}>
                <Target size={13} color={t.primary} strokeWidth={2.5} />
                <Text
                  testID="workout-beat-score"
                  style={[
                    styles.rewardPillText,
                    { color: t.primarySoftText, fontFamily: BrioFonts.mono },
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
                  backgroundColor: t.mintSoft,
                  borderColor: hexAlpha(t.mint, t.dark ? 0.4 : 0.26),
                },
              ]}>
              <Sparkles size={13} color={t.mint} strokeWidth={2.5} />
              <Text
                style={[
                  styles.rewardPillText,
                  { color: t.mintText, fontFamily: BrioFonts.mono },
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
                    backgroundColor: t.amberSoft,
                    borderColor: hexAlpha(t.amber, t.dark ? 0.42 : 0.28),
                  },
                ]}>
                <Gem size={13} color={t.amber} strokeWidth={2.4} />
                <Text
                  style={[
                    styles.rewardPillText,
                    { color: t.amberText, fontFamily: BrioFonts.mono },
                  ]}>
                  +{currency} Gems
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
              backgroundColor: t.dark ? t.surfaceAlt : nextSwatch.soft,
              borderColor: nextSwatch.softBorder,
              borderBottomColor: t.dark
                ? hexAlpha(nextSwatch.accent, 0.36)
                : nextSwatch.softBorder,
            },
          ]}>
          <View
            style={[
              styles.nextWorldFrame,
              {
                backgroundColor: t.dark ? nextWorld.darkBg : nextWorld.pastelBg,
                borderColor: nextSwatch.softBorder,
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
                      backgroundColor: t.dark ? nextSwatch.soft : '#FFFFFF',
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
    borderRadius: 28,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: 22,
    paddingTop: 28,
    paddingBottom: 20,
    gap: 22,
    overflow: 'hidden',
  },
  heroBlock: {
    alignItems: 'center',
    gap: 8,
    width: '100%',
  },
  artStage: {
    width: 124,
    height: 120,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
    position: 'relative',
  },
  artFrame: {
    width: 108,
    height: 108,
    borderRadius: 30,
    borderWidth: 2,
    borderBottomWidth: 4,
    overflow: 'hidden',
  },
  artImage: {
    width: '100%',
    height: '100%',
  },
  checkSeal: {
    position: 'absolute',
    right: 4,
    bottom: 2,
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headline: {
    fontSize: 30,
    lineHeight: 35,
    fontWeight: '800',
    letterSpacing: -0.7,
    textAlign: 'center',
  },
  completedName: {
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.2,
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
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  rewardPillText: {
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  nextCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 14,
    borderRadius: 20,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    width: '100%',
  },
  nextWorldFrame: {
    width: 60,
    height: 60,
    borderRadius: 16,
    borderWidth: 1.5,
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
