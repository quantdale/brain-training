/**
 * LegCompleteBeat — PRISM Obsidian Transition Beat between workout legs 1..N-1.
 *
 * Dramatic full-height obsidian stage floating the next game's 3D optical glass
 * sculpture with radial AuraHalo, Instrument Serif game name, quiet completed
 * summary badge with tabular score/XP/Coins, and a luminous pill Continue CTA.
 * Preserves all props and testIDs.
 */
import { ArrowRight, Check, Coins, Sparkles } from 'lucide-react-native';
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
import { Motion, type DomainName } from '@/constants/theme';
import { PRISM_WORLD_BY_KEY } from '@/prism/artwork';
import { AuraHalo, LevitatingFloat } from '@/prism/juice';
import { LuminousButton, QuietLabel, SerifHeading } from '@/prism/primitives';
import { PrismFonts, hexAlpha, usePrismTheme } from '@/prism/theme';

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
  const p = usePrismTheme();
  const prefersReducedMotion = usePrefersReducedMotion();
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

  const nextWorld = PRISM_WORLD_BY_KEY[nextDomainTone ?? 'memory'];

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
          styles.stage,
          {
            backgroundColor: '#000000',
            borderColor: p.dark ? 'transparent' : 'rgba(12, 13, 17, 0.08)',
            borderWidth: p.dark ? 0 : 1,
          },
        ]}>
        {/* Quiet Completed Beat Summary */}
        <View style={styles.completedBlock}>
          <View
            testID={`${testID}-check`}
            style={[
              styles.completedBadge,
              {
                backgroundColor: 'rgba(52, 211, 153, 0.14)',
                borderColor: 'rgba(52, 211, 153, 0.34)',
              },
            ]}>
            <Check size={12} color="#34D399" strokeWidth={3} />
            <Text
              style={[
                styles.completedBadgeText,
                { fontFamily: PrismFonts.sans },
              ]}>
              Completed
            </Text>
          </View>

          <Text
            testID="workout-beat-game-name"
            numberOfLines={1}
            style={[
              styles.completedName,
              { fontFamily: PrismFonts.sans },
            ]}>
            {completedGameName}
          </Text>

          <View style={styles.rewardRow}>
            {statSummary.length > 0 ? (
              <Text
                testID="workout-beat-score"
                style={[
                  styles.scoreText,
                  { fontFamily: PrismFonts.mono },
                ]}>
                {statSummary}
              </Text>
            ) : null}

            <View
              testID="workout-beat-xp"
              style={styles.rewardChip}>
              <Sparkles size={12} color="#34D399" strokeWidth={2.2} />
              <Text
                style={[
                  styles.rewardChipText,
                  { color: '#F7F8FA', fontFamily: PrismFonts.mono },
                ]}>
                +{xp} XP
              </Text>
            </View>

            {currency > 0 ? (
              <View
                testID="workout-beat-coins"
                style={styles.rewardChip}>
                <Coins size={12} color="#FBBF24" strokeWidth={2.2} />
                <Text
                  style={[
                    styles.rewardChipText,
                    { color: '#FBBF24', fontFamily: PrismFonts.mono },
                  ]}>
                  +{currency}
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        {/* Floating Next Game 3D Sculpture Centerpiece */}
        <View testID="workout-beat-up-next" style={styles.centerpiece}>
          <View style={styles.sculptureWrap}>
            <AuraHalo
              color={nextWorld.glow}
              secondaryColor={nextWorld.secondaryGlow}
              size={250}
              intensity={0.44}
              style={StyleSheet.absoluteFill}
            />
            <LevitatingFloat amplitude={6} duration={3400}>
              <Image
                source={nextWorld.artwork}
                style={styles.sculptureImage}
                resizeMode="contain"
                accessibilityIgnoresInvertColors
              />
            </LevitatingFloat>
          </View>

          <View style={styles.nextMeta}>
            <View style={styles.nextMetaRow}>
              <QuietLabel color="rgba(247, 248, 250, 0.54)" size={11}>
                Up next
              </QuietLabel>
              {nextDomainLabel ? (
                <View
                  testID="workout-beat-next-domain"
                  style={[
                    styles.domainPill,
                    {
                      backgroundColor: hexAlpha(nextWorld.glow, 0.16),
                      borderColor: hexAlpha(nextWorld.glow, 0.36),
                    },
                  ]}>
                  <Text
                    style={[
                      styles.domainPillText,
                      { color: nextWorld.glow, fontFamily: PrismFonts.sans },
                    ]}>
                    {nextDomainLabel}
                  </Text>
                </View>
              ) : null}
            </View>

            <SerifHeading size={36} color="#F7F8FA" align="center">
              {nextGameName}
            </SerifHeading>
          </View>
        </View>

        {/* Actions */}
        <View style={styles.actions}>
          <LuminousButton
            testID="workout-continue-next-leg"
            label="Continue"
            variant="accent"
            accentColor="#FFFFFF"
            disabled={busy}
            trailing={<ArrowRight size={18} color="#050608" strokeWidth={2.2} />}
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
                    backgroundColor: pressed
                      ? 'rgba(255, 255, 255, 0.08)'
                      : 'transparent',
                    opacity: busy ? 0.45 : 1,
                  },
                ]}>
                <Text
                  style={[
                    styles.subtleButtonText,
                    { color: 'rgba(247, 248, 250, 0.72)', fontFamily: PrismFonts.sans },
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
                  backgroundColor: pressed
                    ? 'rgba(255, 255, 255, 0.08)'
                    : 'transparent',
                },
              ]}>
              <Text
                style={[
                  styles.subtleButtonText,
                  { color: 'rgba(247, 248, 250, 0.5)', fontFamily: PrismFonts.sans },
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
    paddingVertical: 12,
  },
  stage: {
    flex: 1,
    borderRadius: 32,
    paddingHorizontal: 24,
    paddingTop: 26,
    paddingBottom: 22,
    justifyContent: 'space-between',
    alignItems: 'center',
    overflow: 'hidden',
  },
  completedBlock: {
    alignItems: 'center',
    gap: 8,
    width: '100%',
  },
  completedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  completedBadgeText: {
    color: '#34D399',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  completedName: {
    color: 'rgba(247, 248, 250, 0.85)',
    fontSize: 16,
    fontWeight: '600',
    letterSpacing: -0.2,
  },
  rewardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 2,
  },
  scoreText: {
    color: '#F7F8FA',
    fontSize: 16,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  rewardChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  rewardChipText: {
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  centerpiece: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    width: '100%',
    paddingVertical: 12,
  },
  sculptureWrap: {
    width: 220,
    height: 220,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sculptureImage: {
    width: 196,
    height: 196,
  },
  nextMeta: {
    alignItems: 'center',
    gap: 10,
    width: '100%',
  },
  nextMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  domainPill: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  domainPillText: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.3,
  },
  actions: {
    width: '100%',
    gap: 12,
  },
  secondaryActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 14,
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
    fontWeight: '600',
  },
});
