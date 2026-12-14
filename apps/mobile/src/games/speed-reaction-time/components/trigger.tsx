/**
 * TriggerButton — Poised Circular Target Pad for Reaction Time.
 *
 * Crisp circular target pad (`borderBottomWidth: 2` max, zero chunky 8px toy
 * dome lip or candy gloss) with subtle concentric tension rings:
 * - WAIT (`active=false`): warm ochre (`t.amber`) wait state (`"WAIT..."` /
 *   `"HOLD STILL"`); byte-identical between Go and No-Go trials so nothing
 *   leaks the upcoming stimulus class.
 * - GO (`active=true, hold=false`): calm sage-emerald (`t.mint`) target pad
 *   (`"TAP NOW!"`) with crisp reveal ring.
 * - HOLD (`active=true, hold=true`): muted crimson (`t.coral`) hold signal
 *   (`✕` / `"HOLD!"`) with dashed reticle so the player unmistakably withholds.
 *
 * Preserves exact `Elevation.raised` depth tokens, `onPressIn` deduplication,
 * semantic testIDs (`${testID}` and `${testID}.tension-ring`), and monotonic
 * timing contract.
 */
import { memo, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';

import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
import { Elevation } from '@/constants/theme';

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

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

const PAD_HOUSING_SIZE = 248;
const SVG_SIZE = 234;
const CENTER = SVG_SIZE / 2;
const OUTER_R = 110;
const MID_R = 96;
const INNER_R = 84;
const DOME_SIZE = 156;

const RADIAL_TICKS = Array.from({ length: 16 }, (_, i) => {
  const angle = (i * 22.5 * Math.PI) / 180;
  const isCardinal = i % 4 === 0;
  return {
    x1: CENTER + Math.cos(angle) * (isCardinal ? 86 : 92),
    y1: CENTER + Math.sin(angle) * (isCardinal ? 86 : 92),
    x2: CENTER + Math.cos(angle) * (isCardinal ? 110 : 104),
    y2: CENTER + Math.sin(angle) * (isCardinal ? 110 : 104),
    isCardinal,
  };
});

export const TriggerButton = memo(function TriggerButton({
  active,
  hold = false,
  disabled = false,
  onPress,
  testID,
}: TriggerButtonProps) {
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  // Deduplicate physical press-down (`onPressIn`) followed by finger-lift
  // (`onPress`) while preserving `onPress` fallback for accessibility/tests.
  const pressInHandledRef = useRef(false);

  const [coreScale] = useState(() => new Animated.Value(1));
  const [pressAnim] = useState(() => new Animated.Value(0));
  const [pulseA] = useState(() => new Animated.Value(0));
  const [pulseB] = useState(() => new Animated.Value(0));
  const [shockScale] = useState(() => new Animated.Value(0.88));
  const [shockOpacity] = useState(() => new Animated.Value(0));

  useEffect(() => {
    pressInHandledRef.current = false;
  }, [active, hold]);

  // Subtle concentric pulsing rings during WAIT; crisp reveal pop on GO / HOLD.
  useEffect(() => {
    if (reducedMotion || disabled) {
      coreScale.setValue(1);
      pulseA.setValue(0);
      pulseB.setValue(0);
      shockScale.setValue(1);
      shockOpacity.setValue(0);
      return;
    }

    if (!active) {
      shockOpacity.setValue(0);
      coreScale.setValue(1);
      pulseA.setValue(0);
      pulseB.setValue(0);

      const waveA = Animated.loop(
        Animated.timing(pulseA, {
          toValue: 1,
          duration: 2100,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      );
      const waveB = Animated.loop(
        Animated.sequence([
          Animated.delay(1050),
          Animated.timing(pulseB, {
            toValue: 1,
            duration: 2100,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
        ]),
      );
      const breathe = Animated.loop(
        Animated.sequence([
          Animated.timing(coreScale, {
            toValue: 1.02,
            duration: 1050,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: USE_NATIVE_DRIVER,
          }),
          Animated.timing(coreScale, {
            toValue: 0.99,
            duration: 1050,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: USE_NATIVE_DRIVER,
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

    // Active reveal: crisp spring settle + subtle ring expansion
    coreScale.setValue(0.92);
    shockScale.setValue(0.88);
    shockOpacity.setValue(0.75);
    const reveal = Animated.parallel([
      Animated.spring(coreScale, {
        toValue: 1,
        friction: 6,
        tension: 280,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shockScale, {
        toValue: 1.38,
        duration: 340,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(shockOpacity, {
        toValue: 0,
        duration: 340,
        easing: Easing.out(Easing.quad),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]);
    reveal.start();
    return () => {
      reveal.stop();
    };
  }, [active, disabled, reducedMotion, coreScale, pulseA, pulseB, shockScale, shockOpacity]);

  // Crucially, when `active` is false, `isGo` and `isHold` are both false so
  // wait-phase visuals and accessibility text are byte-identical across Go and
  // No-Go trials.
  const isGo = active && !hold;
  const isHold = active && hold;

  const sageTap = t.mint;
  const sageTapEdge = t.mintLip;

  const ochreWait = t.amber;
  const ochreWaitEdge = t.amberLip;

  const crimsonHold = t.coral;
  const crimsonHoldEdge = t.coralLip;

  const housingBg = isGo
    ? t.mintSoft
    : isHold
      ? t.coralSoft
      : t.amberSoft;
  const housingBorder = isGo
    ? hexAlpha(sageTap, t.dark ? 0.56 : 0.42)
    : isHold
      ? hexAlpha(crimsonHold, t.dark ? 0.56 : 0.44)
      : hexAlpha(ochreWait, t.dark ? 0.44 : 0.34);

  const ringStroke = isGo ? sageTap : isHold ? crimsonHold : ochreWait;
  const domeFill = isGo ? sageTap : isHold ? crimsonHold : ochreWait;
  const domeEdge = isGo ? sageTapEdge : isHold ? crimsonHoldEdge : ochreWaitEdge;

  const pulseAScale = pulseA.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1.4] });
  const pulseAOpacity = pulseA.interpolate({ inputRange: [0, 0.22, 1], outputRange: [0, 0.42, 0] });
  const pulseBScale = pulseB.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1.4] });
  const pulseBOpacity = pulseB.interpolate({ inputRange: [0, 0.22, 1], outputRange: [0, 0.3, 0] });

  const domePressScale = pressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.96],
  });

  const handlePressIn = () => {
    pressInHandledRef.current = true;
    if (!reducedMotion && !disabled) {
      Animated.timing(pressAnim, {
        toValue: 1,
        duration: 45,
        useNativeDriver: USE_NATIVE_DRIVER,
      }).start();
    }
    onPress();
  };

  const handlePressOut = () => {
    if (reducedMotion) {
      pressAnim.setValue(0);
      return;
    }
    Animated.spring(pressAnim, {
      toValue: 0,
      stiffness: 420,
      damping: 22,
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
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
      onPressOut={handlePressOut}
      onPress={handlePress}
      style={[
        styles.padHousing,
        {
          backgroundColor: housingBg,
          borderColor: housingBorder,
          borderBottomColor: domeEdge,
          opacity: disabled ? 0.55 : 1,
        },
      ]}>
      {/* Wait-phase concentric pulsing warm ochre rings */}
      {!active ? (
        <>
          <Animated.View
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.pulseRing,
              {
                pointerEvents: 'none',
                borderColor: ochreWait,
                opacity: pulseAOpacity,
                transform: [{ scale: pulseAScale }],
              },
            ]}
          />
          <Animated.View
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.pulseRing,
              {
                pointerEvents: 'none',
                borderColor: ochreWait,
                opacity: pulseBOpacity,
                transform: [{ scale: pulseBScale }],
              },
            ]}
          />
        </>
      ) : null}

      {/* Reveal ring on GO / HOLD */}
      {active ? (
        <Animated.View
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.shockwave,
            {
              pointerEvents: 'none',
              borderColor: isGo ? sageTap : crimsonHold,
              opacity: shockOpacity,
              transform: [{ scale: shockScale }],
            },
          ]}
        />
      ) : null}

      {/* Concentric SVG tension & calibration rings */}
      <Animated.View
        importantForAccessibility="no-hide-descendants"
        style={[
          StyleSheet.absoluteFill,
          styles.centerLayer,
          { pointerEvents: 'none', transform: [{ scale: coreScale }] },
        ]}>
        <Svg
          testID={`${testID}.tension-ring`}
          width={SVG_SIZE}
          height={SVG_SIZE}
          viewBox={`0 0 ${SVG_SIZE} ${SVG_SIZE}`}>
          {/* Outer calibration ring */}
          <Circle
            cx={CENTER}
            cy={CENTER}
            r={OUTER_R}
            stroke={ringStroke}
            strokeOpacity={active ? 0.5 : 0.24}
            strokeWidth={isHold ? 2.5 : 1.5}
            strokeDasharray={isHold ? '12 8' : active ? undefined : '5 10'}
            fill="none"
          />
          {/* Mid concentric accent ring */}
          <Circle
            cx={CENTER}
            cy={CENTER}
            r={MID_R}
            stroke={ringStroke}
            strokeOpacity={active ? 0.82 : 0.44}
            strokeWidth={isHold ? 3 : isGo ? 2.5 : 2}
            strokeDasharray={isHold ? '16 10' : active ? undefined : '40 16'}
            strokeLinecap="round"
            fill="none"
          />
          {/* Inner bezel ring */}
          <Circle
            cx={CENTER}
            cy={CENTER}
            r={INNER_R}
            stroke={ringStroke}
            strokeOpacity={active ? 0.52 : 0.2}
            strokeWidth={1.25}
            fill="none"
          />
          {/* Radial dial ticks */}
          {RADIAL_TICKS.map((tick, idx) => (
            <Line
              key={idx}
              x1={tick.x1}
              y1={tick.y1}
              x2={tick.x2}
              y2={tick.y2}
              stroke={ringStroke}
              strokeOpacity={isGo ? 0.78 : tick.isCardinal ? 0.48 : 0.22}
              strokeWidth={isGo ? (tick.isCardinal ? 2.5 : 1.5) : tick.isCardinal ? 1.75 : 1}
              strokeLinecap="round"
            />
          ))}
        </Svg>
      </Animated.View>

      {/* Poised circular target face */}
      <Animated.View
        style={[
          styles.domeSlot,
          {
            transform: [{ scale: coreScale }],
          },
        ]}>
        <Animated.View
          style={[
            styles.domeFace,
            {
              backgroundColor: domeFill,
              borderColor: domeEdge,
              borderBottomColor: domeEdge,
              transform: [{ scale: domePressScale }],
            },
          ]}>
          {isGo ? (
            <>
              <View style={styles.goEyebrowPill}>
                <Text style={styles.goEyebrow}>GO</Text>
              </View>
              <Text style={styles.goMainWord}>TAP NOW</Text>
            </>
          ) : isHold ? (
            <>
              <Text style={styles.hazardX}>✕</Text>
              <Text style={styles.holdWord}>HOLD</Text>
            </>
          ) : (
            <>
              <Text style={styles.waitWord}>WAIT…</Text>
              <View style={styles.waitSubPill}>
                <Text style={styles.waitSubLabel}>HOLD STILL</Text>
              </View>
            </>
          )}
        </Animated.View>
      </Animated.View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  padHousing: {
    ...Elevation.raised,
    position: 'relative',
    width: PAD_HOUSING_SIZE,
    height: PAD_HOUSING_SIZE,
    borderRadius: PAD_HOUSING_SIZE / 2,
    borderWidth: 1,
    borderBottomWidth: 2,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  centerLayer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseRing: {
    position: 'absolute',
    width: DOME_SIZE,
    height: DOME_SIZE,
    borderRadius: DOME_SIZE / 2,
    borderWidth: 2,
  },
  shockwave: {
    position: 'absolute',
    width: DOME_SIZE,
    height: DOME_SIZE,
    borderRadius: DOME_SIZE / 2,
    borderWidth: 2.5,
  },
  domeSlot: {
    width: DOME_SIZE,
    height: DOME_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  domeFace: {
    width: DOME_SIZE,
    height: DOME_SIZE,
    borderRadius: DOME_SIZE / 2,
    borderWidth: 1.5,
    borderBottomWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    overflow: 'hidden',
  },
  waitWord: {
    fontFamily: BrioFonts.display,
    fontSize: 26,
    lineHeight: 30,
    fontWeight: '800',
    letterSpacing: 1.1,
    color: '#FFFFFF',
  },
  waitSubPill: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
  },
  waitSubLabel: {
    fontFamily: BrioFonts.mono,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.4,
    color: '#FFFFFF',
  },
  goEyebrowPill: {
    paddingHorizontal: 11,
    paddingVertical: 2.5,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
  },
  goEyebrow: {
    fontFamily: BrioFonts.mono,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.8,
    color: '#FFFFFF',
  },
  goMainWord: {
    fontFamily: BrioFonts.display,
    fontSize: 24,
    lineHeight: 28,
    fontWeight: '800',
    letterSpacing: 0.6,
    color: '#FFFFFF',
  },
  hazardX: {
    fontFamily: BrioFonts.display,
    fontSize: 42,
    lineHeight: 44,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  holdWord: {
    fontFamily: BrioFonts.mono,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 2.2,
    color: '#FFFFFF',
  },
});
