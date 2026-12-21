/**
 * Brain Training — Living Game World & Sculpted 3D Tactile Primitives.
 *
 * Monument Valley × Two Dots × Alto's Odyssey inspired craft:
 *  - `<WorldBackdrop>` / `<BrioScreen>`: full-bleed painted environments with
 *    subtle breathing starlight/sun-mote particles and soft atmospheric depth.
 *  - `<TactileButton>`: true physical 3D sculpted game key that compresses
 *    downward (`translateY: 3`) into its curved shadow lip on press.
 *  - `<TactileCard>`: frosted translucent game surface over the painted world,
 *    with luminous rim border and subtle physical bottom depth.
 *  - `<ShinyProgressBar>`: glowing rounded energy meter with top glass gleam.
 */
import * as Haptics from 'expo-haptics';
import { useIsFocused } from 'expo-router';
import { Moon, Sun } from 'lucide-react-native';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  Animated,
  Easing,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ImageSourcePropType,
  type PressableProps,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';

import { useReducedMotionSetting } from '@/components/sensory/reduced-motion-setting';
import {
  enqueuePreferenceWrite,
  preferenceChangesBlocked,
} from '@/components/settings/profile-preferences';
import { useOptionalSettings } from '@/components/settings/settings-provider';
import { showToast } from '@/components/ui/toast';
import { getDb } from '@/db';
import { THEME_SETTINGS_KEY } from '@/theme/registry';
import { BRIO_ART, WORLD_BACKDROPS } from './artwork';
import {
  BrioFonts,
  useBrioHapticsEnabled,
  useBrioTheme,
} from './theme';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

/**
 * Safe wrapper around `expo-router`'s `useIsFocused` that falls back to `true`
 * when rendered outside a NavigationContainer (e.g. standalone unit tests).
 * Inside a navigator, tracks live tab/screen focus so continuous `Animated.loop`
 * effects pause when a tab is unfocused (fixing Android UiAutomator idle
 * timeouts and saving battery).
 */
export function useSafeIsFocused(): boolean {
  try {
    return useIsFocused();
  } catch {
    return true;
  }
}

export type WorldScene = 'world' | 'arcade' | 'observatory' | 'realm';

function fireHaptic(kind: 'light' | 'medium' | 'selection' | 'success', enabled: boolean) {
  if (!enabled || Platform.OS === 'web') return;
  try {
    if (kind === 'selection') {
      void Haptics.selectionAsync().catch(() => {});
    } else if (kind === 'success') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } else {
      void Haptics.impactAsync(
        kind === 'medium'
          ? Haptics.ImpactFeedbackStyle.Medium
          : Haptics.ImpactFeedbackStyle.Light,
      ).catch(() => {});
    }
  } catch {
    // Ignore unsupported haptic environments.
  }
}

const AMBIENT_MOTES = [
  { left: '12%', top: '10%', size: 7, delay: 0, kind: 'star' as const },
  { left: '84%', top: '14%', size: 6, delay: 600, kind: 'dot' as const },
  { left: '26%', top: '24%', size: 5, delay: 1100, kind: 'dot' as const },
  { left: '74%', top: '28%', size: 8, delay: 300, kind: 'star' as const },
  { left: '9%', top: '44%', size: 5, delay: 900, kind: 'dot' as const },
  { left: '90%', top: '48%', size: 7, delay: 1500, kind: 'star' as const },
  { left: '18%', top: '68%', size: 6, delay: 450, kind: 'dot' as const },
  { left: '82%', top: '74%', size: 6, delay: 1200, kind: 'star' as const },
];

/**
 * Full-bleed living painted game world backdrop with delicate breathing
 * starlight / sun-mote particles so the surroundings actively contribute to
 * the mood — especially in Dark Mode.
 */
