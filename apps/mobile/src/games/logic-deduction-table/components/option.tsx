import { AppIcon } from '@/components/ui/app-icon';
import { memo } from "react";
import { Pressable, StyleSheet } from "react-native";
import type { GestureResponderEvent, StyleProp, ViewStyle } from "react-native";

import { testId } from "@/sdk";
import { MIN_TOUCH_TARGET } from "@/components/a11y";
import { ThemedText } from "@/components/themed-text";
import { Radii, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";

import { GAME_ID } from "../types";

export type OptionVisualState = "idle" | "correct" | "wrong" | "muted";

export interface OptionProps {
  index: number;
  label: string;
  visual: OptionVisualState;
  selected?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  onPressOption?: (index: number, event?: GestureResponderEvent) => void;
}

export const Option = memo(function Option({
  index,
  label,
  visual,
  selected = false,
  disabled = false,
  style,
  onPressOption,
}: OptionProps) {
  const theme = useTheme();

  const isVerdict = visual === "correct" || visual === "wrong";
  const backgroundColor =
    visual === "correct" ? theme.success : visual === "wrong" ? theme.danger : theme.surface;
  const foregroundColor =
    visual === "correct" ? theme.successOn : visual === "wrong" ? theme.dangerOn : theme.text;
  const borderColor = theme.border;

  const accessibilityLabel =
    visual === "correct"
      ? `Correct: ${label}`
      : visual === "wrong"
        ? `Wrong pick: ${label}`
        : visual === "muted"
          ? `${label}, locked`
          : label;

  return (
    <Pressable
      testID={testId(GAME_ID, "option", String(index))}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPressOption ? (event) => onPressOption(index, event) : undefined}
      style={({ pressed }) => [
        styles.option,
        {
          backgroundColor,
          borderColor,
          opacity: pressed ? 0.6 : visual === "muted" ? 0.5 : 1,
        },
        style,
      ]}>
      {isVerdict ? (
        <AppIcon name={visual === "correct" ? 'check' : 'close'} color={foregroundColor} size={16} />
      ) : null}
      <ThemedText
        type="body"
        numberOfLines={1}
        style={[styles.label, { color: foregroundColor }]}>
        {label}
      </ThemedText>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  option: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.oneHalf,
    borderRadius: Radii.pill,
    borderWidth: 1.5,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.twoHalf,
    minHeight: MIN_TOUCH_TARGET,
  },
  label: {
    fontWeight: "600",
    fontSize: 15,
    lineHeight: 20,
    textAlign: "center",
  },
});
