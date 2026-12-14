/**
 * TriggerButton — "Kinetic Reflex Reactor" tap target for Reaction Time.
 *
 * A large sculptural circular instrument housed inside a nocturnal precision
 * bezel (`p.stage`):
 * - Wait (`active=false`): dual concentric animated sonar tension rings and
 *   `ARMED · HOLD STILL` core — byte-identical between Go and No-Go trials so
 *   nothing ever leaks the upcoming stimulus class.
 * - GO (`active=true, hold=false`): explosive phosphor-lime shockwave burst,
 *   12 radial SVG burst ticks, spring-popped reactor core (`GO! · STRIKE NOW!`).
 * - HOLD (`active=true, hold=true`): unmistakable crimson hazard chevron ring,
 *   bold `✕` + `HOLD FIRE` warning face.
 *
 * Preserves exact `onPressIn` deduplication and monotonic timing contract.
 */
import { memo, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';

import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { ThemedText } from '@/components/themed-text';
import { Elevation, Spacing } from '@/constants/theme';
import { useCortexTheme } from '@/reboot/theme';

export interface TriggerButtonProps {
  /** True when the GO signal is displayed (accent/danger fill + label). */
  active: boolean;
  /** True on NO-GO trials: danger fill + ✕ marker; the player must withhold. */
  hold?: boolean;
  disabled?: boolean;
  /** Stable tap handler (memoized button skips re-renders). */
  onPress: () => void;
  /** Semantic testID of the trigger surface. */
  testID: string;
}

const SVG_SIZE = 228;
const CENTER = SVG_SIZE / 2;
const OUTER_R = 104;
const INNER_R = 92;
const CORE_SIZE = 164;

const BURST_TICKS = Array.from({ length: 12 }, (_, i) => {
  const angle = (i * 30 * Math.PI) / 180;
  return {
    x1: CENTER + Math.cos(angle) * 90,
    y1: CENTER + Math.sin(angle) * 90,
    x2: CENTER + Math.cos(angle) * 108,
    y2: CENTER + Math.sin(angle) * 108,
  };
});

const HAZARD_FILL = '#D93829';
const HAZARD_LIP = '#841B11';
const HAZARD_INK = '#FFF7F5';

export const TriggerButton = memo(function TriggerButton({
  active,
  hold = false,
  disabled = false,
  onPress,
  testID,
}: TriggerButtonProps) {
  const p = useCortexTheme();
  const reducedMotion = usePrefersReducedMotion();
  // Deduplicate physical press-down (`onPressIn`) followed by finger-lift
  // (`onPress`) while preserving `onPress` fallback for accessibility/tests.
  const pressInHandledRef = useRef(false);

  const [coreScale] = useState(() => new Animated.Value(1));
  const [sonarA] = useState(() => new Animated.Value(0));
  const [sonarB] = useState(() => new Animated.Value(0));
  const [shockScale] = useState(() => new Animated.Value(0.85));
  const [shockOpacity] = useState(() => new Animated.Value(0));

  useEffect(() => {
    pressInHandledRef.current = false;
  }, [active, hold]);

  // Dual concentric sonar tension rings during wait; explosive shockwave &
  // spring pop on GO/HOLD reveal. Respects reduced motion.
  useEffect(() => {
    if (reducedMotion || disabled) {
      coreScale.setValue(1);
      sonarA.setValue(0);
      sonarB.setValue(0);
      shockScale.setValue(1);
      shockOpacity.setValue(0);
      return;
    }

    if (!active) {
      shockOpacity.setValue(0);
      coreScale.setValue(1);
      sonarA.setValue(0);
      sonarB.setValue(0);

      const waveA = Animated.loop(
        Animated.timing(sonarA, {
          toValue: 1,
          duration: 1800,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      );
      const waveB = Animated.loop(
        Animated.sequence([
          Animated.delay(900),
          Animated.timing(sonarB, {
            toValue: 1,
            duration: 1800,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ]),
      );
      const breathe = Animated.loop(
        Animated.sequence([
          Animated.timing(coreScale, {
            toValue: 1.025,
            duration: 900,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(coreScale, {
            toValue: 0.975,
            duration: 900,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ]),
      );

      waveA.start();
      waveB.start();
      breathe.start();
      return () => {
        waveA.stop();
        waveB.stop();
        breathe.stop();
      };
    }

    // Active reveal: crisp spring snap + shockwave ring burst
    coreScale.setValue(0.88);
    shockScale.setValue(0.82);
    shockOpacity.setValue(0.9);
    const reveal = Animated.parallel([
      Animated.spring(coreScale, {
        toValue: 1,
        friction: 5,
        tension: 240,
        useNativeDriver: true,
      }),
      Animated.timing(shockScale, {
        toValue: 1.48,
        duration: 420,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(shockOpacity, {
        toValue: 0,
        duration: 420,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    ]);
    reveal.start();
    return () => {
      reveal.stop();
    };
  }, [active, disabled, reducedMotion, coreScale, sonarA, sonarB, shockScale, shockOpacity]);

  // Crucially, when `active` is false, `isGo` and `isHold` are both false so
  // wait-phase visuals and accessibility text are byte-identical across Go and
  // No-Go trials.
  const isGo = active && !hold;
  const isHold = active && hold;

  const housingBorder = isGo ? p.phosphor : isHold ? HAZARD_FILL : p.stageBorder;
  const coreBg = isGo ? p.phosphor : isHold ? HAZARD_FILL : p.stageRaised;
  const coreLip = isGo
    ? p.dark
      ? '#7FA11E'
      : '#76961A'
    : isHold
      ? HAZARD_LIP
      : '#060B0A';
  const coreBorder = isGo
    ? 'rgba(255, 255, 255, 0.5)'
    : isHold
      ? 'rgba(255, 230, 224, 0.45)'
      : 'rgba(244, 237, 224, 0.16)';
  const ringStroke = isGo ? p.phosphor : isHold ? HAZARD_FILL : p.brass;

  const sonarAScale = sonarA.interpolate({ inputRange: [0, 1], outputRange: [0.88, 1.38] });
  const sonarAOpacity = sonarA.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 0.48, 0] });
  const sonarBScale = sonarB.interpolate({ inputRange: [0, 1], outputRange: [0.88, 1.38] });
  const sonarBOpacity = sonarB.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 0.42, 0] });

  const handlePressIn = () => {
    pressInHandledRef.current = true;
    onPress();
  };

  const handlePress = () => {
    if (pressInHandledRef.current) {
      pressInHandledRef.current = false;
      return;
    }
    onPress();
  };

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={
        isGo ? 'GO — tap now' : isHold ? 'NO-GO — do not tap' : 'Wait for signal'
      }
      accessibilityState={{ disabled, busy: false }}
      disabled={disabled}
      onPressIn={handlePressIn}
      onPress={handlePress}
      style={({ pressed }) => [
        styles.housing,
        {
          backgroundColor: p.stage,
          borderColor: housingBorder,
        },
        (pressed || disabled) && styles.dim,
      ]}>
      {/* Corner precision housing registration ticks */}
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[styles.corner, styles.cornerTL, { borderColor: housingBorder }]}
      />
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[styles.corner, styles.cornerTR, { borderColor: housingBorder }]}
      />
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[styles.corner, styles.cornerBL, { borderColor: housingBorder }]}
      />
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[styles.corner, styles.cornerBR, { borderColor: housingBorder }]}
      />

      {/* Wait-phase dual concentric sonar tension rings */}
      {!active ? (
        <>
          <Animated.View
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.sonarRing,
              {
                borderColor: p.brass,
                opacity: sonarAOpacity,
                transform: [{ scale: sonarAScale }],
              },
            ]}
          />
          <Animated.View
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.sonarRing,
              {
                borderColor: p.phosphor,
                opacity: sonarBOpacity,
                transform: [{ scale: sonarBScale }],
              },
            ]}
          />
        </>
      ) : null}

      {/* Reveal shockwave burst ring */}
      {active ? (
        <Animated.View
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.shockwave,
            {
              borderColor: isGo ? p.phosphor : HAZARD_FILL,
              opacity: shockOpacity,
              transform: [{ scale: shockScale }],
            },
          ]}
        />
      ) : null}

      {/* Precision SVG instrument dial / radial burst ticks / hazard chevron ring */}
      <Animated.View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[StyleSheet.absoluteFill, styles.centerLayer, { transform: [{ scale: coreScale }] }]}>
        <Svg
          testID={`${testID}.tension-ring`}
          width={SVG_SIZE}
          height={SVG_SIZE}
          viewBox={`0 0 ${SVG_SIZE} ${SVG_SIZE}`}>
          {/* Outer guide ring */}
          <Circle
            cx={CENTER}
            cy={CENTER}
            r={OUTER_R}
            stroke={ringStroke}
            strokeOpacity={active ? 0.42 : 0.22}
            strokeWidth={isHold ? 3 : 2}
            strokeDasharray={isHold ? '12 8' : active ? undefined : '6 10'}
            fill="none"
          />
          {/* Inner precision ring */}
          <Circle
            cx={CENTER}
            cy={CENTER}
            r={INNER_R}
            stroke={ringStroke}
            strokeOpacity={active ? 0.9 : 0.55}
            strokeWidth={isHold ? 5 : 3.5}
            strokeDasharray={isHold ? '16 10' : active ? undefined : '28 14'}
            strokeLinecap="round"
            fill="none"
          />
          {/* Radial burst ticks on GO */}
          {isGo
            ? BURST_TICKS.map((tick, idx) => (
                <Line
                  key={idx}
                  x1={tick.x1}
                  y1={tick.y1}
                  x2={tick.x2}
                  y2={tick.y2}
                  stroke={p.phosphor}
                  strokeWidth={3}
                  strokeLinecap="round"
                />
              ))
            : null}
        </Svg>
      </Animated.View>

      {/* Sculptural 3D-lipped circular reactor core */}
      <Animated.View
        style={[
          styles.core,
          {
            backgroundColor: coreBg,
            borderColor: coreBorder,
            borderBottomColor: coreLip,
            transform: [{ scale: coreScale }],
          },
        ]}>
        {isGo ? (
          <>
            <ThemedText type="display" style={[styles.goWord, { color: p.phosphorInk }]}>
              GO!
            </ThemedText>
            <View style={[styles.subPill, { backgroundColor: 'rgba(16, 27, 22, 0.14)' }]}>
              <ThemedText type="caption" style={[styles.subLabel, { color: p.phosphorInk }]}>
                STRIKE NOW!
              </ThemedText>
            </View>
          </>
        ) : isHold ? (
          <>
            <ThemedText type="display" style={[styles.hazardX, { color: HAZARD_INK }]}>
              ✕
            </ThemedText>
            <ThemedText type="headline" style={[styles.holdWord, { color: HAZARD_INK }]}>
              HOLD FIRE
            </ThemedText>
          </>
        ) : (
          <>
            <ThemedText type="caption" style={[styles.armedEyebrow, { color: p.brass }]}>
              ARMED
            </ThemedText>
            <ThemedText type="headline" style={[styles.waitWord, { color: p.stageInk }]}>
              HOLD STILL
            </ThemedText>
          </>
        )}
      </Animated.View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  housing: {
    ...Elevation.raised,
    position: 'relative',
    alignSelf: 'stretch',
    minHeight: 256,
    borderRadius: 28,
    borderWidth: 2,
    borderBottomWidth: 5,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.four,
    overflow: 'hidden',
  },
  centerLayer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  corner: {
    position: 'absolute',
    width: 12,
    height: 12,
    opacity: 0.65,
  },
  cornerTL: {
    top: 12,
    left: 12,
    borderTopWidth: 2,
    borderLeftWidth: 2,
    borderTopLeftRadius: 3,
  },
  cornerTR: {
    top: 12,
    right: 12,
    borderTopWidth: 2,
    borderRightWidth: 2,
    borderTopRightRadius: 3,
  },
  cornerBL: {
    bottom: 12,
    left: 12,
    borderBottomWidth: 2,
    borderLeftWidth: 2,
    borderBottomLeftRadius: 3,
  },
  cornerBR: {
    bottom: 12,
    right: 12,
    borderBottomWidth: 2,
    borderRightWidth: 2,
    borderBottomRightRadius: 3,
  },
  sonarRing: {
    position: 'absolute',
    width: CORE_SIZE,
    height: CORE_SIZE,
    borderRadius: CORE_SIZE / 2,
    borderWidth: 2,
  },
  shockwave: {
    position: 'absolute',
    width: CORE_SIZE,
    height: CORE_SIZE,
    borderRadius: CORE_SIZE / 2,
    borderWidth: 4,
  },
  core: {
    width: CORE_SIZE,
    height: CORE_SIZE,
    borderRadius: CORE_SIZE / 2,
    borderWidth: 2,
    borderBottomWidth: 6,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  armedEyebrow: {
    fontWeight: '800',
    letterSpacing: 2.2,
    fontSize: 11,
  },
  waitWord: {
    fontWeight: '800',
    letterSpacing: 1,
    fontSize: 18,
  },
  goWord: {
    fontWeight: '900',
    fontSize: 38,
    lineHeight: 42,
    letterSpacing: 1.5,
  },
  subPill: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
  },
  subLabel: {
    fontWeight: '800',
    letterSpacing: 1.4,
    fontSize: 11,
  },
  hazardX: {
    fontWeight: '900',
    fontSize: 40,
    lineHeight: 44,
  },
  holdWord: {
    fontWeight: '900',
    letterSpacing: 1.4,
    fontSize: 16,
  },
  dim: {
    opacity: 0.72,
  },
});
