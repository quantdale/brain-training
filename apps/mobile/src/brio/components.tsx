/**
 * BRIO — Calm, Refined Elevate-Grade UI Primitives.
 *
 * Replaces chunky cartoon keycap lips and neon confetti with poised,
 * hairline-bordered surfaces, crisp spring scale feedback, clean thin progress
 * tracks, and zero web-console warnings (`useNativeDriver: Platform.OS !== 'web'`).
 */
import * as Haptics from 'expo-haptics';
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
  type PressableProps,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  enqueuePreferenceWrite,
  preferenceChangesBlocked,
} from '@/components/settings/profile-preferences';
import { useOptionalSettings } from '@/components/settings/settings-provider';
import { showToast } from '@/components/ui/toast';
import { getDb } from '@/db';
import { THEME_SETTINGS_KEY } from '@/theme/registry';
import { BRIO_ART } from './artwork';
import {
  BrioFonts,
  useBrioHapticsEnabled,
  useBrioTheme,
} from './theme';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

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

export function BrioScreen({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useBrioTheme();
  return (
    <SafeAreaView
      edges={['top']}
      style={[styles.screen, { backgroundColor: t.canvas }, style]}>
      {children}
    </SafeAreaView>
  );
}

/**
 * Refined Elevate-grade primary/secondary button.
 * Crisp rounded geometry (`borderRadius: 14`), subtle spring press (`0.985`),
 * zero cartoon bottom lips, zero loud gloss stripes.
 */
export type TactileButtonTone = 'primary' | 'mint' | 'amber' | 'coral' | 'surface' | 'custom';

export function TactileButton({
  label,
  sublabel,
  onPress,
  tone = 'primary',
  fillColor,
  lipColor: _lipColor,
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
  const scale = useRef(new Animated.Value(1)).current;

  const colors = useMemo(() => {
    if (tone === 'custom' && fillColor) {
      return {
        fill: fillColor,
        ink: inkColor ?? '#FFFFFF',
        border: 'transparent',
      };
    }
    switch (tone) {
      case 'mint':
        return { fill: t.mint, ink: t.mintOn, border: 'transparent' };
      case 'amber':
        return { fill: t.amber, ink: t.amberOn, border: 'transparent' };
      case 'coral':
        return { fill: t.coral, ink: t.coralOn, border: 'transparent' };
      case 'surface':
        return { fill: t.surface, ink: t.ink, border: t.border };
      case 'primary':
      default:
        return { fill: t.primary, ink: t.primaryOn, border: 'transparent' };
    }
  }, [fillColor, inkColor, t, tone]);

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
        Animated.spring(scale, {
          toValue: 0.98,
          stiffness: 420,
          damping: 26,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPressOut={() => {
        Animated.spring(scale, {
          toValue: 1,
          stiffness: 380,
          damping: 24,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      style={[{ opacity: disabled ? 0.48 : 1 }, style]}>
      <Animated.View
        style={[
          styles.btnFace,
          compact ? styles.btnFaceCompact : styles.btnFaceRegular,
          {
            backgroundColor: colors.fill,
            borderColor: colors.border,
            borderWidth: colors.border === 'transparent' ? 0 : 1,
            borderRadius: compact ? 12 : 14,
            transform: [{ scale }],
          },
        ]}>
        {leftIcon ? <View style={styles.btnIconSlot}>{leftIcon}</View> : null}
        <View style={styles.btnTextCol}>
          <Text
            numberOfLines={1}
            style={[
              compact ? styles.btnLabelCompact : styles.btnLabel,
              { color: colors.ink, fontFamily: BrioFonts.display },
            ]}>
            {label}
          </Text>
          {sublabel ? (
            <Text
              numberOfLines={1}
              style={[
                styles.btnSublabel,
                {
                  color: tone === 'surface' ? t.inkSecondary : 'rgba(255,255,255,0.82)',
                  fontFamily: BrioFonts.sans,
                },
              ]}>
              {sublabel}
            </Text>
          ) : null}
        </View>
        {rightIcon ? <View style={styles.btnIconSlot}>{rightIcon}</View> : null}
      </Animated.View>
    </Pressable>
  );
}

/**
 * Calm Elevate-grade hairline card (1px crisp border, soft shadow in light mode).
 */
export function TactileCard({
  children,
  onPress,
  backgroundColor,
  borderColor,
  lipColor: _lipColor,
  padding = 18,
  radius = 16,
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
  const scale = useRef(new Animated.Value(1)).current;

  const cardStyle: ViewStyle = {
    backgroundColor: backgroundColor ?? t.surface,
    borderColor: borderColor ?? t.border,
    borderWidth: 1,
    borderRadius: radius,
    padding,
    boxShadow: t.dark ? 'none' : '0 1px 4px rgba(15, 23, 42, 0.04)',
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
        Animated.spring(scale, {
          toValue: 0.985,
          stiffness: 420,
          damping: 26,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPressOut={() => {
        Animated.spring(scale, {
          toValue: 1,
          stiffness: 380,
          damping: 24,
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
 * Lightweight spring pressable for pills, rows, and icon buttons.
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
}: {
  children: ReactNode;
  onPress?: () => void;
  haptic?: 'light' | 'medium' | 'selection' | 'success' | 'none';
  disabled?: boolean;
  hitSlop?: PressableProps['hitSlop'];
  style?: StyleProp<ViewStyle>;
  testID?: string;
  accessibilityLabel?: string;
}) {
  const haptics = useBrioHapticsEnabled();
  const scale = useRef(new Animated.Value(1)).current;

  return (
    <Pressable
      testID={testID}
      disabled={disabled}
      hitSlop={hitSlop}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={() => {
        if (haptic !== 'none') fireHaptic(haptic, haptics);
        onPress?.();
      }}
      onPressIn={() => {
        Animated.spring(scale, {
          toValue: 0.97,
          stiffness: 440,
          damping: 26,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      }}
      onPressOut={() => {
        Animated.spring(scale, {
          toValue: 1,
          stiffness: 380,
          damping: 24,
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
 * Clean, understated progress bar (Elevate style: smooth solid fill, no candy gloss).
 */
export function ShinyProgressBar({
  progress,
  color,
  height = 6,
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
  const pct = clamped > 0 ? Math.max(4, Math.round(clamped * 100)) : 0;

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
          }}
        />
      ) : null}
    </View>
  );
}

/**
 * Very subtle calm hover/breathing motion (disabled when reduced motion is active).
 */
export function FloatingBob({
  children,
  amplitude = 2.5,
  duration = 3600,
  style,
}: {
  children: ReactNode;
  amplitude?: number;
  duration?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const ctx = useOptionalSettings();
  const reduced = Boolean(ctx?.reduceAnimationsOverride);
  const y = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reduced) {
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
  }, [amplitude, duration, reduced, y]);

  return (
    <Animated.View style={[style, { transform: [{ translateY: y }] }]}>
      {children}
    </Animated.View>
  );
}

/**
 * Quiet editorial note callout (retained export name for clean compatibility).
 */
export function PipCompanion({
  mood = 'happy',
  size = 44,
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
          borderRadius: 12,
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
          backgroundColor: t.surface,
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
 * Subtle restrained celebration particles in muted editorial tones.
 */
const MUTED_CELEBRATION = ['#2B5CE6', '#2E7D5B', '#B8732F', '#6A5A9E', '#2A7585', '#B85A68'];

export function ConfettiBurst({
  trigger,
  count = 10,
  radius = 64,
}: {
  trigger: number;
  count?: number;
  radius?: number;
}) {
  const ctx = useOptionalSettings();
  const reduced = Boolean(ctx?.reduceAnimationsOverride);
  const anim = useRef(new Animated.Value(0)).current;
  const [visible, setVisible] = useState(false);

  const particles = useMemo(
    () =>
      Array.from({ length: count }, (_, idx) => {
        const angle = (idx / count) * Math.PI * 2;
        const dist = radius * (0.65 + ((idx * 29) % 10) / 25);
        return {
          dx: Math.cos(angle) * dist,
          dy: Math.sin(angle) * dist,
          size: idx % 2 === 0 ? 6 : 5,
          color: MUTED_CELEBRATION[idx % MUTED_CELEBRATION.length],
        };
      }),
    [count, radius],
  );

  useEffect(() => {
    if (trigger <= 0 || reduced) return;
    setVisible(true);
    anim.setValue(0);
    Animated.timing(anim, {
      toValue: 1,
      duration: 560,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start(({ finished }) => {
      if (finished) setVisible(false);
    });
  }, [anim, reduced, trigger]);

  if (!visible || reduced) return null;

  return (
    <View style={[styles.confettiHost, { pointerEvents: 'none' }]}>
      {particles.map((pt, i) => {
        const translateX = anim.interpolate({ inputRange: [0, 1], outputRange: [0, pt.dx] });
        const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [0, pt.dy] });
        const opacity = anim.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 0.85, 0] });
        const scale = anim.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0.4, 1, 0.2] });
        return (
          <Animated.View
            key={i}
            style={{
              position: 'absolute',
              width: pt.size,
              height: pt.size,
              borderRadius: pt.size / 2,
              backgroundColor: pt.color,
              opacity,
              transform: [{ translateX }, { translateY }, { scale }],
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
  const ctx = useOptionalSettings();
  const reduced = Boolean(ctx?.reduceAnimationsOverride);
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
 * Quiet 1-tap Light ↔ Dark appearance toggle.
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
      console.error('[brio] failed to persist appearance', error);
      showToast({ title: "Couldn't save appearance", tone: 'danger' });
    });
  };

  return (
    <BrioPressable
      onPress={toggle}
      haptic="selection"
      hitSlop={6}
      accessibilityLabel={t.dark ? 'Switch to Light mode' : 'Switch to Dark mode'}
      style={[
        styles.themePill,
        {
          backgroundColor: t.surface,
          borderColor: t.border,
        },
      ]}>
      {t.dark ? (
        <Sun size={16} color={t.inkSecondary} strokeWidth={2} />
      ) : (
        <Moon size={16} color={t.inkSecondary} strokeWidth={2} />
      )}
    </BrioPressable>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  btnFace: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  btnFaceRegular: {
    minHeight: 50,
    paddingHorizontal: 20,
    paddingVertical: 13,
  },
  btnFaceCompact: {
    minHeight: 40,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  btnIconSlot: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnTextCol: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnLabel: {
    fontSize: 15,
    fontWeight: Platform.OS === 'web' ? '400' : '700',
    letterSpacing: -0.15,
  },
  btnLabelCompact: {
    fontSize: 13,
    fontWeight: Platform.OS === 'web' ? '400' : '700',
    letterSpacing: -0.1,
  },
  btnSublabel: {
    fontSize: 12,
    fontWeight: '500',
    marginTop: 1,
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
    borderRadius: 14,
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
    fontWeight: '500',
    lineHeight: 19,
  },
  confettiHost: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 40,
  },
  themePill: {
    width: 36,
    height: 36,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
