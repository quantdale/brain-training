/**
 * `Button` — the app's single call-to-action primitive.
 *
 * Replaces the ~20 inline `Pressable`+`accentSoft` pill copies the campaign-024
 * audit found, so every action shares one visual language:
 *   - `primary`   filled, one per viewport (the screen's decision)
 *   - `secondary` tonal fill, supporting actions
 *   - `ghost`     borderless text action (tertiary paths, "See all")
 *   - `danger`    destructive; always paired with a confirm affordance
 *   - `success`   confirm/completion actions
 *
 * Sizes keep the platform interaction floor (Android 48dp, iOS 44pt).
 * A `sublabel` turns the button into the reference two-line CTA
 * ("Keep reading / The Time Machine") without a second component.
 *
 * Campaign 026 identity: filled variants carry a darker bottom lip (4 dp) so
 * the primary action reads as a physical key; the press scale compresses it.
 * The lip is a wrapper layer, not `borderBottomWidth`: a one-sided border
 * ignores the corner radius on Android and protrudes past the curve as a
 * square bar (Campaign 026 visual-QA screenshot), while the wrapper's own
 * radius keeps the shadow edge perfectly curved in both themes.
 */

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

/** Visual variants of {@link Button}. */
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success';

/** Sizes of {@link Button}: heights are 40 / 48 / 56 dp. */
export type ButtonSize = 'sm' | 'md' | 'lg';

/** Props accepted by {@link Button}. */
export interface ButtonProps {
  /** Primary line of copy (required — an unlabelled button is a bug). */
  label: string;
  /** Optional second line for CTAs that carry context. */
  sublabel?: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Leading glyph/icon node. */
  icon?: ReactNode;
  /** Trailing glyph/icon node. */
  trailingIcon?: ReactNode;
  /** Renders a spinner, blocks presses and hides the label's affordance. */
  loading?: boolean;
  disabled?: boolean;
  /** Stretch to the container width (default true — CTAs are full width). */
  fullWidth?: boolean;
  testID?: string;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /** Extra accessibility state merged over the disabled/busy flags. */
  accessibilityState?: AccessibilityState;
  style?: StyleProp<ViewStyle>;
}

/**
 * Button props plus any remaining pressable props, so a caller can attach a
 * live region or a layout callback without the kit having to enumerate them.
 */
export type ButtonComponentProps = ButtonProps &
  Omit<PressableProps, keyof ButtonProps | 'style' | 'children' | 'hitSlop' | 'onPressIn' | 'onPressOut'>;

// Every size meets the platform target: the compact size exists to be denser
// (smaller text and padding), not to be harder to hit.
const HEIGHT: Record<ButtonSize, number> = { sm: MIN_TOUCH_TARGET, md: 48, lg: 56 };

/**
 * Edge allowance beyond the painted bounds (dp).
 *
 * 076-f defect repair (reproduced on device): a tap landing exactly on a
 * button's outer bound edge did not register, while a tap at its centre always
 * did. Two causes stack here. `hitSlopToTouchTarget()` returns `null` once the
 * control already meets the 48dp floor, so `Tappable` applied NO expansion; and
 * React Native's hit test is boundary-exclusive, so the outermost pixel row and
 * column of a perfectly compliant button were dead.
 *
 * 4 dp is chosen rather than an arbitrary generous value: it exactly fills half
 * the 8 dp (`Spacing.two`) gap the kit leaves between sibling controls, so two
 * adjacent buttons' hit areas MEET at the gap midpoint and never overlap. A
 * larger slop would let one chip steal its neighbour's edge taps, which is a
 * worse defect than the one being fixed.
 */
const EDGE_HIT_SLOP = 4;
const LABEL_TYPE: Record<ButtonSize, 'bodySmall' | 'body' | 'bodyLarge'> = {
  sm: 'bodySmall',
  md: 'body',
  lg: 'bodyLarge',
};

