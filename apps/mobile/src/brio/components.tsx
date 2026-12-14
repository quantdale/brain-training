/**
 * BRIO — Tactile Consumer UI Primitives & Micro-Interaction Motion Kit.
 *
 * Inspired by Brilliant, Duolingo, Peak, and Apple Arcade:
 *  - Physical 3D keycap push buttons (`TactileButton`) with real 4px bottom lip depression
 *  - Crisp physical-depth cards (`TactileCard`)
 *  - Glossy candy-highlight progress bars (`ShinyProgressBar`)
 *  - Expressive companion mascot (`PipCompanion`) with gentle float + witty speech bubble
 *  - Radial celebratory confetti burst (`ConfettiBurst`)
 *  - Rolling tabular odometer (`AnimatedScore`)
 *  - Clean Daylight / Midnight toggle (`ThemeSwitchPill`)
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
import { getDb } from '@/db';
import { THEME_SETTINGS_KEY } from '@/theme/registry';
import { BRIO_ART } from './artwork';
import {
  BrioFonts,
  useBrioHapticsEnabled,
  useBrioTheme,
} from './theme';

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

/**
 * Full-bleed safe-area screen host with consistent Daylight/Midnight canvas.
 */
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
 * Tactile 3D physical keycap push button (Brilliant × Duolingo craft).
 * Press compresses the face cleanly down into its 4px physical bottom lip.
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
  const pressAnim = useRef(new Animated.Value(0)).current;

  const colors = useMemo(() => {
    if (tone === 'custom' && fillColor) {
      return {
        fill: fillColor,
        lip: lipColor ?? t.primaryLip,
        ink: inkColor ?? '#FFFFFF',
        border: 'transparent',
      };
    }
    switch (tone) {
      case 'mint':
        return { fill: t.mint, lip: t.mintLip, ink: '#FFFFFF', border: 'transparent' };
      case 'amber':
        return { fill: t.amber, lip: t.amberLip, ink: '#FFFFFF', border: 'transparent' };
      case 'coral':
        return { fill: t.coral, lip: t.coralLip, ink: '#FFFFFF', border: 'transparent' };
      case 'surface':
        return { fill: t.surface, lip: t.cardLip, ink: t.ink, border: t.border };
      case 'primary':
      default:
        return { fill: t.primary, lip: t.primaryLip, ink: t.primaryOn, border: 'transparent' };
    }
  }, [fillColor, inkColor, lipColor, t, tone]);

  const lipDepth = compact ? 3 : 4;

  const translateY = pressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, lipDepth],
  });

  const handlePressIn = () => {
    if (disabled) return;
    fireHaptic('light', haptics);
    Animated.timing(pressAnim, {
      toValue: 1,
      duration: 60,
      useNativeDriver: true,
    }).start();
  };

  const handlePressOut = () => {
    Animated.spring(pressAnim, {
      toValue: 0,
      stiffness: 420,
      damping: 22,
      useNativeDriver: true,
    }).start();
  };

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      style={[
        styles.tactileBtnWrap,
        {
          paddingBottom: lipDepth,
          opacity: disabled ? 0.5 : 1,
        },
        style,
      ]}>
      {/* Physical bottom lip */}
      <View
        pointerEvents="none"
        style={[
          styles.tactileBtnLip,
          {
            top: lipDepth,
            backgroundColor: colors.lip,
            borderRadius: compact ? 15 : 18,
          },
        ]}
      />
      {/* Moving top face */}
      <Animated.View
        style={[
          styles.tactileBtnFace,
          compact ? styles.tactileBtnFaceCompact : styles.tactileBtnFaceRegular,
          {
            backgroundColor: colors.fill,
            borderColor: colors.border,
            borderWidth: colors.border === 'transparent' ? 0 : 1.5,
            borderRadius: compact ? 15 : 18,
            transform: [{ translateY }],
          },
        ]}>
        {/* Crisp top inner gloss line */}
        {tone !== 'surface' ? (
          <View pointerEvents="none" style={styles.btnSpecularLine} />
        ) : null}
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
                  color: tone === 'surface' ? t.inkSecondary : 'rgba(255,255,255,0.84)',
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
 * Tactile 3D-edged consumer card (optional spring-pressable).
 */