export function WorldBackdrop({
  scene = 'world',
  realmArt,
  veilOpacity,
  tintColor,
}: {
  scene?: WorldScene;
  realmArt?: ImageSourcePropType;
  veilOpacity?: number;
  tintColor?: string;
}) {
  const t = useBrioTheme();
  const isFocused = useSafeIsFocused();
  const { reduceAnimations: reduced } = useReducedMotionSetting();
  const [pulse] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (reduced || !isFocused) {
      pulse.setValue(0.5);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 3800,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 3800,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [isFocused, pulse, reduced]);

  const source = useMemo<ImageSourcePropType>(() => {
    if (scene === 'realm' && realmArt) return realmArt;
    if (scene === 'arcade') return WORLD_BACKDROPS.arcadeArena;
    if (scene === 'observatory') {
      return t.dark ? WORLD_BACKDROPS.observatoryDark : WORLD_BACKDROPS.sanctuaryDay;
    }
    return t.dark ? WORLD_BACKDROPS.starlightWorld : WORLD_BACKDROPS.daylightWorld;
  }, [realmArt, scene, t.dark]);

  const isDarkAtmosphere = t.dark || scene === 'arcade';
  const defaultVeil =
    scene === 'realm'
      ? t.dark
        ? 0.54
        : 0.44
      : scene === 'arcade'
        ? 0.24
        : t.dark
          ? 0.20
          : 0.16;
  const resolvedVeil = veilOpacity ?? defaultVeil;

  const moteColor = isDarkAtmosphere ? '#FFE08A' : '#FFFFFF';
  const moteOpacityA = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.22, 0.78] });
  const moteOpacityB = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.72, 0.20] });
  const moteDriftA = pulse.interpolate({ inputRange: [0, 1], outputRange: [0, -7] });
  const moteDriftB = pulse.interpolate({ inputRange: [0, 1], outputRange: [-6, 2] });

  return (
    <View style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
      <Image
        source={source}
        resizeMode="cover"
        blurRadius={scene === 'realm' ? (Platform.OS === 'web' ? 2 : 3) : 0}
        style={styles.backdropImg}
        accessibilityIgnoresInvertColors
      />
      {/* Soft atmospheric readability veil keeping aurora/clouds & horizon vivid */}
      <View
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: isDarkAtmosphere
              ? `rgba(8, 12, 32, ${resolvedVeil})`
              : `rgba(255, 248, 238, ${resolvedVeil})`,
          },
        ]}
      />
      {tintColor ? (
        <View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: tintColor, opacity: isDarkAtmosphere ? 0.14 : 0.08 },
          ]}
        />
      ) : null}
      {/* Ambient breathing starlight & drifting sun motes */}
      {!reduced
        ? AMBIENT_MOTES.map((mote, i) => (
            <Animated.View
              key={i}
              style={{
                position: 'absolute',
                left: mote.left as `${number}%`,
                top: mote.top as `${number}%`,
                opacity: i % 2 === 0 ? moteOpacityA : moteOpacityB,
                transform: [{ translateY: i % 2 === 0 ? moteDriftA : moteDriftB }],
              }}>
              <Svg width={mote.size * 2} height={mote.size * 2} viewBox="0 0 16 16">
                {mote.kind === 'star' ? (
                  <Path
                    d="M8 1 L9.7 6.3 L15 8 L9.7 9.7 L8 15 L6.3 9.7 L1 8 L6.3 6.3 Z"
                    fill={moteColor}
                  />
                ) : (
                  <Circle cx={8} cy={8} r={3.5} fill={moteColor} />
                )}
              </Svg>
            </Animated.View>
          ))
        : null}
    </View>
  );
}

export function BrioScreen({
  children,
  style,
  scene = 'world',
  realmArt,
  veilOpacity,
  tintColor,
  edges = ['top'],
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  scene?: WorldScene;
  realmArt?: ImageSourcePropType;
  veilOpacity?: number;
  tintColor?: string;
  edges?: readonly Edge[];
}) {
  const t = useBrioTheme();
  return (
    <View style={[styles.screen, { backgroundColor: t.canvas }]}>
      <WorldBackdrop
        scene={scene}
        realmArt={realmArt}
        veilOpacity={veilOpacity}
        tintColor={tintColor}
      />
      <SafeAreaView edges={edges} style={[styles.safeFill, style]}>
        {children}
      </SafeAreaView>
    </View>
  );
}

/**
 * Physical 3D Sculpted Game Key Button.
 *
 * Features a face-sized curved bottom lip (`lipColor`), delicate upper specular
 * gleam, and genuine downward compression (`translateY: 3`) on press — tactile
 * like a handcrafted Nintendo / Duolingo / Monument Valley stone switch.
 */
export type TactileButtonTone = 'primary' | 'mint' | 'amber' | 'coral' | 'surface' | 'custom';

