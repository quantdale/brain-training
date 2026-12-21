/**
 * LegCompleteBeat — Joyful frosted stage-clear card for workout legs 1..N-1.
 *
 * Sculpted frosted `<TactileCard>` resting over the living game world,
 * gleaming `BRIO_ART.heroVictoryChest` relic emblem with `<FloatingBob>` and
 * `<ConfettiBurst />`, crisp "Nice work!" headline, jewel-tinted score / +XP /
 * +coins pills, painted Next Realm preview portal, physical 3D realm-tinted
 * `<TactileButton>` "Continue" CTA, and quiet "Skip next" / "Take a break"
 * actions. Preserves all exported props, busy disabling, accessibility labels,
 * and testIDs.
 */
import { ArrowRight, Check, Coins, Sparkles, Target } from 'lucide-react-native';
import { useEffect, useMemo } from 'react';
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
  TactileCard,
} from '@/brio/components';
import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { useReducedMotionSetting } from '@/components/sensory/reduced-motion-setting';
import { launchAnimation } from '@/components/ui/motion';
import { Motion, type DomainName } from '@/constants/theme';

export interface LegCompleteBeatProps {
  /** Completed game display name. */
  readonly completedGameName: string;
  /** Optional formatted score string (e.g. "420 pts"). */
  readonly scoreLabel?: string;
  /** Optional accuracy percentage 0..100 when genuinely reported by the game. */
  readonly accuracyPercent?: number | null;
  /** Optional composite normalized outcome (0..1) for honest celebration gating and Score display. */
  readonly normalizedResult?: number | null;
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
  normalizedResult,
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
  const mintOn = t.mintOn;
  const { reduceAnimations: prefersReducedMotion } = useReducedMotionSetting();
  const entrance = useMemo(
    () => new Animated.Value(prefersReducedMotion ? 1 : 0),
    [prefersReducedMotion],
  );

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

  // Honest outcome gating: celebrate with confetti & "Nice work!" only on
  // genuine strong runs (>= 0.65); lower/0% runs get calm, warm encouragement
  // without unearned confetti.
  const performanceRatio =
    normalizedResult !== null &&
    normalizedResult !== undefined &&
    Number.isFinite(normalizedResult)
      ? normalizedResult
      : accuracyPercent !== null &&
          accuracyPercent !== undefined &&
          Number.isFinite(accuracyPercent)
        ? accuracyPercent / 100
        : null;
  const isStrongRun = performanceRatio !== null && performanceRatio >= 0.65;

  const primaryPercentLabel =
    accuracyPercent !== null &&
    accuracyPercent !== undefined &&
    Number.isFinite(accuracyPercent)
      ? `${Math.round(accuracyPercent)}%`
      : normalizedResult !== null &&
          normalizedResult !== undefined &&
          Number.isFinite(normalizedResult)
        ? `Score ${Math.round(normalizedResult * 100)}%`
        : null;
  const dedupedScoreLabel =
    scoreLabel &&
    primaryPercentLabel &&
    scoreLabel.trim() === primaryPercentLabel.trim()
      ? null
      : (scoreLabel ?? null);
  const statSummary = [primaryPercentLabel, dedupedScoreLabel]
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
      <TactileCard
        padding={22}
        radius={26}
        backgroundColor={t.cardGlassStrong}
        style={styles.card}>
        <View accessibilityLiveRegion="polite" style={styles.cardInner}>
          {/* Honest Stage-Clear Hero (confetti gated strictly to >= 0.65 runs) */}
          <View style={styles.heroBlock}>
            <View
              style={[
                styles.stageClearPill,
                {
                  backgroundColor: isStrongRun ? t.mintSoft : t.surfaceAlt,
                  borderColor: isStrongRun
                    ? hexAlpha(t.mint, t.dark ? 0.42 : 0.28)
                    : t.border,
                },
              ]}>
              <Sparkles
                size={12}
                color={isStrongRun ? t.mintText : t.inkSecondary}
                strokeWidth={2.4}
              />
              <Text
                style={[
                  styles.stageClearText,
                  {
                    color: isStrongRun ? t.mintText : t.inkSecondary,
                    fontFamily: BrioFonts.display,
                  },
                ]}>
                {isStrongRun ? 'STAGE CLEAR' : 'STAGE COMPLETE'}
              </Text>
            </View>

