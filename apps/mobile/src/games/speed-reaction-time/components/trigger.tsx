/**
 * TriggerButton — BRIO Hyper Reflex 3D Circular Arcade Pad for Reaction Time.
 *
 * Tactile physical circular arcade dome with concentric pulsing rings and
 * instant spring compression on tap:
 * - WAIT (`active=false`): warm sunburst amber pad (`"WAIT..."` / `"HOLD STILL"`)
 *   with rhythmic concentric pulsing rings; byte-identical between Go and No-Go
 *   trials so nothing leaks the upcoming stimulus class.
 * - GO (`active=true, hold=false`): electric emerald-mint 3D arcade dome
 *   (`"TAP NOW!"`) with radiant burst ticks and expanding emerald shockwave.
 * - HOLD (`active=true, hold=true`): vivid coral hazard dome (`✕` / `"HOLD!"`)
 *   with dashed hazard reticle so the player unmistakably withholds.
 *
 * Preserves exact `Elevation.raised` depth tokens, `onPressIn` deduplication,
 * semantic testIDs (`${testID}` and `${testID}.tension-ring`), and monotonic
 * timing contract.
 */
import { memo, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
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

const PAD_HOUSING_SIZE = 252;
const SVG_SIZE = 238;
const CENTER = SVG_SIZE / 2;
const OUTER_R = 112;
const MID_R = 98;
const INNER_R = 86;
const DOME_SIZE = 160;
const DOME_LIP_DEPTH = 8;

const RADIAL_TICKS = Array.from({ length: 16 }, (_, i) => {
  const angle = (i * 22.5 * Math.PI) / 180;
  const isCardinal = i % 4 === 0;
  return {
    x1: CENTER + Math.cos(angle) * (isCardinal ? 88 : 94),
    y1: CENTER + Math.sin(angle) * (isCardinal ? 88 : 94),
    x2: CENTER + Math.cos(angle) * (isCardinal ? 113 : 107),
    y2: CENTER + Math.sin(angle) * (isCardinal ? 113 : 107),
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
  const [shockScale] = useState(() => new Animated.Value(0.86));
  const [shockOpacity] = useState(() => new Animated.Value(0));

  useEffect(() => {
    pressInHandledRef.current = false;
  }, [active, hold]);

  // Warm concentric pulsing rings during WAIT; instant spring pop + shockwave
  // burst on GO / HOLD reveal. Respects reduced motion.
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
          duration: 1900,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      );
      const waveB = Animated.loop(
        Animated.sequence([
          Animated.delay(950),
          Animated.timing(pulseB, {
            toValue: 1,
            duration: 1900,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ]),
      );
      const breathe = Animated.loop(
        Animated.sequence([
          Animated.timing(coreScale, {
            toValue: 1.028,
            duration: 950,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
          Animated.timing(coreScale, {
            toValue: 0.98,
            duration: 950,
            easing: Easing.inOut(Easing.sin),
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

    // Active reveal: snappy spring pop + radiant shockwave expansion
    coreScale.setValue(0.86);
    shockScale.setValue(0.82);
    shockOpacity.setValue(0.95);
    const reveal = Animated.parallel([
      Animated.spring(coreScale, {
        toValue: 1,
        friction: 4.8,
        tension: 280,
        useNativeDriver: true,
      }),
      Animated.timing(shockScale, {
        toValue: 1.44,
        duration: 360,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(shockOpacity, {
        toValue: 0,
        duration: 360,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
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

  const electricMint = t.dark ? '#2DD4A0' : '#10B981';
  const electricMintLip = '#047857';
  const electricMintGlow = t.dark ? '#6EE7B7' : '#34D399';

  const waitAmber = t.amber;
  const waitAmberLip = t.amberLip;

  const hazardCoral = t.coral;
  const hazardCoralLip = t.coralLip;

  const housingBg = isGo
    ? t.mintSoft
    : isHold
      ? t.coralSoft
      : t.amberSoft;
  const housingBorder = isGo
    ? hexAlpha(electricMint, t.dark ? 0.72 : 0.55)
    : isHold
      ? hexAlpha(hazardCoral, t.dark ? 0.76 : 0.6)
      : hexAlpha(waitAmber, t.dark ? 0.5 : 0.44);
  const housingLip = isGo
    ? electricMintLip
    : isHold
      ? hazardCoralLip
      : t.dark
        ? '#5C3800'
        : hexAlpha(waitAmberLip, 0.45);

  const ringStroke = isGo ? electricMint : isHold ? hazardCoral : waitAmber;
  const domeFill = isGo ? electricMint : isHold ? hazardCoral : waitAmber;
  const domeLip = isGo ? electricMintLip : isHold ? hazardCoralLip : waitAmberLip;
  const domeRim = isGo
    ? electricMintGlow
    : isHold
      ? '#FDA4AF'
      : '#FDE68A';

  const pulseAScale = pulseA.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1.44] });
  const pulseAOpacity = pulseA.interpolate({ inputRange: [0, 0.22, 1], outputRange: [0, 0.55, 0] });
  const pulseBScale = pulseB.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1.44] });
  const pulseBOpacity = pulseB.interpolate({ inputRange: [0, 0.22, 1], outputRange: [0, 0.42, 0] });

  const domeTranslateY = pressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, DOME_LIP_DEPTH - 2],
  });
  const domePressScale = pressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.94],
  });

  const handlePressIn = () => {
    pressInHandledRef.current = true;
    if (!reducedMotion && !disabled) {
      Animated.timing(pressAnim, {
        toValue: 1,
        duration: 45,
        useNativeDriver: true,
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
      stiffness: 460,
      damping: 18,
      useNativeDriver: true,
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
          borderBottomColor: housingLip,
          opacity: disabled ? 0.55 : 1,
        },
      ]}>
      {/* Wait-phase concentric pulsing amber rings */}
      {!active ? (
        <>
          <Animated.View
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.pulseRing,
              {
                borderColor: waitAmber,
                opacity: pulseAOpacity,
                transform: [{ scale: pulseAScale }],
              },
            ]}
          />
          <Animated.View
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.pulseRing,
              {
                borderColor: '#FACC15',
                opacity: pulseBOpacity,
                transform: [{ scale: pulseBScale }],
              },
            ]}
          />
        </>
      ) : null}

      {/* Reveal shockwave ring on GO / HOLD */}
      {active ? (
        <Animated.View
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.shockwave,
            {
              borderColor: isGo ? electricMint : hazardCoral,
              opacity: shockOpacity,
              transform: [{ scale: shockScale }],
            },
          ]}
        />
      ) : null}

      {/* Concentric SVG tension & calibration rings */}
      <Animated.View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[StyleSheet.absoluteFill, styles.centerLayer, { transform: [{ scale: coreScale }] }]}>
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
            strokeOpacity={active ? 0.58 : 0.28}
            strokeWidth={isHold ? 3 : 2}
            strokeDasharray={isHold ? '12 8' : active ? undefined : '5 10'}
            fill="none"
          />
          {/* Mid concentric accent ring */}
          <Circle
            cx={CENTER}
            cy={CENTER}
            r={MID_R}
            stroke={isGo ? electricMintGlow : ringStroke}
            strokeOpacity={active ? 0.92 : 0.52}
            strokeWidth={isHold ? 4 : isGo ? 3.5 : 2.5}
            strokeDasharray={isHold ? '18 10' : active ? undefined : '44 16'}
            strokeLinecap="round"
            fill="none"
          />
          {/* Inner bezel ring */}
          <Circle
            cx={CENTER}
            cy={CENTER}
            r={INNER_R}
            stroke={ringStroke}
            strokeOpacity={active ? 0.65 : 0.24}
            strokeWidth={1.5}
            fill="none"
          />
          {/* Radial arcade dial ticks */}
          {RADIAL_TICKS.map((tick, idx) => (
            <Line
              key={idx}
              x1={tick.x1}
              y1={tick.y1}
              x2={tick.x2}
              y2={tick.y2}
              stroke={isGo && tick.isCardinal ? electricMintGlow : ringStroke}
              strokeOpacity={isGo ? 0.95 : tick.isCardinal ? 0.58 : 0.26}
              strokeWidth={isGo ? (tick.isCardinal ? 3.5 : 2) : tick.isCardinal ? 2 : 1.25}
              strokeLinecap="round"
            />
          ))}
        </Svg>
      </Animated.View>

      {/* Physical 3D circular arcade dome (stationary lip base + spring-depressing cap) */}
      <Animated.View
        style={[
          styles.domeSlot,
          {
            transform: [{ scale: coreScale }],
          },
        ]}>
        {/* Stationary physical 3D bottom lip */}
        <View
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.domeBaseLip,
            { backgroundColor: domeLip },
          ]}
        />

        {/* Moving 3D arcade dome face */}
        <Animated.View
          style={[
            styles.domeFace,
            {
              backgroundColor: domeFill,
              borderColor: domeRim,
              transform: [{ translateY: domeTranslateY }, { scale: domePressScale }],
            },
          ]}>
          {/* Glossy candy specular highlight arc */}
          <View
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            style={styles.domeGloss}
          />

          {isGo ? (
            <>
              <View style={styles.goEyebrowPill}>
                <Text style={styles.goEyebrow}>GO!</Text>
              </View>
              <Text style={styles.goMainWord}>TAP NOW!</Text>
            </>
          ) : isHold ? (
            <>
              <Text style={styles.hazardX}>✕</Text>
              <Text style={styles.holdWord}>HOLD!</Text>
            </>
          ) : (
            <>
              <Text style={styles.waitWord}>WAIT...</Text>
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
    borderWidth: 2,
    borderBottomWidth: 6,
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
    borderWidth: 2.5,
  },
  shockwave: {
    position: 'absolute',
    width: DOME_SIZE,
    height: DOME_SIZE,
    borderRadius: DOME_SIZE / 2,
    borderWidth: 4,
  },
  domeSlot: {
    position: 'relative',
    width: DOME_SIZE,
    height: DOME_SIZE + DOME_LIP_DEPTH,
    alignItems: 'center',
  },
  domeBaseLip: {
    position: 'absolute',
    top: DOME_LIP_DEPTH,
    left: 0,
    width: DOME_SIZE,
    height: DOME_SIZE,
    borderRadius: DOME_SIZE / 2,
  },
  domeFace: {
    width: DOME_SIZE,
    height: DOME_SIZE,
    borderRadius: DOME_SIZE / 2,
    borderWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    overflow: 'hidden',
  },
  domeGloss: {
    position: 'absolute',
    top: 10,
    width: 72,
    height: 8,
    borderRadius: 99,
    backgroundColor: 'rgba(255, 255, 255, 0.36)',
  },
  waitWord: {
    fontFamily: BrioFonts.display,
    fontSize: 28,
    lineHeight: 32,
    fontWeight: '900',
    letterSpacing: 1.4,
    color: '#FFFFFF',
  },
  waitSubPill: {
    paddingHorizontal: 11,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
  },
  waitSubLabel: {
    fontFamily: BrioFonts.mono,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.6,
    color: '#FFFFFF',
  },
  goEyebrowPill: {
    paddingHorizontal: 12,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.24)',
  },
  goEyebrow: {
    fontFamily: BrioFonts.mono,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 2,
    color: '#FFFFFF',
  },
  goMainWord: {
    fontFamily: BrioFonts.display,
    fontSize: 26,
    lineHeight: 30,
    fontWeight: '900',
    letterSpacing: 0.6,
    color: '#FFFFFF',
  },
  hazardX: {
    fontFamily: BrioFonts.display,
    fontSize: 46,
    lineHeight: 48,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  holdWord: {
    fontFamily: BrioFonts.mono,
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 2.4,
    color: '#FFF1F2',
  },
});
