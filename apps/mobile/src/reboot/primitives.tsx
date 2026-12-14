/**
 * CORTEX — Shared Architectural UI Primitives.
 *
 * Tactile 3D-lipped keys, crisp editorial mastheads, monospaced observatory
 * plates, animated phosphor pulse, and a 1-tap Light/Dark theme switcher.
 */
import * as Haptics from 'expo-haptics';
import { Moon, Sun } from 'lucide-react-native';
import { useEffect, useRef, type ReactNode } from 'react';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useSettings } from '@/components/settings/settings-provider';
import { enqueuePreferenceWrite } from '@/components/settings/profile-preferences';
import { getDb } from '@/db';
import { THEME_SETTINGS_KEY } from '@/theme/registry';
import { Fonts } from '@/theme/tokens';
import { useCortexTheme, type CortexPalette } from './theme';

export function MonoLabel({
  children,
  color,
  size = 11,
  style,
}: {
  children: ReactNode;
  color?: string;
  size?: number;
  style?: StyleProp<TextStyle>;
}) {
  const p = useCortexTheme();
  return (
    <Text
      style={[
        {
          color: color ?? p.muted,
          fontSize: size,
          fontFamily: Fonts.mono,
          letterSpacing: 1.5,
          fontWeight: '700',
          textTransform: 'uppercase',
        },
        style,
      ]}>
      {children}
    </Text>
  );
}

export function DisplayHead({
  children,
  size = 42,
  color,
  style,
}: {
  children: ReactNode;
  size?: number;
  color?: string;
  style?: StyleProp<TextStyle>;
}) {
  const p = useCortexTheme();
  return (
    <Text
      style={[
        {
          color: color ?? p.ink,
          fontSize: size,
          lineHeight: Math.round(size * 1.03),
          letterSpacing: -size * 0.045,
          fontFamily: Fonts.sans,
          fontWeight: '800',
        },
        style,
      ]}>
      {children}
    </Text>
  );
}

export function EditorialRule({ marginVertical = 18 }: { marginVertical?: number }) {
  const p = useCortexTheme();
  return (
    <View
      style={{
        height: StyleSheet.hairlineWidth,
        backgroundColor: p.rule,
        marginVertical,
      }}
    />
  );
}

