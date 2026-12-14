/**
 * Cell — sculpted frosted obsidian crystal tile for Memory Grid Recall.
 *
 * PRISM Rose-Quartz optical language:
 * - `idle`: dark frosted obsidian tile with crisp hairline border and subtle micro-pip.
 * - `target` (study): luminous rose-quartz crystal (#FF7EA8) with crisp inner specular
 *   highlight, translucent crystal core, and smooth spring scale pop.
 * - `selected` (input): ignited rose-quartz lock-in crystal with luminous pearl nucleus.
 * - `found` (verified hit): gleaming emerald crystal (#34D399 / #10B981) with ✓ seal.
 * - `extra` (wrong pick): coral crystal pulse (#FB7185 / #F43F5E) with ✕ seal & shake.
 * - `missed`: amber dashed ghost glass outline + hollow ring ○ (NEVER green ✓, AT-07).
 *
 * Verdicts remain multi-channel and all animations respect `usePrefersReducedMotion()`.
 */
import { memo, useEffect, useRef, useState } from "react";
import {
  Animated,
  Pressable,
  StyleSheet,
  View,
  type GestureResponderEvent,
} from "react-native";

import { MIN_TOUCH_TARGET, usePrefersReducedMotion } from "@/components/a11y";
import { AppIcon } from "@/components/ui/app-icon";
import { Colors, Radii } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { PRISM_DARK, PRISM_LIGHT, hexAlpha } from "@/prism/theme";
import { testId } from "@/sdk";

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

const ROSE_QUARTZ = "#FF7EA8";
const ROSE_BRIGHT = "#FFC4D8";
const ROSE_SELECTED = "#F472B6";
const EMERALD_CRYSTAL = "#10B981";
const EMERALD_GLOW = "#6EE7B7";
const CORAL_PULSE = "#F43F5E";
const CORAL_GLOW = "#FDA4AF";
const AMBER_GHOST = "#FBBF24";

