/**
 * PRISM — Sculptural Museum-Grade UI Primitives.
 *
 * Built around radical negative space, pure OLED obsidian surfaces,
 * Instrument Serif editorial typography, floating zero-border 3D artifacts,
 * and luminous Apple/Opal-grade pill CTAs.
 */
import * as Haptics from 'expo-haptics';
import { Moon, Sun } from 'lucide-react-native';
import { type ReactNode } from 'react';
import {
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ImageSourcePropType,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useSettings } from '@/components/settings/settings-provider';
import { enqueuePreferenceWrite } from '@/components/settings/profile-preferences';
import { getDb } from '@/db';
import { THEME_SETTINGS_KEY } from '@/theme/registry';
import { AuraHalo, LevitatingFloat, SpringPressable } from './juice';
import { PrismFonts, usePrismTheme } from './theme';

/**
 * Full-bleed screen shell with generous bottom clearance for the floating dock.
 */
export function PrismScreen({
  children,
  scroll = true,
  horizontalPadding = 22,
  bottomPad,
  backgroundColor,
}: {
  children: ReactNode;
  scroll?: boolean;
  horizontalPadding?: number;
  bottomPad?: number;
  backgroundColor?: string;
}) {
  const p = usePrismTheme();
  const bg = backgroundColor ?? p.canvas;
  const padBottom = bottomPad ?? (Platform.OS === 'web' ? 124 : 118);

  if (!scroll) {
    return (
      <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1, backgroundColor: bg }}>
        <View style={{ flex: 1, width: '100%', maxWidth: 680, alignSelf: 'center' }}>
          {children}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1, backgroundColor: bg }}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: horizontalPadding,
          paddingTop: 10,
          paddingBottom: padBottom,
        }}>
        <View style={{ width: '100%', maxWidth: 640, alignSelf: 'center' }}>
          {children}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

/**
 * Signature editorial Instrument Serif headline — quiet, monumental, unmistakably un-generic.
 */
export function SerifHeading({
  children,
  size = 38,
  italic = false,
  color,
  align = 'left',
  style,
}: {
  children: ReactNode;
  size?: number;
  italic?: boolean;
  color?: string;
  align?: 'left' | 'center' | 'right';
  style?: StyleProp<TextStyle>;
}) {
  const p = usePrismTheme();
  return (
    <Text
      style={[
        {
          color: color ?? p.ink,
          fontFamily: italic ? PrismFonts.serifItalic : PrismFonts.serif,
          fontSize: size,
          lineHeight: Math.round(size * 1.06),
          letterSpacing: -0.4,
          textAlign: align,
          fontWeight: '400',
        },
        style,
      ]}>
      {children}
    </Text>
  );
}

/**
 * Quiet section micro-caption (clean geometric sans, NOT robotic monospace).
 */
export function QuietLabel({
  children,
  color,
  size = 12,
  style,
}: {
  children: ReactNode;
  color?: string;
  size?: number;
  style?: StyleProp<TextStyle>;
}) {
  const p = usePrismTheme();
  return (
    <Text
      style={[
        {
          color: color ?? p.inkMuted,
          fontFamily: PrismFonts.sans,
          fontSize: size,
          fontWeight: '600',
          letterSpacing: 1.1,
          textTransform: 'uppercase',
        },
        style,
      ]}>
      {children}
    </Text>
  );
}

/**
 * Luminous Pill CTA — Opal / Apple Hardware inspired tactile primary button.
 * Pure white on Obsidian, pure obsidian on Alabaster, or tinted prismatic accent.
 */