export function LiveSparkPulse({ color, size = 8 }: { color?: string; size?: number }) {
  const p = useCortexTheme();
  const { reduceAnimationsOverride } = useSettings();
  const scale = useRef(new Animated.Value(1)).current;
  const opacity = useRef(new Animated.Value(0.85)).current;

  useEffect(() => {
    if (reduceAnimationsOverride) return;
    const loop = Animated.loop(
      Animated.parallel([
        Animated.sequence([
          Animated.timing(scale, {
            toValue: 1.65,
            duration: 1100,
            easing: Easing.out(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(scale, {
            toValue: 1,
            duration: 1100,
            easing: Easing.in(Easing.ease),
            useNativeDriver: true,
          }),
        ]),
        Animated.sequence([
          Animated.timing(opacity, {
            toValue: 0.18,
            duration: 1100,
            useNativeDriver: true,
          }),
          Animated.timing(opacity, {
            toValue: 0.85,
            duration: 1100,
            useNativeDriver: true,
          }),
        ]),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity, reduceAnimationsOverride, scale]);

  const fill = color ?? p.phosphor;
  return (
    <View style={{ width: size * 2, height: size * 2, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View
        style={{
          position: 'absolute',
          width: size,
          height: size,
          borderRadius: size,
          backgroundColor: fill,
          opacity,
          transform: [{ scale }],
        }}
      />
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size,
          backgroundColor: fill,
        }}
      />
    </View>
  );
}

export type TactileKeyVariant = 'primary' | 'phosphor' | 'secondary' | 'ghost';

export function TactileKey({
  label,
  sublabel,
  onPress,
  variant = 'primary',
  disabled = false,
  trailing = '↗',
  leading,
  style,
  testID,
}: {
  label: string;
  sublabel?: string;
  onPress: () => void;
  variant?: TactileKeyVariant;
  disabled?: boolean;
  trailing?: string | ReactNode;
  leading?: ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const p = useCortexTheme();
  const { settings } = useSettings();
  const pressAnim = useRef(new Animated.Value(0)).current;

  const palette = (() => {
    switch (variant) {
      case 'phosphor':
        return {
          face: p.phosphor,
          lip: p.dark ? '#89A825' : '#8BA924',
          ink: p.phosphorInk,
          border: 'transparent',
          hasLip: true,
        };
      case 'secondary':
        return {
          face: p.vellum,
          lip: p.rule,
          ink: p.ink,
          border: p.rule,
          hasLip: true,
        };
      case 'ghost':
        return {
          face: 'transparent',
          lip: 'transparent',
          ink: p.ink,
          border: p.rule,
          hasLip: false,
        };
      case 'primary':
      default:
        return {
          face: p.ctaBg,
          lip: p.ctaLip,
          ink: p.ctaInk,
          border: 'transparent',
          hasLip: true,
        };
    }
  })();

  const handlePressIn = () => {
    if (disabled) return;
    Animated.timing(pressAnim, {
      toValue: 1,
      duration: 60,
      useNativeDriver: true,
    }).start();
  };

  const handlePressOut = () => {
    Animated.spring(pressAnim, {
      toValue: 0,
      speed: 32,
      bounciness: 6,
      useNativeDriver: true,
    }).start();
  };

  const handlePress = () => {
    if (disabled) return;
    if (settings.haptics && Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
    onPress();
  };

  const translateY = pressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, palette.hasLip ? 3 : 1],
  });

  return (
    <Pressable
      testID={testID}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      onPress={handlePress}
      style={[
        {
          opacity: disabled ? 0.48 : 1,
          paddingBottom: palette.hasLip ? 4 : 0,
          backgroundColor: palette.hasLip ? palette.lip : 'transparent',
          borderRadius: 14,
        },
        style,
      ]}>
      <Animated.View
        style={{
          minHeight: 54,
          paddingHorizontal: 18,
          paddingVertical: 13,
          borderRadius: 14,
          backgroundColor: palette.face,
          borderWidth: palette.border === 'transparent' ? 0 : 1.5,
          borderColor: palette.border,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          transform: [{ translateY }],
        }}>
        {leading}
        <View style={{ flex: 1 }}>
          <Text
            style={{
              color: palette.ink,
              fontFamily: Fonts.sans,
              fontSize: 16,
              fontWeight: '800',
              letterSpacing: -0.2,
            }}>
            {label}
          </Text>
          {sublabel ? (
            <Text
              style={{
                color: palette.ink,
                opacity: 0.72,
                fontFamily: Fonts.sans,
                fontSize: 12,
                marginTop: 2,
              }}>
              {sublabel}
            </Text>
          ) : null}
        </View>
        {typeof trailing === 'string' ? (
          <Text style={{ color: palette.ink, fontSize: 20, fontWeight: '700' }}>
            {trailing}
          </Text>
        ) : (
          trailing
        )}
      </Animated.View>
    </Pressable>
  );
}

export function ThemeQuickToggle() {
  const p = useCortexTheme();
  const { setThemeId, settings } = useSettings();

  const toggle = () => {
    const nextId = p.dark ? 'light' : 'dark';
    if (settings.haptics && Platform.OS !== 'web') {
      void Haptics.selectionAsync().catch(() => {});
    }
    setThemeId(nextId);
    void enqueuePreferenceWrite(() =>
      getDb().profile.update({ settings: { [THEME_SETTINGS_KEY]: nextId } }),
    ).catch(() => {});
  };

  return (
    <Pressable
      onPress={toggle}
      accessibilityRole="button"
      accessibilityLabel={p.dark ? 'Switch to sunlit light mode' : 'Switch to nocturnal dark mode'}
      testID="cortex-theme-toggle"
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 11,
        paddingVertical: 7,
        borderRadius: 999,
        backgroundColor: p.vellum,
        borderWidth: 1,
        borderColor: p.rule,
        opacity: pressed ? 0.75 : 1,
      })}>
      {p.dark ? (
        <Sun size={14} color={p.phosphor} strokeWidth={2.3} />
      ) : (
        <Moon size={14} color={p.ink} strokeWidth={2.3} />
      )}
      <Text
        style={{
          color: p.ink,
          fontFamily: Fonts.mono,
          fontSize: 10,
          fontWeight: '700',
          letterSpacing: 1,
        }}>
        {p.dark ? 'LIGHT' : 'DARK'}
      </Text>
    </Pressable>
  );
}

export function CortexFrame({
  children,
  bottomPad,
}: {
  children: ReactNode;
  bottomPad?: number;
}) {
  const p = useCortexTheme();
  const defaultBottom = Platform.OS === 'web' ? 104 : 36;
  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={{ flex: 1, backgroundColor: p.paper }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 14,
          paddingBottom: bottomPad ?? defaultBottom,
        }}>
        <View style={{ width: '100%', maxWidth: 680, alignSelf: 'center' }}>
          {children}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

export function CortexMasthead({
  chapter,
  title,
  subtitle,
  right,
}: {
  chapter: string;
  title: string;
  subtitle?: string;
  right?: ReactNode;
}) {
  const p = useCortexTheme();
  return (
    <View style={{ marginBottom: 18 }}>
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 16,
          gap: 10,
        }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View
            style={{
              width: 8,
              height: 8,
              borderRadius: 2,
              backgroundColor: p.dark ? p.phosphor : p.ctaBg,
            }}
          />
          <MonoLabel color={p.ink} size={11}>
            CORTEX
          </MonoLabel>
          <MonoLabel color={p.muted} size={11}>
            / {chapter}
          </MonoLabel>
        </View>
        {right}
      </View>
      <DisplayHead size={40}>{title}</DisplayHead>
      {subtitle ? (
        <Text
          style={{
            color: p.inkSecondary,
            fontFamily: Fonts.sans,
            fontSize: 15,
            lineHeight: 22,
            marginTop: 8,
          }}>
          {subtitle}
        </Text>
      ) : null}
    </View>
  );
}

export function rankForLevel(level: number): { title: string; badge: string } {
  if (level >= 25) return { title: 'Grand Astrolabe', badge: 'TIER V' };
  if (level >= 15) return { title: 'Signal Architect', badge: 'TIER IV' };
  if (level >= 8) return { title: 'Pattern Cartographer', badge: 'TIER III' };
  if (level >= 4) return { title: 'Field Observer', badge: 'TIER II' };
  return { title: 'Observatory Initiate', badge: 'TIER I' };
}

export type { CortexPalette };