/** Colour slots per variant: fill, border (optional), label slot, and optional explicit ink override. */
function resolveVariant(variant: ButtonVariant, theme: ColorTheme, brio: BrioTheme) {
  switch (variant) {
    case 'primary':
      // WCAG AA terracotta fill (#C63D27 light / #C9402A dark) with crisp #FFFFFF ink
      // (>= 4.94:1 in both modes) instead of black text on orange.
      return {
        background: brio.primary,
        pressedBackground: brio.primaryLip,
        border: 'transparent',
        label: 'accentOn' as ThemeColor,
        labelInk: brio.primaryOn,
      };
    case 'secondary':
      // Change 076 (lock section 5): secondary = bordered neutral action. The
      // red-tinted fill would read as CTA-adjacent on the stage chrome.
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

/**
 * 076-f defect D3: an explicit, theme-aware DISABLED treatment.
 *
 * The whole-control `opacity: 0.5` collapsed BOTH the fill and the label
 * toward the background. For a filled variant whose label already uses the
 * dark `*On` ink (e.g. dark primary: fill `#FF4A57`, label `#2B0508`),
 * compositing both at 50% over the dark stage landed the pair ~1.08:1 apart —
 * the label was gone, and gone precisely on the shared GO control the player
 * needs after a trial resolves. Measured, not assumed.
 *
 * The treatment below dims only the FILL to a soft neutral and moves the label
 * to the theme's readable `textSecondary`, so the text keeps its own contrast
 * against the dimmed fill while the button still reads as inactive:
 * distinguishable from an enabled button (muted fill, muted label) but legible
 * and never disappearing. Both slots come from existing semantic tokens, so
 * light and dark are handled by one expression rather than two, and the label
 * contrast is derived rather than eyeballed.
 *
 * `textSecondary` is the label slot rather than `textMuted`, which is a
 * MEASURED choice: on the light palette `textMuted` (#9A9A94) against the
 * dimmed fill (#ECEAE5) is only 2.35:1 — the same unreadable outcome the
 * repair exists to remove. `textSecondary` clears the 4.5:1 AA floor and the
 * 7:1 AAA floor in BOTH palettes (light 7.25:1, dark 9.14:1) and is still
 * visibly quieter than the enabled label's full-strength `text`, so the
 * disabled state stays obvious.
 *
 * `loading` is NOT routed through this: a busy button keeps its full-strength
 * fill and shows a spinner, which is a different state with a different
 * meaning ("working" vs "unavailable").
 */
const DISABLED_FILL = 'backgroundElement';
const DISABLED_LABEL = 'textSecondary';

// A filled button has two native boxes: the parent-facing cell and its face.
// Keep caller layout on the cell. Applying flex/width/margins only to the face
// makes the enabled lip wrapper shrink-wrap inside a wrapping row (NumberLine's
// Submit moved away from its disabled-state tap position after choosing a point).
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

/** Colour slots for a disabled button, per variant. */
function resolveDisabled(variant: ButtonVariant, theme: ColorTheme) {
  // `ghost` is already borderless/transparent, so it keeps no fill and simply
  // drops to the muted label; the filled and secondary variants take the soft
  // neutral surface so they read as unavailable rather than absent.
  const background = variant === 'ghost' ? 'transparent' : theme[DISABLED_FILL];
  return { background, label: DISABLED_LABEL as ThemeColor };
}

/**
 * Full-width-able action button. Press feedback comes from {@link Tappable}, so
 * haptics, reduced motion and the platform target are inherited rather than
 * re-implemented.
 */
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
  // React hands the ref to `forwardRef`, not to props — reading it from the
  // props object left every ref undefined and silently broke the
  // screen-reader focus seam (pause overlay Resume button).
  ref,
) {
  const theme = useTheme();
  const brio = useBrioTheme();
  const colors = resolveVariant(variant, theme, brio);
  // Disabled and loading are separate states with separate appearances: only a
  // DISABLED button gets the explicit muted treatment (076-f D3). A loading
  // button keeps its enabled fill and shows a spinner, so the two are not
  // conflated and the busy control still reads as the live CTA.
  const inactive = disabled;
  const busy = loading;
  const disabledColors = resolveDisabled(variant, theme);
  const background = inactive ? disabledColors.background : colors.background;
  const labelColor = inactive ? disabledColors.label : colors.label;
  const labelInkOverride = !inactive && colors.labelInk ? { color: colors.labelInk } : undefined;
  const spinnerColor = colors.labelInk ?? theme[colors.label];
  const hasLip = variant === 'primary' || variant === 'danger' || variant === 'success';
  // Hide the disabled shadow while retaining the same native layout cell and
  // four-dp face clearance. Becoming actionable must not move the tap target.
  const showLip = hasLip && !inactive;
  const [cellStyle, faceStyle] = hasLip ? splitCellStyle(style) : [{}, style];
  // The wrapper is a column: unbounded inner growth consumes the stage's
  // available HEIGHT, even for an intrinsic Next-round control. Horizontal
  // filling already comes from alignSelf:stretch. Grow vertically only when
  // the caller deliberately supplies a height floor or a fixed height.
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
          // minHeight (not height) so a 2x system font scale grows the button
          // instead of clipping its label.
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
  // The lip wrapper keeps the testID, ref and accessibility contract on the
  // inner pressable; automation traverses one extra layout View per filled
  // button and nothing else changes. The shadow itself is an absolutely
  // positioned, FACE-SIZED bar shifted 4 dp down (F-10c): a taller pill
  // wrapper background has a larger end radius than the face and leaks gray
  // wedges past the face's rounded bottom corners — the native14 "gray backing
  // rectangle" P3. A same-size shifted stadium keeps the shadow edge a clean,
  // uniform curved lip.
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
    // Wrapped/scaled copy can exceed minHeight; retain breathing room when it
    // does so instead of letting the text meet the curved button edge.
    paddingVertical: Spacing.two,
    minWidth: MIN_TOUCH_TARGET,
  },
  fullWidth: {
    alignSelf: 'stretch',
  },
  outlined: {
    borderWidth: 1,
  },
  // Physical key: a face-sized translucent stadium shifted 4 dp down shows as
  // a curved shadow edge under the raised face. Deliberately the SAME size and
  // radius as the face — a taller wrapper background would protrude past the
  // face's bottom corners (F-10c). Same shading language as the Spark node.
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