export function LuminousButton({
  label,
  sublabel,
  onPress,
  variant = 'luminous',
  accentColor,
  leading,
  trailing,
  disabled = false,
  testID,
  style,
}: {
  label: string;
  sublabel?: string;
  onPress: () => void;
  variant?: 'luminous' | 'glass' | 'accent';
  accentColor?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  disabled?: boolean;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const p = usePrismTheme();

  const colors = (() => {
    if (variant === 'accent' && accentColor) {
      return {
        bg: accentColor,
        ink: '#050608',
        border: 'transparent',
      };
    }
    if (variant === 'glass') {
      return {
        bg: p.dark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(12, 13, 17, 0.06)',
        ink: p.ink,
        border: p.rim,
      };
    }
    return {
      bg: p.ctaFill,
      ink: p.ctaInk,
      border: 'transparent',
    };
  })();

  return (
    <SpringPressable
      testID={testID}
      disabled={disabled}
      haptic="medium"
      scaleTo={0.97}
      onPress={onPress}
      style={style}
      contentStyle={[
        styles.luminousBtn,
        {
          backgroundColor: colors.bg,
          borderColor: colors.border,
          borderWidth: colors.border === 'transparent' ? 0 : 1,
        },
      ]}>
      {leading}
      <View style={styles.luminousCopy}>
        <Text
          numberOfLines={1}
          style={[
            styles.luminousLabel,
            { color: colors.ink, fontFamily: PrismFonts.sans },
          ]}>
          {label}
        </Text>
        {sublabel ? (
          <Text
            numberOfLines={1}
            style={[
              styles.luminousSub,
              { color: colors.ink, opacity: 0.65, fontFamily: PrismFonts.sans },
            ]}>
            {sublabel}
          </Text>
        ) : null}
      </View>
      {trailing}
    </SpringPressable>
  );
}

/**
 * Floating 3D optical sculpture seamlessly blended into pure obsidian
 * (or framed inside a refined rounded obsidian vitrine in light mode).
 */
export function FloatingArtifact({
  source,
  size = 220,
  glowColor = '#A5B4FC',
  secondaryGlow,
  levitate = true,
  onPress,
  testID,
}: {
  source: ImageSourcePropType;
  size?: number;
  glowColor?: string;
  secondaryGlow?: string;
  levitate?: boolean;
  onPress?: () => void;
  testID?: string;
}) {
  const p = usePrismTheme();

  const inner = (
    <View
      style={[
        styles.artifactStage,
        {
          width: size,
          height: size,
        },
      ]}>
      <AuraHalo
        color={glowColor}
        secondaryColor={secondaryGlow}
        size={size * 1.42}
        intensity={p.dark ? 0.28 : 0.36}
        style={{
          position: 'absolute',
          left: -size * 0.21,
          top: -size * 0.21,
        }}
      />
      <View
        style={{
          width: size,
          height: size,
          borderRadius: p.dark ? size / 2 : 34,
          backgroundColor: p.dark ? 'transparent' : '#050608',
          overflow: 'hidden',
          alignItems: 'center',
          justifyContent: 'center',
        }}>
        <Image
          source={source}
          style={{ width: size, height: size }}
          resizeMode="contain"
          accessibilityIgnoresInvertColors
        />
      </View>
    </View>
  );

  const wrapped = levitate ? (
    <LevitatingFloat amplitude={5.5} duration={3400}>
      {inner}
    </LevitatingFloat>
  ) : (
    inner
  );

  if (onPress) {
    return (
      <SpringPressable
        testID={testID}
        haptic="light"
        scaleTo={0.94}
        onPress={onPress}>
        {wrapped}
      </SpringPressable>
    );
  }
  return wrapped;
}

/**
 * Minimalist icon-only Obsidian/Alabaster theme orb for the top bar.
 */
export function ThemeOrb() {
  const p = usePrismTheme();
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
      testID="prism-theme-toggle"
      accessibilityRole="button"
      accessibilityLabel={p.dark ? 'Switch to Alabaster Light' : 'Switch to Obsidian Dark'}
      style={({ pressed }) => [
        styles.themeOrb,
        {
          backgroundColor: p.dark ? 'rgba(255,255,255,0.08)' : 'rgba(12,13,17,0.06)',
          borderColor: p.hairline,
          opacity: pressed ? 0.72 : 1,
        },
      ]}>
      {p.dark ? (
        <Sun size={16} color={p.ink} strokeWidth={2} />
      ) : (
        <Moon size={16} color={p.ink} strokeWidth={2} />
      )}
    </Pressable>
  );
}

/**
 * Subtle hairline divider with generous vertical breathing room.
 */
export function PrismRule({ vertical = 22 }: { vertical?: number }) {
  const p = usePrismTheme();
  return (
    <View
      style={{
        height: StyleSheet.hairlineWidth,
        backgroundColor: p.hairline,
        marginVertical: vertical,
      }}
    />
  );
}

export function mindTitleForLevel(level: number): {
  title: string;
  tier: string;
  nextAt: number;
} {
  if (level >= 25) return { title: 'Apex Luminary', tier: 'Tier V', nextAt: 50 };
  if (level >= 15) return { title: 'Spectral Architect', tier: 'Tier IV', nextAt: 25 };
  if (level >= 8) return { title: 'Prism Resonator', tier: 'Tier III', nextAt: 15 };
  if (level >= 4) return { title: 'Lucid Seeker', tier: 'Tier II', nextAt: 8 };
  return { title: 'First Light', tier: 'Tier I', nextAt: 4 };
}

const styles = StyleSheet.create({
  luminousBtn: {
    minHeight: 58,
    borderRadius: 999,
    paddingHorizontal: 24,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  luminousCopy: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  luminousLabel: {
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  luminousSub: {
    fontSize: 12,
    fontWeight: '500',
    marginTop: 1,
  },
  artifactStage: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  themeOrb: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
