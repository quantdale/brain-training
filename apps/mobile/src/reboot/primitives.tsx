/**
 * Legacy primitives bridge -> PRISM Obsidian/Alabaster visual language.
 * Keeps secondary routes (/rewards, /data-management, etc.) cohesive with
 * PRISM's Instrument Serif display typography and pure luminous pill CTAs.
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
import { mindTitleForLevel } from '@/prism/primitives';
import { PrismFonts } from '@/prism/theme';
import { THEME_SETTINGS_KEY } from '@/theme/registry';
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
          fontFamily: PrismFonts.sans,
          letterSpacing: 1.1,
          fontWeight: '600',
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
  size = 40,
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
          lineHeight: Math.round(size * 1.06),
          letterSpacing: -0.4,
          fontFamily: PrismFonts.serif,
          fontWeight: '400',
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

export function LiveSparkPulse({ color, size = 7 }: { color?: string; size?: number }) {
  const p = useCortexTheme();
  const { reduceAnimationsOverride } = useSettings();
  const scale = useRef(new Animated.Value(1)).current;
  const opacity = useRef(new Animated.Value(0.8)).current;

  useEffect(() => {
    if (reduceAnimationsOverride) return;
    const loop = Animated.loop(
      Animated.parallel([
        Animated.sequence([
          Animated.timing(scale, {
            toValue: 1.7,
            duration: 1200,
            easing: Easing.out(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(scale, {
            toValue: 1,
            duration: 1200,
            easing: Easing.in(Easing.ease),
            useNativeDriver: true,
          }),
        ]),
        Animated.sequence([
          Animated.timing(opacity, {
            toValue: 0.15,
            duration: 1200,
            useNativeDriver: true,
          }),
          Animated.timing(opacity, {
            toValue: 0.8,
            duration: 1200,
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
  trailing,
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
  const scale = useRef(new Animated.Value(1)).current;

  const palette = (() => {
    switch (variant) {
      case 'secondary':
        return {
          face: p.dark ? 'rgba(255,255,255,0.08)' : 'rgba(12,13,17,0.06)',
          ink: p.ink,
          border: p.ruleStrong,
        };
      case 'ghost':
        return {
          face: 'transparent',
          ink: p.ink,
          border: p.rule,
        };
      case 'phosphor':
      case 'primary':
      default:
        return {
          face: p.ctaBg,
          ink: p.ctaInk,
          border: 'transparent',
        };
    }
  })();

  const handlePressIn = () => {
    if (disabled) return;
    Animated.spring(scale, {
      toValue: 0.97,
      speed: 40,
      bounciness: 2,
      useNativeDriver: true,
    }).start();
  };

  const handlePressOut = () => {
    Animated.spring(scale, {
      toValue: 1,
      speed: 28,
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

  return (
    <Pressable
      testID={testID}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      onPress={handlePress}
      style={[{ opacity: disabled ? 0.45 : 1 }, style]}>
      <Animated.View
        style={{
          minHeight: 56,
          paddingHorizontal: 22,
          paddingVertical: 14,
          borderRadius: 999,
          backgroundColor: palette.face,
          borderWidth: palette.border === 'transparent' ? 0 : 1,
          borderColor: palette.border,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 10,
          transform: [{ scale }],
        }}>
        {leading}
        <View style={{ alignItems: 'center' }}>
          <Text
            style={{
              color: palette.ink,
              fontFamily: PrismFonts.sans,
              fontSize: 16,
              fontWeight: '700',
              letterSpacing: -0.2,
            }}>
            {label}
          </Text>
          {sublabel ? (
            <Text
              style={{
                color: palette.ink,
                opacity: 0.68,
                fontFamily: PrismFonts.sans,
                fontSize: 12,
                marginTop: 1,
              }}>
              {sublabel}
            </Text>
          ) : null}
        </View>
        {typeof trailing === 'string' ? (
          <Text style={{ color: palette.ink, fontSize: 18, fontWeight: '600' }}>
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
      accessibilityLabel={p.dark ? 'Switch to Alabaster light mode' : 'Switch to Obsidian dark mode'}
      testID="cortex-theme-toggle"
      style={({ pressed }) => ({
        width: 38,
        height: 38,
        borderRadius: 19,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: p.dark ? 'rgba(255,255,255,0.08)' : 'rgba(12,13,17,0.06)',
        borderWidth: 1,
        borderColor: p.rule,
        opacity: pressed ? 0.72 : 1,
      })}>
      {p.dark ? (
        <Sun size={16} color={p.ink} strokeWidth={2} />
      ) : (
        <Moon size={16} color={p.ink} strokeWidth={2} />
      )}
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
  const defaultBottom = Platform.OS === 'web' ? 120 : 112;
  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={{ flex: 1, backgroundColor: p.paper }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingHorizontal: 22,
          paddingTop: 14,
          paddingBottom: bottomPad ?? defaultBottom,
        }}>
        <View style={{ width: '100%', maxWidth: 640, alignSelf: 'center' }}>
          {children}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

export function CortexMasthead({
  title,
  subtitle,
  right,
}: {
  chapter?: string;
  title: string;
  subtitle?: string;
  right?: ReactNode;
}) {
  const p = useCortexTheme();
  return (
    <View style={{ marginBottom: 20 }}>
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 10,
        }}>
        <DisplayHead size={40}>{title}</DisplayHead>
        {right}
      </View>
      {subtitle ? (
        <Text
          style={{
            color: p.inkSecondary,
            fontFamily: PrismFonts.sans,
            fontSize: 15,
            lineHeight: 22,
          }}>
          {subtitle}
        </Text>
      ) : null}
    </View>
  );
}

export function rankForLevel(level: number): { title: string; badge: string } {
  const m = mindTitleForLevel(level);
  return { title: m.title, badge: m.tier.toUpperCase() };
}

export type { CortexPalette };
