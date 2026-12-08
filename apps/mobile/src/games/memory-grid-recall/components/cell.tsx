/**
 * Cell — one grid cell of the Grid Recall board.
 *
 * Visual states: `idle`, `target` (shown during study), `selected` (the
 * player's own input-phase tap), `found` (target tapped by player, emerald ✓),
 * `missed` (target not tapped by player, amber dashed border + outline ring ○ —
 * NEVER green ✓, fixing AT-07), `extra` (wrong tap on non-target, crimson ✕).
 *
 * Verdicts are multi-channel: fill + border style/weight + corner glyph/ring
 * + explicit accessibility label so color is never the sole channel.
 *
 * Flip/reveal animation uses React Native's `Animated` (`rotateY`) and snaps
 * immediately when `usePrefersReducedMotion()` is enabled.
 */
import { memo, useEffect, useRef, useState } from "react";
import {
  Animated,
  Pressable,
  StyleSheet,
  View,
  type GestureResponderEvent,
} from "react-native";

import { testId } from "@/sdk";
import { AppIcon } from "@/components/ui/app-icon";
import { Radii } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { Spacing } from "@/theme/tokens";
import { MIN_TOUCH_TARGET, usePrefersReducedMotion } from "@/components/a11y";

import { GAME_ID } from "../types";

export type CellVisualState =
  | "idle"
  | "target"
  | "selected"
  | "found"
  | "missed"
  | "extra";

export interface CellProps {
  /** 0-based cell index; also the stable part of the semantic testID. */
  index: number;
  visual: CellVisualState;
  disabled?: boolean;
  /** Stable tap handler supplied by the board (avoids per-render closures). */
  onPressCell?: (index: number, event?: GestureResponderEvent) => void;
}

const FLIP_DURATION_MS = 180;

export const Cell = memo(function Cell({
  index,
  visual,
  disabled = false,
  onPressCell,
}: CellProps) {
  const theme = useTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [flipAnim] = useState(() => new Animated.Value(0));
  const prevVisualRef = useRef<CellVisualState>(visual);

  useEffect(() => {
    const prev = prevVisualRef.current;
    prevVisualRef.current = visual;
    if (prev === visual) return;
    if (reducedMotion) {
      flipAnim.setValue(0);
      return;
    }
    flipAnim.setValue(1);
    const anim = Animated.timing(flipAnim, {
      toValue: 0,
      duration: FLIP_DURATION_MS,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [visual, reducedMotion, flipAnim]);

  const rotateY = flipAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ["0deg", "90deg"],
  });

  const backgroundColor =
    visual === "target"
      ? theme.memory
      : visual === "extra"
        ? theme.dangerSoft
        : visual === "found"
          ? theme.successSoft
          : visual === "missed"
            ? theme.warningSoft
            : visual === "selected"
              ? theme.memorySoft
              : theme.stage;
  const borderColor =
    visual === "extra"
      ? theme.danger
      : visual === "found"
        ? theme.success
        : visual === "missed"
          ? theme.warning
          : visual === "selected"
            ? theme.memory
            : theme.stageBorder;
  const borderWidth =
    visual === "extra" || visual === "found"
      ? 3
      : visual === "missed"
        ? 2.5
        : visual === "selected"
          ? 2
          : 1.5;
  const borderStyle = visual === "missed" ? "dashed" : "solid";

  const verdictIcon =
    visual === "found" ? "check" : visual === "extra" ? "close" : null;
  const verdictFill =
    visual === "found"
      ? theme.success
      : visual === "extra"
        ? theme.danger
        : null;
  const verdictOn =
    visual === "found"
      ? theme.successOn
      : visual === "extra"
        ? theme.dangerOn
        : null;

  const accessibilityLabel =
    visual === "found"
      ? `Correct: Cell ${index + 1}`
      : visual === "missed"
        ? `Missed target: Cell ${index + 1}`
        : visual === "extra"
          ? `Wrong pick: Cell ${index + 1}`
          : visual === "target"
            ? `Cell ${index + 1}, highlighted`
            : `Cell ${index + 1}`;

  return (
    <Animated.View style={{ transform: [{ perspective: 600 }, { rotateY }] }}>
      <Pressable
        testID={testId(GAME_ID, "cell", String(index))}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ disabled, selected: visual === "selected" }}
        disabled={disabled}
        onPress={onPressCell ? (event) => onPressCell(index, event) : undefined}
        style={({ pressed }) => [
          styles.cell,
          { backgroundColor, borderColor, borderWidth, borderStyle },
          (pressed || visual === "target") && styles.dim,
        ]}>
        {verdictIcon !== null && verdictFill !== null && verdictOn !== null ? (
          <View
            testID={testId(GAME_ID, "cell-verdict", String(index))}
            style={[styles.verdict, { backgroundColor: verdictFill }]}
            importantForAccessibility="no-hide-descendants">
            <AppIcon name={verdictIcon} color={verdictOn} size={12} />
          </View>
        ) : null}
        {visual === "missed" ? (
          <View
            testID={testId(GAME_ID, "cell-verdict", String(index))}
            style={[
              styles.verdict,
              styles.missedBadge,
              {
                backgroundColor: theme.surface,
                borderColor: theme.warning,
              },
            ]}
            importantForAccessibility="no-hide-descendants">
            <View
              testID={testId(GAME_ID, "cell-verdict-missed", String(index))}
              style={[styles.missedRing, { borderColor: theme.warning }]}
            />
          </View>
        ) : null}
      </Pressable>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  cell: {
    aspectRatio: 1,
    // Explicit touch-target floor; the grid layout sizes cells well above it
    // on every tier, so this only guards degenerate widths.
    minHeight: MIN_TOUCH_TARGET,
    minWidth: MIN_TOUCH_TARGET,
    borderRadius: Radii.medium,
    borderWidth: 1.5,
  },
  dim: {
    opacity: 0.85,
  },
  // Verdict badge: content-sized disc pinned to the cell corner. The fill +
  // glyph/ring pair is the non-colour-alone verdict channel.
  verdict: {
    position: "absolute",
    top: Spacing.one,
    right: Spacing.one,
    width: Spacing.four,
    height: Spacing.four,
    borderRadius: Radii.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  missedBadge: {
    borderWidth: 1.5,
  },
  missedRing: {
    width: 8,
    height: 8,
    borderRadius: 4,
    borderWidth: 2,
  },
});