            <View style={styles.artStage}>
              <View
                style={[
                  styles.artGlow,
                  {
                    backgroundColor: hexAlpha(
                      isStrongRun ? t.amber : nextWorld.accent,
                      t.dark ? 0.22 : 0.16,
                    ),
                  },
                ]}
              />
              {isStrongRun ? (
                <ConfettiBurst trigger={1} count={16} radius={86} />
              ) : null}
              <FloatingBob amplitude={3} duration={3400}>
                <View
                  style={[
                    styles.artFrame,
                    {
                      backgroundColor: t.surfaceAlt,
                      borderColor: hexAlpha(
                        isStrongRun ? t.amber : nextWorld.accent,
                        t.dark ? 0.52 : 0.44,
                      ),
                    },
                  ]}>
                  <Image
                    source={isStrongRun ? BRIO_ART.heroVictoryChest : nextWorld.art}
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
                <Check size={14} color={mintOn} strokeWidth={3} />
              </View>
            </View>

            <Text
              testID="workout-beat-headline"
              style={[
                isStrongRun ? styles.headline : styles.warmHeadline,
                { color: t.ink, fontFamily: BrioFonts.display },
              ]}>
              {isStrongRun
                ? 'Nice work!'
                : 'Stage complete — warmed up for the next one'}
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

            {/* Jewel-Tinted Reward Pills */}
            <View style={styles.rewardRow}>
              {statSummary.length > 0 ? (
                <View
                  style={[
                    styles.rewardPill,
                    {
                      backgroundColor: t.primarySoft,
                      borderColor: hexAlpha(t.primary, t.dark ? 0.36 : 0.24),
                    },
                  ]}>
                  <Target size={13} color={t.primarySoftText} strokeWidth={2.3} />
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
                    borderColor: hexAlpha(t.mint, t.dark ? 0.38 : 0.26),
                  },
                ]}>
                <Sparkles size={13} color={t.mintText} strokeWidth={2.3} />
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
                  <Coins size={13} color={t.amberText} strokeWidth={2.3} />
                  <Text
                    style={[
                      styles.rewardPillText,
                      { color: t.amberText, fontFamily: BrioFonts.mono },
                    ]}>
                    +{currency} coins
                  </Text>
                </View>
              ) : null}
            </View>
          </View>

          {/* Painted Next Realm Preview Card */}
          <View
            testID="workout-beat-up-next"
            style={[
              styles.nextCard,
              {
                backgroundColor: t.surfaceAlt,
                borderColor: nextSwatch.softBorder,
                borderBottomColor: t.cardLip,
              },
            ]}>
            <View
              style={[
                styles.nextWorldFrame,
                {
                  backgroundColor: t.dark ? nextWorld.darkBg : nextWorld.pastelBg,
                  borderColor: hexAlpha(nextWorld.accent, 0.45),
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
                    { color: t.inkMuted, fontFamily: BrioFonts.display },
                  ]}>
                  UP NEXT
                </Text>
                {nextDomainLabel ? (
                  <View
                    testID="workout-beat-next-domain"
                    style={[
                      styles.domainPill,
                      {
                        backgroundColor: nextSwatch.soft,
                        borderColor: nextSwatch.softBorder,
                      },
                    ]}>
                    <Text
                      style={[
                        styles.domainPillText,
                        { color: nextSwatch.softText, fontFamily: BrioFonts.display },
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

              <Text
                numberOfLines={1}
                style={[
                  styles.nextRealmTitle,
                  { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                ]}>
                {nextWorld.realmTitle}
              </Text>
            </View>
          </View>

          {/* Actions */}
          <View style={styles.actions}>
            <TactileButton
              testID="workout-continue-next-leg"
              label="Continue"
              tone={nextDomainTone ? 'custom' : 'primary'}
              fillColor={nextDomainTone ? nextWorld.accent : undefined}
              lipColor={nextDomainTone ? nextWorld.lip : undefined}
              inkColor="#FFFFFF"
              disabled={busy}
              rightIcon={
                <ArrowRight size={19} color="#FFFFFF" strokeWidth={2.6} />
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
      </TactileCard>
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
    overflow: 'hidden',
  },
  cardInner: {
    gap: 20,
  },
  heroBlock: {
    alignItems: 'center',
    gap: 8,
    width: '100%',
  },
  stageClearPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  stageClearText: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.9,
  },
  artStage: {
    width: 104,
    height: 104,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 2,
    position: 'relative',
  },
  artGlow: {
    position: 'absolute',
    width: 96,
    height: 96,
    borderRadius: 48,
  },
  artFrame: {
    width: 86,
    height: 86,
    borderRadius: 22,
    borderWidth: 2,
    overflow: 'hidden',
  },
  artImage: {
    width: '100%',
    height: '100%',
  },
  checkSeal: {
    position: 'absolute',
    right: 4,
    bottom: 4,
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
  warmHeadline: {
    fontSize: 21,
    lineHeight: 27,
    fontWeight: '700',
    letterSpacing: -0.3,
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
    marginTop: 4,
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
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  nextCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderBottomWidth: 2.5,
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
    gap: 3,
  },
  nextMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  upNextLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.8,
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
  nextRealmTitle: {
    fontSize: 12.5,
    fontWeight: '400',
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