export function TactileButton({
  label,
  sublabel,
  onPress,
  tone = 'primary',
  fillColor,
  lipColor,
  inkColor,
  leftIcon,
  rightIcon,
  disabled = false,
  compact = false,
  style,
  testID,
  accessibilityLabel,
}: {
  label: string;
  sublabel?: string;
  onPress?: () => void;
  tone?: TactileButtonTone;
  fillColor?: string;
  lipColor?: string;
  inkColor?: string;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  disabled?: boolean;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  accessibilityLabel?: string;
}) {
  const t = useBrioTheme();
  const haptics = useBrioHapticsEnabled();
  const { reduceAnimations: reduced } = useReducedMotionSetting();
  const [pressY] = useState(() => new Animated.Value(0));
  const lipDepth = compact ? 3 : 4;
  const radius = compact ? 14 : 18;

  const colors = useMemo(() => {
    if (disabled) {
      return {
        fill: t.disabledFill,
        lip: t.disabledBorder,
        ink: t.disabledInk,
        border: t.disabledBorder,
      };
    }
    if (tone === 'custom' && fillColor) {
      return {
        fill: fillColor,
        lip: lipColor ?? 'rgba(0, 0, 0, 0.34)',
        ink: inkColor ?? '#FFFFFF',
        border: 'rgba(255, 255, 255, 0.22)',
      };
    }
    switch (tone) {
      case 'mint':
        return {
          fill: t.mint,
          lip: lipColor ?? t.mintLip,
          ink: inkColor ?? t.mintOn,
          border: 'rgba(255, 255, 255, 0.22)',
        };
      case 'amber':
        return {
          fill: t.amber,
          lip: lipColor ?? t.amberLip,
          ink: inkColor ?? t.amberOn,
          border: 'rgba(255, 255, 255, 0.24)',
        };
      case 'coral':
        return {
          fill: t.coral,
          lip: lipColor ?? t.coralLip,
          ink: inkColor ?? t.coralOn,
          border: 'rgba(255, 255, 255, 0.22)',
        };
      case 'surface':
        return {
          fill: t.cardGlassStrong,
          lip: lipColor ?? t.cardLip,
          ink: inkColor ?? t.ink,
          border: t.border,
        };
      case 'primary':
      default:
        return {
          fill: t.primary,
          lip: lipColor ?? t.primaryLip,
          ink: inkColor ?? t.primaryOn,
          border: 'rgba(255, 255, 255, 0.24)',
        };
    }
  }, [disabled, fillColor, inkColor, lipColor, t, tone]);

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      onPressIn={() => {
        if (disabled) return;
        fireHaptic('light', haptics);
        if (reduced) return;
        Animated.spring(pressY, {
          toValue: lipDepth - 1,
          stiffness: 520,
          damping: 26,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPressOut={() => {
        if (reduced) {
          pressY.setValue(0);
          return;
        }
        Animated.spring(pressY, {
          toValue: 0,
          stiffness: 420,
          damping: 20,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      style={style}>
      <View style={{ paddingBottom: lipDepth }}>
        {/* Curved 3D physical bottom shadow lip */}
        {!disabled ? (
          <View
            style={[
              styles.btnLip,
              {
                top: lipDepth,
                borderRadius: radius,
                backgroundColor: colors.lip,
              },
            ]}
          />
        ) : null}
        <Animated.View
          style={[
            styles.btnFace,
            compact ? styles.btnFaceCompact : styles.btnFaceRegular,
            {
              backgroundColor: colors.fill,
              borderColor: colors.border,
              borderWidth: 1,
              borderRadius: radius,
              transform: [{ translateY: pressY }],
            },
          ]}>
          {/* Delicate top specular edge gleam */}
          {!disabled && tone !== 'surface' ? (
            <View
              style={[
                styles.btnGleam,
                {
                  borderTopLeftRadius: radius,
                  borderTopRightRadius: radius,
                },
              ]}
            />
          ) : null}
          {leftIcon ? <View style={styles.btnIconSlot}>{leftIcon}</View> : null}
          <View style={styles.btnTextCol}>
            <Text
              style={[
                compact ? styles.btnLabelCompact : styles.btnLabel,
                { color: colors.ink, fontFamily: BrioFonts.display },
              ]}>
              {label}
            </Text>
            {sublabel ? (
              <Text
                style={[
                  styles.btnSublabel,
                  {
                    color: disabled
                      ? t.disabledInk
                      : tone === 'surface'
                        ? t.inkSecondary
                        : colors.ink,
                    fontFamily: BrioFonts.sans,
                  },
                ]}>
                {sublabel}
              </Text>
            ) : null}
          </View>
          {rightIcon ? <View style={styles.btnIconSlot}>{rightIcon}</View> : null}
        </Animated.View>
      </View>
    </Pressable>
  );
}

/**
 * Sculpted translucent glass game card resting over the painted world.
 * Features luminous rim borders and physical underside depth.
 */
export function TactileCard({
  children,
  onPress,
  backgroundColor,
  borderColor,
  lipColor,
  padding = 18,
  radius = 20,
  style,
  testID,
  accessibilityLabel,
}: {
  children: ReactNode;
  onPress?: () => void;
  backgroundColor?: string;
  borderColor?: string;
  lipColor?: string;
  padding?: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  accessibilityLabel?: string;
}) {
  const t = useBrioTheme();
  const haptics = useBrioHapticsEnabled();
  const { reduceAnimations: reduced } = useReducedMotionSetting();
  const [scale] = useState(() => new Animated.Value(1));

  const cardStyle: ViewStyle = {
    backgroundColor: backgroundColor ?? t.cardGlass,
    borderColor: borderColor ?? t.border,
    borderWidth: 1,
    borderBottomWidth: 3,
    borderBottomColor: lipColor ?? t.cardLip,
    borderRadius: radius,
    padding,
    boxShadow: t.dark
      ? '0 10px 28px rgba(4, 7, 22, 0.36)'
      : '0 8px 24px rgba(56, 40, 24, 0.08)',
  };

  if (!onPress) {
    return (
      <View testID={testID} style={[cardStyle, style]}>
        {children}
      </View>
    );
  }

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={() => {
        fireHaptic('selection', haptics);
        onPress();
      }}
      onPressIn={() => {
        if (reduced) return;
        Animated.spring(scale, {
          toValue: 0.98,
          stiffness: 440,
          damping: 26,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPressOut={() => {
        if (reduced) {
          scale.setValue(1);
          return;
        }
        Animated.spring(scale, {
          toValue: 1,
          stiffness: 380,
          damping: 22,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}>
      <Animated.View style={[cardStyle, style, { transform: [{ scale }] }]}>
        {children}
      </Animated.View>
    </Pressable>
  );
}

/**
 * Springy tactile pressable for pills, game nodes, and icon medallions.
 */
export function BrioPressable({
  children,
  onPress,
  haptic = 'selection',
  disabled = false,
  hitSlop,
  style,
  testID,
  accessibilityLabel,
  accessibilityState,
}: {
  children: ReactNode;
  onPress?: () => void;
  haptic?: 'light' | 'medium' | 'selection' | 'success' | 'none';
  disabled?: boolean;
  hitSlop?: PressableProps['hitSlop'];
  style?: StyleProp<ViewStyle>;
  testID?: string;
  accessibilityLabel?: string;
  accessibilityState?: PressableProps['accessibilityState'];
}) {
  const haptics = useBrioHapticsEnabled();
  const { reduceAnimations: reduced } = useReducedMotionSetting();
  const [scale] = useState(() => new Animated.Value(1));

  return (
    <Pressable
      testID={testID}
      disabled={disabled}
      hitSlop={hitSlop}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled, ...accessibilityState }}
      onPress={() => {
        if (disabled) return;
        if (haptic !== 'none') fireHaptic(haptic, haptics);
        onPress?.();
      }}
      onPressIn={() => {
        if (disabled || reduced) return;
        Animated.spring(scale, {
          toValue: 0.95,
          stiffness: 460,
          damping: 24,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPressOut={() => {
        if (reduced) {
          scale.setValue(1);
          return;
        }
        Animated.spring(scale, {
          toValue: 1,
          stiffness: 380,
          damping: 20,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}>
      <Animated.View style={[style, { transform: [{ scale }] }]}>
        {children}
      </Animated.View>
    </Pressable>
  );
}

/**
 * Luminous game energy progress bar with subtle upper specular glass highlight.
 */
export function ShinyProgressBar({
  progress,
  color,
  height = 8,
  trackColor,
  style,
}: {
  progress: number;
  color?: string;
  height?: number;
  trackColor?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useBrioTheme();
  const clamped = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  const fillColor = color ?? t.primary;
  const pct = clamped > 0 ? Math.max(6, Math.round(clamped * 100)) : 0;

  return (
    <View
      style={[
        styles.progressTrack,
        {
          height,
          borderRadius: height / 2,
          backgroundColor: trackColor ?? t.track,
        },
        style,
      ]}>
      {pct > 0 ? (
        <View
          style={{
            width: `${pct}%`,
            height,
            borderRadius: height / 2,
            backgroundColor: fillColor,
            overflow: 'hidden',
          }}>
          <View
            style={{
              height: Math.max(2, Math.floor(height * 0.36)),
              marginTop: 1,
              marginHorizontal: 3,
              borderRadius: 999,
              backgroundColor: 'rgba(255, 255, 255, 0.32)',
            }}
          />
        </View>
      ) : null}
    </View>
  );
}

/**
 * Gentle buoyant island hover animation (automatically honors reduced motion).
 */
export function FloatingBob({
  children,
  amplitude = 4,
  duration = 3200,
  style,
}: {
  children: ReactNode;
  amplitude?: number;
  duration?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const isFocused = useSafeIsFocused();
  const { reduceAnimations: reduced } = useReducedMotionSetting();
  const [y] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (reduced || !isFocused) {
      y.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(y, {
          toValue: -amplitude,
          duration: duration / 2,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.timing(y, {
          toValue: amplitude * 0.5,
          duration: duration / 2,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [amplitude, duration, isFocused, reduced, y]);

  return (
    <Animated.View style={[style, { transform: [{ translateY: y }] }]}>
      {children}
    </Animated.View>
  );
}

/**
 * Relic companion badge callout (retains export name for seamless compatibility).
 */
export function PipCompanion({
  mood = 'happy',
  size = 46,
  message,
  onPress,
}: {
  mood?: 'happy' | 'celebrate' | 'focus';
  size?: number;
  message?: string;
  onPress?: () => void;
}) {
  const t = useBrioTheme();
  const source = mood === 'focus' ? BRIO_ART.pipFocus : BRIO_ART.heroVictoryChest;

  const badge = (
    <View
      style={[
        styles.noteThumb,
        {
          width: size,
          height: size,
          borderRadius: 14,
          borderColor: t.border,
          backgroundColor: t.surfaceAlt,
        },
      ]}>
      <Image source={source} style={styles.noteImg} resizeMode="cover" />
    </View>
  );

  if (!message) {
    return onPress ? <BrioPressable onPress={onPress}>{badge}</BrioPressable> : badge;
  }

  return (
    <View
      style={[
        styles.noteCard,
        {
          backgroundColor: t.cardGlass,
          borderColor: t.border,
        },
      ]}>
      {badge}
      <Text style={[styles.noteText, { color: t.inkSecondary, fontFamily: BrioFonts.sans }]}>
        {message}
      </Text>
    </View>
  );
}

/**
 * Jewel-toned geometric diamond & star celebration burst.
 */
const JEWEL_CELEBRATION = ['#FF6B57', '#FFD166', '#22D3C5', '#A678FF', '#4CE8C2', '#FF85A1'];

export function ConfettiBurst({
  trigger,
  count = 16,
  radius = 84,
}: {
  trigger: number;
  count?: number;
  radius?: number;
}) {
  const { reduceAnimations: reduced } = useReducedMotionSetting();
  const [anim] = useState(() => new Animated.Value(0));

  const particles = useMemo(
    () =>
      Array.from({ length: count }, (_, idx) => {
        const angle = (idx / count) * Math.PI * 2 + (idx % 3) * 0.14;
        const dist = radius * (0.62 + ((idx * 29) % 10) / 22);
        return {
          dx: Math.cos(angle) * dist,
          dy: Math.sin(angle) * dist,
          size: idx % 3 === 0 ? 9 : 6,
          rot: idx % 2 === 0 ? '45deg' : '0deg',
          color: JEWEL_CELEBRATION[idx % JEWEL_CELEBRATION.length],
        };
      }),
    [count, radius],
  );

  useEffect(() => {
    if (trigger <= 0 || reduced) return;
    anim.setValue(0);
    const animation = Animated.timing(anim, {
      toValue: 1,
      duration: 640,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    animation.start();
    return () => {
      animation.stop();
    };
  }, [anim, reduced, trigger]);

  if (trigger <= 0 || reduced) return null;

  return (
    <View style={[styles.confettiHost, { pointerEvents: 'none' }]}>
      {particles.map((pt, i) => {
        const translateX = anim.interpolate({ inputRange: [0, 1], outputRange: [0, pt.dx] });
        const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [0, pt.dy] });
        const opacity = anim.interpolate({ inputRange: [0, 0.22, 1], outputRange: [0, 1, 0] });
        const scale = anim.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0.3, 1.15, 0.2] });
        return (
          <Animated.View
            key={i}
            style={{
              position: 'absolute',
              width: pt.size,
              height: pt.size,
              borderRadius: pt.rot === '45deg' ? 2 : pt.size / 2,
              backgroundColor: pt.color,
              opacity,
              transform: [{ translateX }, { translateY }, { scale }, { rotate: pt.rot }],
            }}
          />
        );
      })}
    </View>
  );
}

/**
 * Smooth rolling tabular numeral readout.
 */
export function AnimatedScore({
  value,
  prefix = '',
  suffix = '',
  duration = 480,
  style,
}: {
  value: number;
  prefix?: string;
  suffix?: string;
  duration?: number;
  style?: StyleProp<TextStyle>;
}) {
  const { reduceAnimations: reduced } = useReducedMotionSetting();
  const [shown, setShown] = useState(value);
  const prevRef = useRef(value);

  useEffect(() => {
    if (reduced || prevRef.current === value) {
      prevRef.current = value;
      setShown(value);
      return;
    }
    const startVal = prevRef.current;
    const delta = value - startVal;
    const startTime = Date.now();
    let frameId: ReturnType<typeof requestAnimationFrame> | null = null;

    const tick = () => {
      const elapsed = Date.now() - startTime;
      const t = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(Math.round(startVal + delta * eased));
      if (t < 1) {
        frameId = requestAnimationFrame(tick);
      } else {
        prevRef.current = value;
      }
    };
    frameId = requestAnimationFrame(tick);
    return () => {
      if (frameId !== null) cancelAnimationFrame(frameId);
      prevRef.current = value;
    };
  }, [duration, reduced, value]);

  return (
    <Text style={[{ fontVariant: ['tabular-nums'], fontFamily: BrioFonts.mono }, style]}>
      {prefix}
      {shown.toLocaleString()}
      {suffix}
    </Text>
  );
}

/**
 * Playful Daylight ↔ Starlight lantern toggle pill.
 */
export function ThemeSwitchPill() {
  const t = useBrioTheme();
  const ctx = useOptionalSettings();

  const toggle = () => {
    if (!ctx || preferenceChangesBlocked()) return;
    const next = t.dark ? 'light' : 'dark';
    ctx.setThemeId(next);
    void enqueuePreferenceWrite(() =>
      getDb().profile.update({ settings: { [THEME_SETTINGS_KEY]: next } }),
    ).catch((error: unknown) => {
      console.error('[brain-training] failed to persist appearance', error);
      showToast({ title: "Couldn't save appearance", tone: 'danger' });
    });
  };

  return (
    <BrioPressable
      onPress={toggle}
      haptic="selection"
      hitSlop={6}
      accessibilityLabel={t.dark ? 'Switch to Daylight world' : 'Switch to Starlight world'}
      style={[
        styles.themePill,
        {
          backgroundColor: t.cardGlassStrong,
          borderColor: t.border,
          borderBottomColor: t.cardLip,
        },
      ]}>
      {t.dark ? (
        <Sun size={16} color="#FFD682" strokeWidth={2.3} />
      ) : (
        <Moon size={16} color="#4A5ACF" strokeWidth={2.3} />
      )}
    </BrioPressable>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  safeFill: {
    flex: 1,
  },
  backdropImg: {
    ...StyleSheet.absoluteFill,
    width: '100%',
    height: '100%',
  },
  btnLip: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  btnFace: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    overflow: 'hidden',
  },
  btnGleam: {
    position: 'absolute',
    top: 0,
    left: 10,
    right: 10,
    height: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
  },
  btnFaceRegular: {
    minHeight: 52,
    paddingHorizontal: 22,
    paddingVertical: 13,
  },
  btnFaceCompact: {
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  btnIconSlot: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnTextCol: {
    flexShrink: 1,
    minWidth: 0,
    maxWidth: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnLabel: {
    fontSize: 15.5,
    fontWeight: Platform.OS === 'web' ? '400' : '700',
    letterSpacing: -0.1,
    textAlign: 'center',
  },
  btnLabelCompact: {
    fontSize: 13,
    fontWeight: Platform.OS === 'web' ? '400' : '700',
    letterSpacing: -0.05,
    textAlign: 'center',
  },
  btnSublabel: {
    fontSize: 12,
    fontWeight: '400',
    marginTop: 1,
    textAlign: 'center',
  },
  progressTrack: {
    width: '100%',
    overflow: 'hidden',
  },
  noteCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
  noteThumb: {
    overflow: 'hidden',
    borderWidth: 1,
  },
  noteImg: {
    width: '100%',
    height: '100%',
  },
  noteText: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '400',
    lineHeight: 19,
  },
  confettiHost: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 40,
  },
  themePill: {
    width: 38,
    height: 38,
    borderRadius: 13,
    borderWidth: 1,
    borderBottomWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