export function TactileCard({
  children,
  onPress,
  backgroundColor,
  borderColor,
  lipColor,
  padding = 18,
  radius = 22,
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

  const cardBg = backgroundColor ?? t.surface;
  const cardBorder = borderColor ?? t.border;
  const cardLip = lipColor ?? t.cardLip;

  const cardStyle: ViewStyle = {
    backgroundColor: cardBg,
    borderColor: cardBorder,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    borderBottomColor: cardLip,
    borderRadius: radius,
    padding,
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
          toValue: 0.975,
          stiffness: 420,
          damping: 22,
          useNativeDriver: true,
        }).start();
      }}
      onPressOut={() => {
        Animated.spring(scale, {
          toValue: 1,
          stiffness: 360,
          damping: 20,
          useNativeDriver: true,
        }).start();
      }}>
      <Animated.View style={[cardStyle, style, { transform: [{ scale }] }]}>
        {children}
      </Animated.View>
    </Pressable>
  );
}

/**
 * SpringPressable — Lightweight physical spring tap wrapper for icons, pills, tiles.
 */
export function BrioPressable({
  children,
  onPress,
  haptic = 'selection',
  disabled = false,
  style,
  testID,
  accessibilityLabel,
}: {
  children: ReactNode;
  onPress?: () => void;
  haptic?: 'light' | 'medium' | 'selection' | 'success' | 'none';
  disabled?: boolean;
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
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={() => {
        if (haptic !== 'none') fireHaptic(haptic, haptics);
        onPress?.();
      }}
      onPressIn={() => {
        Animated.spring(scale, {
          toValue: 0.95,
          stiffness: 450,
          damping: 22,
          useNativeDriver: true,
        }).start();
      }}
      onPressOut={() => {
        Animated.spring(scale, {
          toValue: 1,
          stiffness: 380,
          damping: 18,
          useNativeDriver: true,
        }).start();
      }}>
      <Animated.View style={[style, { transform: [{ scale }] }]}>
        {children}
      </Animated.View>
    </Pressable>
  );
}

/**
 * Glossy Duolingo / Brilliant progress bar with inner top shine highlight.
 */
export function ShinyProgressBar({
  progress,
  color,
  height = 12,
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
        styles.shinyTrack,
        {
          height,
          borderRadius: height / 2,
          backgroundColor: trackColor ?? t.track,
        },
        style,
      ]}>
      {pct > 0 ? (
        <View
          style={[
            styles.shinyFill,
            {
              width: `${pct}%`,
              height,
              borderRadius: height / 2,
              backgroundColor: fillColor,
            },
          ]}>
          <View
            style={[
              styles.shinyGloss,
              {
                height: Math.max(2, Math.round(height * 0.28)),
                borderRadius: height / 2,
              },
            ]}
          />
        </View>
      ) : null}
    </View>
  );
}

/**
 * Gentle levitating motion wrapper for 3D sculptures & Pip mascot.
 */
