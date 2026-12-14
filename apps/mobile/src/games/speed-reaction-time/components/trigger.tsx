/**
 * TriggerButton — PRISM Machined Circular Optical Aperture Instrument for Reaction Time.
 *
 * Concentric SVG optical aperture rings + smooth breathing ambient halo:
 * - WAIT (`active=false`): calm obsidian-amber solar gold aperture ring (`#FDE047` / `#FBBF24`),
 *   byte-identical between Go and No-Go trials so nothing leaks the upcoming stimulus class.
 * - GO (`active=true, hold=false`): razor-sharp electric optical cyan & pure white flash
 *   (`#22D3EE` + `#FFFFFF`) with radial aperture burst ticks & expanding cyan shockwave.
 * - HOLD (`active=true, hold=true`): unmistakable crimson-coral hazard shutter (`#F43F5E`)
 *   with bold `✕` and `HOLD` directive.
 *
 * Preserves exact `Elevation.raised` depth tokens, `onPressIn` deduplication,
 * semantic testIDs (`${testID}` and `${testID}.tension-ring`), and monotonic timing contract.
 */
import { memo, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';

import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { Colors, Elevation } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { AuraHalo } from '@/prism/juice';
import { PRISM_DARK, PRISM_LIGHT, PrismFonts, hexAlpha } from '@/prism/theme';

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

const APERTURE_SIZE = 248;
const SVG_SIZE = 236;
const CENTER = SVG_SIZE / 2;
const OUTER_R = 110;
const MID_R = 96;
const INNER_R = 83;
const CORE_SIZE = 152;

const APERTURE_TICKS = Array.from({ length: 16 }, (_, i) => {
  const angle = (i * 22.5 * Math.PI) / 180;
  const isCardinal = i % 4 === 0;
  return {
    x1: CENTER + Math.cos(angle) * (isCardinal ? 86 : 92),
    y1: CENTER + Math.sin(angle) * (isCardinal ? 86 : 92),
    x2: CENTER + Math.cos(angle) * (isCardinal ? 112 : 106),
    y2: CENTER + Math.sin(angle) * (isCardinal ? 112 : 106),
    isCardinal,
  };
});

const SOLAR_GOLD = '#FDE047';
const SOLAR_AMBER = '#F59E0B';
const OPTICAL_CYAN = '#22D3EE';
const CYAN_FLASH = '#ECFEFF';
const HAZARD_CRIMSON = '#F43F5E';
const HAZARD_BRIGHT = '#FDA4AF';

export const TriggerButton = memo(function TriggerButton({
  active,
  hold = false,
  disabled = false,
  onPress,
  testID,
}: TriggerButtonProps) {
  const theme = useTheme();
  const p = theme.background === Colors.dark.background ? PRISM_DARK : PRISM_LIGHT;
  const reducedMotion = usePrefersReducedMotion();
  // Deduplicate physical press-down (`onPressIn`) followed by finger-lift
  // (`onPress`) while preserving `onPress` fallback for accessibility/tests.
  const pressInHandledRef = useRef(false);

  const [coreScale] = useState(() => new Animated.Value(1));
  const [pulseA] = useState(() => new Animated.Value(0));
  const [pulseB] = useState(() => new Animated.Value(0));
  const [shockScale] = useState(() => new Animated.Value(0.86));
  const [shockOpacity] = useState(() => new Animated.Value(0));

  useEffect(() => {
    pressInHandledRef.current = false;
  }, [active, hold]);

  // Calm concentric breathing pulse during WAIT; razor-sharp spring snap +
  // shockwave burst on GO / HOLD reveal. Respects reduced motion.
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
          useNativeDriver: true,
        }),
      );
      const waveB = Animated.loop(
        Animated.sequence([
          Animated.delay(1050),
          Animated.timing(pulseB, {
            toValue: 1,
            duration: 2100,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ]),
      );
      const breathe = Animated.loop(
        Animated.sequence([
          Animated.timing(coreScale, {
            toValue: 1.022,
            duration: 1050,
            easing: Easing.inOut(Easing.sin),
            useNativeDriver: true,
          }),
          Animated.timing(coreScale, {
            toValue: 0.982,
            duration: 1050,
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

    // Active reveal: crisp optical shutter snap + shockwave expansion
    coreScale.setValue(0.88);
    shockScale.setValue(0.82);
    shockOpacity.setValue(0.95);
    const reveal = Animated.parallel([
      Animated.spring(coreScale, {
        toValue: 1,
        friction: 5,
        tension: 260,
        useNativeDriver: true,
      }),
      Animated.timing(shockScale, {
        toValue: 1.42,
        duration: 380,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(shockOpacity, {
        toValue: 0,
        duration: 380,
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

  const bezelBg = isGo ? '#041E24' : isHold ? '#1F070E' : '#08090D';
  const bezelBorder = isGo
    ? OPTICAL_CYAN
    : isHold
      ? HAZARD_CRIMSON
      : p.dark
        ? 'rgba(253, 224, 71, 0.28)'
        : 'rgba(12, 13, 17, 0.16)';

  const ringStroke = isGo ? OPTICAL_CYAN : isHold ? HAZARD_CRIMSON : SOLAR_GOLD;
  const haloColor = isGo ? OPTICAL_CYAN : isHold ? HAZARD_CRIMSON : SOLAR_AMBER;
  const haloSecondary = isGo ? '#FFFFFF' : isHold ? HAZARD_BRIGHT : SOLAR_GOLD;

  const coreBg = isGo ? CYAN_FLASH : isHold ? HAZARD_CRIMSON : '#101219';
  const coreBorder = isGo
    ? OPTICAL_CYAN
    : isHold
      ? HAZARD_BRIGHT
      : hexAlpha(SOLAR_GOLD, 0.34);

  const pulseAScale = pulseA.interpolate({ inputRange: [0, 1], outputRange: [0.88, 1.38] });
  const pulseAOpacity = pulseA.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 0.45, 0] });
  const pulseBScale = pulseB.interpolate({ inputRange: [0, 1], outputRange: [0.88, 1.38] });
  const pulseBOpacity = pulseB.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 0.36, 0] });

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
        styles.apertureHousing,
        {
          backgroundColor: bezelBg,
          borderColor: bezelBorder,
        },
        (pressed || disabled) && styles.dim,
      ]}>
      {/* Smooth ambient optical halo */}
      <AuraHalo
        color={haloColor}
        secondaryColor={haloSecondary}
        size={APERTURE_SIZE}
        intensity={isGo ? 0.62 : isHold ? 0.48 : 0.24}
        style={styles.haloLayer}
      />

      {/* Wait-phase concentric breathing aperture rings */}
      {!active ? (
        <>
          <Animated.View
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.pulseRing,
              {
                borderColor: SOLAR_GOLD,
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
                borderColor: SOLAR_AMBER,
                opacity: pulseBOpacity,
                transform: [{ scale: pulseBScale }],
              },
            ]}
          />
        </>
      ) : null}

      {/* Reveal optical shockwave ring */}
      {active ? (
        <Animated.View
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.shockwave,
            {
              borderColor: isGo ? OPTICAL_CYAN : HAZARD_CRIMSON,
              opacity: shockOpacity,
              transform: [{ scale: shockScale }],
            },
          ]}
        />
      ) : null}

      {/* Concentric SVG optical aperture reticle & machined index ticks */}
      <Animated.View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[StyleSheet.absoluteFill, styles.centerLayer, { transform: [{ scale: coreScale }] }]}>
        <Svg
          testID={`${testID}.tension-ring`}
          width={SVG_SIZE}
          height={SVG_SIZE}
          viewBox={`0 0 ${SVG_SIZE} ${SVG_SIZE}`}>
          {/* Outer precision calibration track */}
          <Circle
            cx={CENTER}
            cy={CENTER}
            r={OUTER_R}
            stroke={ringStroke}
            strokeOpacity={active ? 0.55 : 0.22}
            strokeWidth={isHold ? 2.5 : 1.5}
            strokeDasharray={isHold ? '10 8' : active ? undefined : '4 10'}
            fill="none"
          />
          {/* Mid aperture ring */}
          <Circle
            cx={CENTER}
            cy={CENTER}
            r={MID_R}
            stroke={isGo ? '#FFFFFF' : ringStroke}
            strokeOpacity={active ? 0.92 : 0.45}
            strokeWidth={isHold ? 4 : isGo ? 3 : 2}
            strokeDasharray={isHold ? '18 10' : active ? undefined : '42 18'}
            strokeLinecap="round"
            fill="none"
          />
          {/* Inner hairline optical iris */}
          <Circle
            cx={CENTER}
            cy={CENTER}
            r={INNER_R}
            stroke={ringStroke}
            strokeOpacity={active ? 0.7 : 0.18}
            strokeWidth={1}
            fill="none"
          />
          {/* Machined aperture dial ticks — razor-bright on GO */}
          {APERTURE_TICKS.map((tick, idx) => (
            <Line
              key={idx}
              x1={tick.x1}
              y1={tick.y1}
              x2={tick.x2}
              y2={tick.y2}
              stroke={isGo ? (tick.isCardinal ? '#FFFFFF' : OPTICAL_CYAN) : ringStroke}
              strokeOpacity={isGo ? 0.95 : tick.isCardinal ? 0.5 : 0.22}
              strokeWidth={isGo ? (tick.isCardinal ? 3 : 2) : tick.isCardinal ? 1.5 : 1}
              strokeLinecap="round"
            />
          ))}
        </Svg>
      </Animated.View>

      {/* Machined circular optical lens core */}
      <Animated.View
        style={[
          styles.core,
          {
            backgroundColor: coreBg,
            borderColor: coreBorder,
            transform: [{ scale: coreScale }],
          },
        ]}>
        {/* Specular upper lens crescent */}
        <View
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.lensSheen,
            {
              backgroundColor: isGo
                ? 'rgba(255, 255, 255, 0.85)'
                : isHold
                  ? 'rgba(255, 255, 255, 0.28)'
                  : 'rgba(255, 255, 255, 0.12)',
            },
          ]}
        />

        {isGo ? (
          <>
            <Text style={styles.goWord}>GO!</Text>
            <View style={styles.goSubPill}>
              <Text style={styles.goSubLabel}>TAP NOW</Text>
            </View>
          </>
        ) : isHold ? (
          <>
            <Text style={styles.hazardX}>✕</Text>
            <Text style={styles.holdWord}>HOLD</Text>
          </>
        ) : (
          <>
            <Text style={styles.waitEyebrow}>WAIT</Text>
            <Text style={styles.waitWord}>HOLD STILL</Text>
          </>
        )}
      </Animated.View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  apertureHousing: {
    ...Elevation.raised,
    position: 'relative',
    width: APERTURE_SIZE,
    height: APERTURE_SIZE,
    borderRadius: APERTURE_SIZE / 2,
    borderWidth: 1.5,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  haloLayer: {
    position: 'absolute',
  },
  centerLayer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseRing: {
    position: 'absolute',
    width: CORE_SIZE,
    height: CORE_SIZE,
    borderRadius: CORE_SIZE / 2,
    borderWidth: 1.5,
  },
  shockwave: {
    position: 'absolute',
    width: CORE_SIZE,
    height: CORE_SIZE,
    borderRadius: CORE_SIZE / 2,
    borderWidth: 3.5,
  },
  core: {
    width: CORE_SIZE,
    height: CORE_SIZE,
    borderRadius: CORE_SIZE / 2,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    overflow: 'hidden',
  },
  lensSheen: {
    position: 'absolute',
    top: 8,
    width: 64,
    height: 3,
    borderRadius: 2,
  },
  waitEyebrow: {
    fontFamily: PrismFonts.mono,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 2.6,
    color: SOLAR_GOLD,
  },
  waitWord: {
    fontFamily: PrismFonts.sans,
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: 1.2,
    color: '#F7F8FA',
  },
  goWord: {
    fontFamily: PrismFonts.sans,
    fontSize: 42,
    lineHeight: 46,
    fontWeight: '900',
    letterSpacing: 1,
    color: '#041216',
  },
  goSubPill: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(4, 18, 22, 0.12)',
  },
  goSubLabel: {
    fontFamily: PrismFonts.mono,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.6,
    color: '#041216',
  },
  hazardX: {
    fontFamily: PrismFonts.sans,
    fontSize: 42,
    lineHeight: 46,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  holdWord: {
    fontFamily: PrismFonts.mono,
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 2.4,
    color: '#FFF1F2',
  },
  dim: {
    opacity: 0.78,
  },
});
