import { forwardRef, type ReactNode } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  View,
  type AccessibilityState,
  type Pressable,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { useBrioTheme, type BrioTheme } from '@/brio/theme';
import { useTheme } from '@/hooks/use-theme';
import { Fonts, Radii, Spacing, Typography, type ColorTheme, type ThemeColor, Depth } from '@/theme/tokens';
import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { ThemedText } from '@/components/themed-text';
import { Tappable } from './tappable';
import { PRESS_SCALE } from './motion';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success';

export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps {
  label: string;
  sublabel?: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: ReactNode;
  trailingIcon?: ReactNode;
  loading?: boolean;
  disabled?: boolean;
  fullWidth?: boolean;
  testID?: string;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  accessibilityState?: AccessibilityState;
  style?: StyleProp<ViewStyle>;
}

export type ButtonComponentProps = ButtonProps &
  Omit<PressableProps, keyof ButtonProps | 'style' | 'children' | 'hitSlop' | 'onPressIn' | 'onPressOut'>;

const HEIGHT: Record<ButtonSize, number> = { sm: MIN_TOUCH_TARGET, md: 48, lg: 56 };

// INVARIANT: 4dp hitSlop fills half the 8dp sibling gap to fix RN boundary-exclusive outer-edge dead pixels without overlapping adjacent targets.
const EDGE_HIT_SLOP = 4;
const LABEL_TYPE: Record<ButtonSize, 'bodySmall' | 'body' | 'bodyLarge'> = {
  sm: 'bodySmall',
  md: 'body',
  lg: 'bodyLarge',
};

function resolveVariant(variant: ButtonVariant, theme: ColorTheme, brio: BrioTheme) {
  switch (variant) {
    case 'primary':
      return {
        background: brio.primary,
        pressedBackground: brio.primaryLip,
        border: 'transparent',
        label: 'accentOn' as ThemeColor,
        labelInk: brio.primaryOn,
      };
    case 'secondary':
      return { background: theme.backgroundElement, border: theme.border, label: 'text' as ThemeColor };
    case 'ghost':
      return { background: 'transparent', border: theme.border, label: 'accentText' as ThemeColor };
    case 'danger':
      return { background: theme.danger, border: 'transparent', label: 'dangerOn' as ThemeColor };
    case 'success':
      return { background: theme.success, border: 'transparent', label: 'successOn' as ThemeColor };
    default:
      return {
        background: brio.primary,
        pressedBackground: brio.primaryLip,
        border: 'transparent',
        label: 'accentOn' as ThemeColor,
        labelInk: brio.primaryOn,
      };
  }
}

// INVARIANT: Disabled filled buttons dim the fill and use textSecondary (>= 4.5:1 AA contrast in both themes) instead of whole-control opacity: 0.5 which collapsed dark-mode contrast; loading keeps full fill.
const DISABLED_FILL = 'backgroundElement';
const DISABLED_LABEL = 'textSecondary';

// INVARIANT: Keep caller layout styles on the outer cell so toggling disabled/enabled shadow lip never shifts tap target position.
const CELL_STYLE_KEYS = new Set<keyof ViewStyle>([
  'alignSelf', 'aspectRatio', 'display', 'position', 'top', 'right', 'bottom', 'left',
  'start', 'end', 'inset', 'insetBlock', 'insetBlockEnd', 'insetBlockStart',
  'insetInline', 'insetInlineEnd', 'insetInlineStart', 'zIndex',
  'flex', 'flexBasis', 'flexGrow', 'flexShrink',
  'width', 'minWidth', 'maxWidth', 'height', 'minHeight', 'maxHeight',
  'margin', 'marginBottom', 'marginEnd', 'marginHorizontal', 'marginLeft',
  'marginRight', 'marginStart', 'marginTop', 'marginVertical',
]);

function splitCellStyle(style: StyleProp<ViewStyle>): [ViewStyle, ViewStyle] {
  const cell: ViewStyle = {};
  const face: ViewStyle = {};
  for (const [key, value] of Object.entries(StyleSheet.flatten(style) ?? {})) {
    const destination = CELL_STYLE_KEYS.has(key as keyof ViewStyle) ? cell : face;
    Object.assign(destination, { [key]: value });
  }
  return [cell, face];
}

function resolveDisabled(variant: ButtonVariant, theme: ColorTheme) {
  const background = variant === 'ghost' ? 'transparent' : theme[DISABLED_FILL];
  return { background, label: DISABLED_LABEL as ThemeColor };
}

