import { Platform, StyleSheet, Text, useWindowDimensions, type TextProps, type TextStyle } from 'react-native';

import { FONT_SCALE_CAP, MAX_FONT_SCALE } from '@/components/a11y/font-scale';
import { Fonts, Typography, type ThemeColor, type TypographyName } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type ThemedTextType =
  | TypographyName
  | 'default'
  | 'caption'
  | 'small'
  | 'smallBold'
  | 'bodyLarge'
  | 'subtitle'
  | 'headline'
  | 'title'
  | 'display'
  | 'link'
  | 'linkPrimary'
  | 'code';

export type ThemedTextProps = TextProps & {
  type?: ThemedTextType;
  themeColor?: ThemeColor;
};

const LEGACY_TYPE_TOKEN: Partial<Record<ThemedTextType, TypographyName>> = {
  default: 'body',
  small: 'bodySmall',
  smallBold: 'bodySmall',
  subtitle: 'headline',
  link: 'bodySmall',
  linkPrimary: 'bodySmall',
  code: 'caption',
};

const HEADING_TOKENS = new Set<TypographyName>([
  'headline', 'title', 'display', 'gameTitle', 'resultHeadline',
]);

function resolveToken(type: ThemedTextType): TypographyName {
  if (type in Typography) return type as TypographyName;
  return LEGACY_TYPE_TOKEN[type] ?? 'body';
}

function styleForToken(tokenName: TypographyName): TextStyle {
  const token = Typography[tokenName];
  const style: TextStyle = {
    fontFamily: Fonts.sans,
    fontSize: token.size,
    lineHeight: token.lineHeight,
    fontWeight: token.weight,
  };
  if (token.tracking !== undefined) {
    style.letterSpacing = token.tracking;
  }
  if (token.tabular) {
    style.fontVariant = ['tabular-nums'];
  }
  return style;
}

export function ThemedText({
  style,
  type = 'default',
  themeColor,
  maxFontSizeMultiplier,
  allowFontScaling,
  ...rest
}: ThemedTextProps) {
  const theme = useTheme();
  const { fontScale } = useWindowDimensions();
  const tokenName = resolveToken(type);
  const fontScaleCap = maxFontSizeMultiplier ?? FONT_SCALE_CAP[tokenName] ?? MAX_FONT_SCALE;
  // INVARIANT: Omit explicit lineHeight on enlarged word headings on Android 14+ so nonlinear SP scaling does not clip Manrope descenders via CustomLineHeightSpan.
  const useNativeHeadingMetrics = Platform.OS === 'android'
    && Number(Platform.Version) >= 34
    && fontScale > 1
    && allowFontScaling !== false
    && fontScaleCap !== 1
    && HEADING_TOKENS.has(tokenName);

  return (
    <Text
      style={[
        { color: theme[themeColor ?? 'text'] },
        styles[tokenName],
        useNativeHeadingMetrics && styles.nativeHeadingMetrics,
        type === 'smallBold' && styles.smallBold,
        type === 'link' && styles.link,
        type === 'linkPrimary' && styles.linkPrimary,
        type === 'code' && styles.code,
        style,
      ]}
      allowFontScaling={allowFontScaling}
      maxFontSizeMultiplier={fontScaleCap}
      {...rest}
    />
  );
}

const styles = StyleSheet.create({
  nativeHeadingMetrics: { lineHeight: undefined },
  eyebrow: styleForToken('eyebrow'),
  caption: styleForToken('caption'),
  label: styleForToken('label'),
  bodySmall: styleForToken('bodySmall'),
  body: styleForToken('body'),
  bodyRead: styleForToken('bodyRead'),
  bodyLarge: styleForToken('bodyLarge'),
  headline: styleForToken('headline'),
  title: styleForToken('title'),
  display: styleForToken('display'),
  gameTitle: styleForToken('gameTitle'),
  resultHeadline: styleForToken('resultHeadline'),
  numeral: styleForToken('numeral'),
  numeralLg: styleForToken('numeralLg'),
  numeralXl: styleForToken('numeralXl'),
  smallBold: { fontWeight: '700' },
  link: { textDecorationLine: 'underline' },
  linkPrimary: { textDecorationLine: 'underline', fontWeight: '700' },
  code: {
    fontFamily: Fonts.mono,
    fontWeight: Platform.select({ android: '700' as const }) ?? '600',
  },
});