export const Cell = memo(function Cell({
  index,
  visual,
  disabled = false,
  onPressCell,
}: CellProps) {
  const theme = useTheme();
  const p = theme.background === Colors.dark.background ? PRISM_DARK : PRISM_LIGHT;
  const reducedMotion = usePrefersReducedMotion();

  const [scaleAnim] = useState(() => new Animated.Value(1));
  const [pressScale] = useState(() => new Animated.Value(1));
  const [shakeAnim] = useState(() => new Animated.Value(0));
  const prevVisualRef = useRef<CellVisualState>(visual);

  useEffect(() => {
    const prev = prevVisualRef.current;
    prevVisualRef.current = visual;
    if (prev === visual) return;

    if (reducedMotion) {
      scaleAnim.setValue(1);
      shakeAnim.setValue(0);
      return;
    }

    if (visual === "extra") {
      scaleAnim.setValue(0.9);
      shakeAnim.setValue(0);
      const anim = Animated.parallel([
        Animated.spring(scaleAnim, {
          toValue: 1,
          friction: 5,
          tension: 230,
          useNativeDriver: true,
        }),
        Animated.sequence([
          Animated.timing(shakeAnim, { toValue: -5.5, duration: 38, useNativeDriver: true }),
          Animated.timing(shakeAnim, { toValue: 5.5, duration: 38, useNativeDriver: true }),
          Animated.timing(shakeAnim, { toValue: -3.5, duration: 34, useNativeDriver: true }),
          Animated.timing(shakeAnim, { toValue: 3.5, duration: 34, useNativeDriver: true }),
          Animated.timing(shakeAnim, { toValue: 0, duration: 34, useNativeDriver: true }),
        ]),
      ]);
      anim.start();
      return () => anim.stop();
    }

    if (
      visual === "target" ||
      visual === "selected" ||
      visual === "found" ||
      visual === "missed"
    ) {
      scaleAnim.setValue(visual === "found" ? 0.82 : 0.88);
      const pop = Animated.spring(scaleAnim, {
        toValue: 1,
        friction: visual === "found" ? 4.8 : 5.5,
        tension: visual === "found" ? 230 : 210,
        useNativeDriver: true,
      });
      pop.start();
      return () => pop.stop();
    }
  }, [visual, reducedMotion, scaleAnim, shakeAnim]);

  const handlePressIn = () => {
    if (disabled || reducedMotion) return;
    Animated.spring(pressScale, {
      toValue: 0.93,
      speed: 48,
      bounciness: 2,
      useNativeDriver: true,
    }).start();
  };

  const handlePressOut = () => {
    if (reducedMotion) return;
    Animated.spring(pressScale, {
      toValue: 1,
      speed: 28,
      bounciness: 7,
      useNativeDriver: true,
    }).start();
  };

  const isMissed = visual === "missed";
  const isLit = visual === "target" || visual === "selected";

  const backgroundColor =
    visual === "target"
      ? ROSE_QUARTZ
      : visual === "selected"
        ? ROSE_SELECTED
        : visual === "found"
          ? EMERALD_CRYSTAL
          : visual === "extra"
            ? CORAL_PULSE
            : visual === "missed"
              ? hexAlpha(AMBER_GHOST, 0.12)
              : "#14161F";

  const borderColor =
    visual === "target"
      ? ROSE_BRIGHT
      : visual === "selected"
        ? "rgba(255, 228, 240, 0.65)"
        : visual === "found"
          ? EMERALD_GLOW
          : visual === "extra"
            ? CORAL_GLOW
            : visual === "missed"
              ? AMBER_GHOST
              : "rgba(255, 255, 255, 0.09)";

  const borderWidth = isMissed ? 2 : isLit || visual === "found" || visual === "extra" ? 1.5 : 1;
  const borderStyle = isMissed ? "dashed" : "solid";

  const verdictIcon =
    visual === "found" ? "check" : visual === "extra" ? "close" : null;
  const verdictFill =
    visual === "found"
      ? "rgba(4, 34, 24, 0.42)"
      : visual === "extra"
        ? "rgba(56, 8, 18, 0.42)"
        : null;
  const verdictOn = "#FFFFFF";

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

  const combinedScale = Animated.multiply(scaleAnim, pressScale);

  return (
    <Animated.View
      style={{
        transform: [{ translateX: shakeAnim }, { scale: combinedScale }],
      }}
    >
      <Pressable
        testID={testId(GAME_ID, "cell", String(index))}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ disabled, selected: visual === "selected" }}
        disabled={disabled}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        onPress={onPressCell ? (event) => onPressCell(index, event) : undefined}
        style={[
          styles.cell,
          {
            backgroundColor,
            borderColor,
            borderWidth,
            borderStyle,
          },
        ]}
      >
        {/* Inner optical crystal facet bevel & top specular glint */}
        {!isMissed ? (
          <>
            <View
              pointerEvents="none"
              importantForAccessibility="no-hide-descendants"
              style={[
                styles.innerFacet,
                {
                  borderColor:
                    visual === "idle"
                      ? "rgba(255, 255, 255, 0.04)"
                      : "rgba(255, 255, 255, 0.28)",
                },
              ]}
            />
            <View
              pointerEvents="none"
              importantForAccessibility="no-hide-descendants"
              style={[
                styles.topSpecular,
                {
                  opacity: visual === "idle" ? 0.12 : 0.65,
                },
              ]}
            />
          </>
        ) : null}

        {/* Frosted obsidian idle micro-registration dot */}
        {visual === "idle" ? (
          <View
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            style={styles.idlePip}
          />
        ) : null}

        {/* Study / target rose-quartz luminous crystal prism facet */}
        {visual === "target" ? (
          <View
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            style={styles.crystalOuter}
          >
            <View style={styles.crystalCore} />
          </View>
        ) : null}

        {/* Selected recall lock-in luminous pearl nucleus */}
        {visual === "selected" ? (
          <View
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            style={styles.selectedHalo}
          >
            <View style={styles.selectedNucleus} />
          </View>
        ) : null}

        {/* Verdict seal for found (✓) and extra (✕) */}
        {verdictIcon !== null && verdictFill !== null ? (
          <View
            testID={testId(GAME_ID, "cell-verdict", String(index))}
            style={[
              styles.verdictSeal,
              {
                backgroundColor: verdictFill,
                borderColor:
                  visual === "found"
                    ? hexAlpha(EMERALD_GLOW, 0.65)
                    : hexAlpha(CORAL_GLOW, 0.65),
              },
            ]}
            importantForAccessibility="no-hide-descendants"
          >
            <AppIcon name={verdictIcon} color={verdictOn} size={18} />
          </View>
        ) : null}

        {/* Missed target ghost ring (NEVER green ✓) */}
        {isMissed ? (
          <View
            testID={testId(GAME_ID, "cell-verdict", String(index))}
            style={[
              styles.verdictSeal,
              styles.missedBadge,
              {
                backgroundColor: p.dark ? "#090B10" : "#0D0F16",
                borderColor: AMBER_GHOST,
              },
            ]}
            importantForAccessibility="no-hide-descendants"
          >
            <View
              testID={testId(GAME_ID, "cell-verdict-missed", String(index))}
              style={[styles.missedRing, { borderColor: AMBER_GHOST }]}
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
    minHeight: MIN_TOUCH_TARGET,
    minWidth: MIN_TOUCH_TARGET,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  innerFacet: {
    position: "absolute",
    top: 2,
    right: 2,
    bottom: 2,
    left: 2,
    borderRadius: 11,
    borderWidth: 1,
  },
  topSpecular: {
    position: "absolute",
    top: 3,
    left: 10,
    right: 10,
    height: 2,
    borderRadius: 2,
    backgroundColor: "#FFFFFF",
  },
  idlePip: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: "rgba(255, 255, 255, 0.14)",
  },
  crystalOuter: {
    width: 22,
    height: 22,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: "rgba(255, 255, 255, 0.85)",
    backgroundColor: "rgba(255, 255, 255, 0.22)",
    alignItems: "center",
    justifyContent: "center",
    transform: [{ rotate: "45deg" }],
  },
  crystalCore: {
    width: 7,
    height: 7,
    borderRadius: 2,
    backgroundColor: "#FFFFFF",
  },
  selectedHalo: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "rgba(255, 255, 255, 0.24)",
    alignItems: "center",
    justifyContent: "center",
  },
  selectedNucleus: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: "#FFFFFF",
  },
  verdictSeal: {
    width: 30,
    height: 30,
    borderRadius: Radii.pill,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  missedBadge: {
    borderWidth: 1.5,
  },
  missedRing: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2.2,
  },
});