export const Button = forwardRef<React.ComponentRef<typeof Pressable>, ButtonComponentProps>(function Button(
  {
    label,
    sublabel,
    onPress,
    variant = 'primary',
    size = 'md',
    icon,
    trailingIcon,
    loading = false,
    disabled = false,
    fullWidth = true,
    testID,
    accessibilityLabel,
    accessibilityHint,
    accessibilityState,
    style,
    ...rest
  }: ButtonComponentProps,
  // INVARIANT: Forward ref via forwardRef so screen-reader focus (e.g. PauseOverlay Resume) attaches to the host Pressable.
  ref,
) {
  const theme = useTheme();
  const brio = useBrioTheme();
  const colors = resolveVariant(variant, theme, brio);
  const inactive = disabled;
  const busy = loading;
  const disabledColors = resolveDisabled(variant, theme);
  const background = inactive ? disabledColors.background : colors.background;
  const labelColor = inactive ? disabledColors.label : colors.label;
  const labelInkOverride = !inactive && colors.labelInk ? { color: colors.labelInk } : undefined;
  const spinnerColor = colors.labelInk ?? theme[colors.label];
  const hasLip = variant === 'primary' || variant === 'danger' || variant === 'success';
  const showLip = hasLip && !inactive;
  const [cellStyle, faceStyle] = hasLip ? splitCellStyle(style) : [{}, style];
  const fillCellHeight = [cellStyle.height, cellStyle.minHeight]
    .some((value) => value != null && value !== 'auto');

  const body = (
    <Tappable
      ref={ref}
      testID={testID}
      onPress={onPress}
      disabled={inactive || busy}
      pressedScale={PRESS_SCALE.cta}
      accessibilityLabel={accessibilityLabel ?? (sublabel ? `${label}. ${sublabel}` : label)}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy, ...(accessibilityState ?? {}) }}
      renderedSize={HEIGHT[size]}
      hitSlop={EDGE_HIT_SLOP}
      style={[
        styles.base,
        !hasLip && fullWidth && styles.fullWidth,
        {
          minHeight: HEIGHT[size],
          backgroundColor: background,
          borderColor: inactive ? theme.border : colors.border,
          borderRadius: Radii.pill,
        },
        variant === 'ghost' && styles.outlined,
        hasLip && styles.lipInner,
        hasLip && fillCellHeight && styles.lipFillHeight,
        faceStyle,
      ]}
      pressedStyle={
        variant === 'primary'
          ? { backgroundColor: colors.pressedBackground ?? theme.accentStrong }
          : { opacity: 0.86 }
      }
      {...rest}>
      {busy ? (
        <ActivityIndicator color={spinnerColor} size="small" />
      ) : (
        <>
          {icon ? <View style={styles.icon}>{icon}</View> : null}
          <View style={styles.labels}>
            <ThemedText
              type={LABEL_TYPE[size]}
              themeColor={labelColor}
              style={[styles.label, labelInkOverride]}>
              {label}
            </ThemedText>
            {sublabel ? (
              <ThemedText
                type="caption"
                themeColor={labelColor}
                style={[styles.sublabel, labelInkOverride]}>
                {sublabel}
              </ThemedText>
            ) : null}
          </View>
          {trailingIcon ? <View style={styles.icon}>{trailingIcon}</View> : null}
        </>
      )}
    </Tappable>
  );

  if (!hasLip) {
    return body;
  }
  return (
    <View style={[fullWidth && styles.fullWidth, styles.lipOuter, cellStyle]}>
      {showLip ? <View style={styles.lipBar} testID={testID ? `${testID}-lip` : undefined} /> : null}
      {body}
    </View>
  );
});

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    minWidth: MIN_TOUCH_TARGET,
  },
  fullWidth: {
    alignSelf: 'stretch',
  },
  outlined: {
    borderWidth: 1,
  },
  // INVARIANT: Shadow lip must be a face-sized stadium shifted 4dp down rather than a taller wrapper background, which leaks corner wedges past the rounded face on Android.
  lipOuter: {
    borderRadius: Radii.pill,
  },
  lipBar: {
    position: 'absolute',
    top: 4,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: Radii.pill,
    backgroundColor: Depth.lip,
  },
  lipInner: {
    alignSelf: 'stretch',
    marginBottom: 4,
  },
  lipFillHeight: {
    flexGrow: 1,
  },
  icon: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  labels: {
    flexShrink: 1,
    alignItems: 'center',
  },
  label: {
    fontFamily: Fonts.sans,
    fontWeight: Typography.bodyLarge.weight,
    textAlign: 'center',
  },
  sublabel: {
    opacity: 0.85,
    textAlign: 'center',
  },
});