export function FloatingBob({
  children,
  amplitude = 5,
  duration = 2800,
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
          useNativeDriver: true,
        }),
        Animated.timing(y, {
          toValue: amplitude * 0.6,
          duration: duration / 2,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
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
 * Expressive Pip Companion Mascot with optional crisp speech bubble.
 */
export function PipCompanion({
  mood = 'happy',
  size = 64,
  message,
  onPress,
}: {
  mood?: 'happy' | 'celebrate' | 'focus';
  size?: number;
  message?: string;
  onPress?: () => void;
}) {
  const t = useBrioTheme();
  const source =
    mood === 'celebrate'
      ? BRIO_ART.pipCelebrate
      : mood === 'focus'
        ? BRIO_ART.pipFocus
        : BRIO_ART.pipHappy;

  const avatar = (
    <FloatingBob amplitude={3} duration={2600}>
      <View
        style={[
          styles.pipAvatarFrame,
          {
            width: size,
            height: size,
            borderRadius: Math.round(size * 0.32),
            borderColor: t.border,
            backgroundColor: mood === 'celebrate' ? '#FFF7E6' : mood === 'focus' ? '#EEFBF6' : '#EEF1FF',
          },
        ]}>
        <Image source={source} style={styles.pipAvatarImg} resizeMode="cover" />
      </View>
    </FloatingBob>
  );

  if (!message) {
    return onPress ? (
      <BrioPressable onPress={onPress} haptic="medium">
        {avatar}
      </BrioPressable>
    ) : (
      avatar
    );
  }

  return (
    <View style={styles.pipRow}>
      {onPress ? (
        <BrioPressable onPress={onPress} haptic="medium">
          {avatar}
        </BrioPressable>
      ) : (
        avatar
      )}
      <View
        style={[
          styles.speechBubble,
          {
            backgroundColor: t.surface,
            borderColor: t.border,
            borderBottomColor: t.cardLip,
          },
        ]}>
        <Text
          style={[
            styles.speechText,
            { color: t.ink, fontFamily: BrioFonts.sans },
          ]}>
          {message}
        </Text>
      </View>
    </View>
  );
}

/**
 * Radial playful confetti burst triggered whenever `trigger` increments.
 */
const CONFETTI_COLORS = ['#FF4D6D', '#FF9500', '#FACC15', '#10B981', '#3B82F6', '#8B5CF6', '#06B6D4'];

export function ConfettiBurst({
  trigger,
  count = 16,
  radius = 84,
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
        const angle = (idx / count) * Math.PI * 2 + (idx % 2 === 0 ? 0.14 : -0.14);
        const dist = radius * (0.62 + ((idx * 37) % 10) / 22);
        return {
          dx: Math.cos(angle) * dist,
          dy: Math.sin(angle) * dist,
          size: idx % 3 === 0 ? 9 : 7,
          color: CONFETTI_COLORS[idx % CONFETTI_COLORS.length],
          round: idx % 2 === 0,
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
      duration: 680,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) setVisible(false);
    });
  }, [anim, reduced, trigger]);

  if (!visible || reduced) return null;

  return (
    <View pointerEvents="none" style={styles.confettiHost}>
      {particles.map((pt, i) => {
        const translateX = anim.interpolate({ inputRange: [0, 1], outputRange: [0, pt.dx] });
        const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [0, pt.dy] });
        const opacity = anim.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 1, 0] });
        const scale = anim.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0.3, 1.15, 0.2] });
        return (
          <Animated.View
            key={i}
            style={{
              position: 'absolute',
              width: pt.size,
              height: pt.size,
              borderRadius: pt.round ? pt.size / 2 : 2.5,
              backgroundColor: pt.color,
              opacity,
              transform: [{ translateX }, { translateY }, { scale }, { rotate: `${i * 35}deg` }],
            }}
          />
        );
      })}
    </View>
  );
}

/**
 * Smooth rolling tabular number display.
 */
export function AnimatedScore({
  value,
  prefix = '',
  suffix = '',
  duration = 560,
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
 * Quick 1-tap Daylight ↔ Midnight appearance toggle pill.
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
    ).catch(() => {});
  };

  return (
    <BrioPressable
      onPress={toggle}
      haptic="selection"
      accessibilityLabel={t.dark ? 'Switch to Daylight mode' : 'Switch to Midnight mode'}
      style={[
        styles.themePill,
        {
          backgroundColor: t.surface,
          borderColor: t.border,
          borderBottomColor: t.cardLip,
        },
      ]}>
      {t.dark ? (
        <Sun size={16} color={t.amber} strokeWidth={2.4} />
      ) : (
        <Moon size={16} color={t.primary} strokeWidth={2.4} />
      )}
    </BrioPressable>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  tactileBtnWrap: {
    position: 'relative',
  },
  tactileBtnLip: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  tactileBtnFace: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    overflow: 'hidden',
  },
  tactileBtnFaceRegular: {
    minHeight: 54,
    paddingHorizontal: 22,
    paddingVertical: 13,
  },
  tactileBtnFaceCompact: {
    minHeight: 42,
    paddingHorizontal: 16,
    paddingVertical: 9,
  },
  btnSpecularLine: {
    position: 'absolute',
    top: 2,
    left: 14,
    right: 14,
    height: 2,
    borderRadius: 99,
    backgroundColor: 'rgba(255, 255, 255, 0.24)',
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
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  btnLabelCompact: {
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: -0.1,
  },
  btnSublabel: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 1,
  },
  shinyTrack: {
    width: '100%',
    overflow: 'hidden',
  },
  shinyFill: {
    position: 'relative',
    overflow: 'hidden',
  },
  shinyGloss: {
    position: 'absolute',
    top: 2,
    left: 6,
    right: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.35)',
  },
  pipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  pipAvatarFrame: {
    overflow: 'hidden',
    borderWidth: 2,
  },
  pipAvatarImg: {
    width: '100%',
    height: '100%',
  },
  speechBubble: {
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 18,
    borderWidth: 1.5,
    borderBottomWidth: 3,
  },
  speechText: {
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 20,
    letterSpacing: -0.1,
  },
  confettiHost: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 40,
  },
  themePill: {
    width: 38,
    height: 38,
    borderRadius: 14,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
