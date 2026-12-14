/**
 * Cell — Calm Tactile Tile for Memory Grid Recall.
 *
 * Crisp matte tile styling with muted editorial pigments and subtle 2px max
 * tactile bottom edge:
 * - `idle`: calm neutral tile (`borderWidth: 1.5`, `borderBottomWidth: 2`).
 * - `target` (study): muted dusty-rose (`#B85A68`) highlight with crisp white
 *   diamond pip.
 * - `selected` (input): locked-in dusty-rose tile with pearl nucleus.
 * - `found` (verified hit): muted sage (`#2E7D5B`) tile with ✓ seal.
 * - `extra` (wrong pick): muted crimson (`#C43E4B`) tile with ✕ seal & subtle shake.
 * - `missed`: warm muted amber dashed ghost socket + hollow ring ○
 *   (NEVER green ✓, AT-07).
 *
 * Verdicts remain multi-channel and all animations respect `usePrefersReducedMotion()`.
 */
import { memo, useEffect, useRef, useState } from "react";
import {
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  View,
  type GestureResponderEvent,
} from "react-native";

import { hexAlpha, useBrioTheme } from "@/brio/theme";
import { MIN_TOUCH_TARGET, usePrefersReducedMotion } from "@/components/a11y";
import { AppIcon } from "@/components/ui/app-icon";
import { Radii } from "@/constants/theme";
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

const USE_NATIVE_DRIVER = Platform.OS !== "web";

const DUSTY_ROSE = "#B85A68";
const DUSTY_ROSE_EDGE = "#9A4754";
const DUSTY_ROSE_SELECTED = "#A84E5C";
const SAGE_HIT = "#2E7D5B";
const SAGE_HIT_EDGE = "#216145";
const CRIMSON_MISS = "#C43E4B";
const CRIMSON_MISS_EDGE = "#9E2E39";
const AMBER_GHOST = "#B8732F";

const TILE_EDGE_DEPTH = 2;
const TILE_PRESSED_EDGE = 1;

export const Cell = memo(function Cell({
  index,
  visual,
  disabled = false,
  onPressCell,
}: CellProps) {
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();

  const [isPressed, setIsPressed] = useState(false);
  const [scaleAnim] = useState(() => new Animated.Value(1));
  const [shakeAnim] = useState(() => new Animated.Value(0));
  const prevVisualRef = useRef<CellVisualState>(visual);

  useEffect(() => {
    if (disabled) {
      setIsPressed(false);
    }
  }, [disabled]);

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
      scaleAnim.setValue(0.95);
      shakeAnim.setValue(0);
      const anim = Animated.parallel([
        Animated.spring(scaleAnim, {
          toValue: 1,
          friction: 6,
          tension: 240,
          useNativeDriver: USE_NATIVE_DRIVER,
        }),
        Animated.sequence([
          Animated.timing(shakeAnim, { toValue: -5, duration: 36, useNativeDriver: USE_NATIVE_DRIVER }),
          Animated.timing(shakeAnim, { toValue: 5, duration: 36, useNativeDriver: USE_NATIVE_DRIVER }),
          Animated.timing(shakeAnim, { toValue: -3, duration: 32, useNativeDriver: USE_NATIVE_DRIVER }),
          Animated.timing(shakeAnim, { toValue: 3, duration: 32, useNativeDriver: USE_NATIVE_DRIVER }),
          Animated.timing(shakeAnim, { toValue: 0, duration: 30, useNativeDriver: USE_NATIVE_DRIVER }),
        ]),
      ]);
      anim.start();
      return () => anim.stop();
    }

    if (visual === "target" || visual === "found") {
      scaleAnim.setValue(0.9);
      const pop = Animated.spring(scaleAnim, {
        toValue: 1,
        friction: 5.5,
        tension: 240,
        useNativeDriver: USE_NATIVE_DRIVER,
      });
      pop.start();
      return () => pop.stop();
    }

    if (visual === "selected" || visual === "missed") {
      scaleAnim.setValue(0.92);
      const pop = Animated.spring(scaleAnim, {
        toValue: 1,
        friction: 6,
        tension: 220,
        useNativeDriver: USE_NATIVE_DRIVER,
      });
      pop.start();
      return () => pop.stop();
    }
  }, [visual, reducedMotion, scaleAnim, shakeAnim]);

  const handlePressIn = () => {
    if (disabled) return;
    setIsPressed(true);
  };

  const handlePressOut = () => {
    setIsPressed(false);
  };

  const isMissed = visual === "missed";
  const depressed = isPressed && !disabled && !isMissed;

  const faceBg =
    visual === "target"
      ? DUSTY_ROSE
      : visual === "selected"
        ? DUSTY_ROSE_SELECTED
        : visual === "found"
          ? SAGE_HIT
          : visual === "extra"
            ? CRIMSON_MISS
            : visual === "missed"
              ? t.amberSoft
              : t.surface;

  const borderColor =
    visual === "target" || visual === "selected"
      ? DUSTY_ROSE_EDGE
      : visual === "found"
        ? SAGE_HIT_EDGE
        : visual === "extra"
          ? CRIMSON_MISS_EDGE
          : visual === "missed"
            ? t.amber
            : t.border;

  const edgeColor =
    visual === "target" || visual === "selected"
      ? DUSTY_ROSE_EDGE
      : visual === "found"
        ? SAGE_HIT_EDGE
        : visual === "extra"
          ? CRIMSON_MISS_EDGE
          : t.cardLip;

  const verdictIcon =
    visual === "found" ? "check" : visual === "extra" ? "close" : null;
  const verdictFill =
    visual === "found"
      ? "rgba(255, 255, 255, 0.18)"
      : visual === "extra"
        ? "rgba(255, 255, 255, 0.18)"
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

  return (
    <Animated.View
      style={[
        styles.slot,
        {
          transform: [{ translateX: shakeAnim }, { scale: scaleAnim }],
        },
      ]}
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
          styles.keycap,
          isMissed
            ? {
                backgroundColor: faceBg,
                borderColor,
                borderWidth: 1.5,
                borderStyle: "dashed",
              }
            : {
                backgroundColor: faceBg,
                borderColor,
                borderWidth: 1.5,
                borderBottomColor: edgeColor,
                borderBottomWidth: depressed ? TILE_PRESSED_EDGE : TILE_EDGE_DEPTH,
                marginTop: depressed ? TILE_EDGE_DEPTH - TILE_PRESSED_EDGE : 0,
              },
        ]}
      >
        {/* Subtle tactile dimple on idle tiles */}
        {visual === "idle" ? (
          <View
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.idleDimple,
              {
                pointerEvents: "none",
                backgroundColor: t.dark
                  ? "rgba(255, 255, 255, 0.14)"
                  : "#DCE0E8",
              },
            ]}
          />
        ) : null}

        {/* Dusty-rose target diamond indicator */}
        {visual === "target" ? (
          <View
            importantForAccessibility="no-hide-descendants"
            style={[styles.flashBadge, { pointerEvents: "none" }]}
          >
            <View style={styles.flashCore} />
          </View>
        ) : null}

        {/* Selected recall lock-in pearl pip */}
        {visual === "selected" ? (
          <View
            importantForAccessibility="no-hide-descendants"
            style={[styles.selectedHalo, { pointerEvents: "none" }]}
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
                borderColor: "rgba(255, 255, 255, 0.45)",
              },
            ]}
            importantForAccessibility="no-hide-descendants"
          >
            <AppIcon name={verdictIcon} color={verdictOn} size={17} />
          </View>
        ) : null}

        {/* Missed target ghost ring (NEVER green ✓, AT-07) */}
        {isMissed ? (
          <View
            testID={testId(GAME_ID, "cell-verdict", String(index))}
            style={[
              styles.verdictSeal,
              styles.missedBadge,
              {
                backgroundColor: t.dark
                  ? hexAlpha(AMBER_GHOST, 0.14)
                  : "#FFFFFF",
                borderColor: t.amber,
              },
            ]}
            importantForAccessibility="no-hide-descendants"
          >
            <View
              testID={testId(GAME_ID, "cell-verdict-missed", String(index))}
              style={[styles.missedRing, { borderColor: t.amber }]}
            />
          </View>
        ) : null}
      </Pressable>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  slot: {
    aspectRatio: 1,
    minHeight: MIN_TOUCH_TARGET,
    minWidth: MIN_TOUCH_TARGET,
  },
  keycap: {
    flex: 1,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  idleDimple: {
    width: 6,
    height: 6,
    borderRadius: 99,
  },
  flashBadge: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: "rgba(255, 255, 255, 0.88)",
    backgroundColor: "rgba(255, 255, 255, 0.2)",
    alignItems: "center",
    justifyContent: "center",
    transform: [{ rotate: "45deg" }],
  },
  flashCore: {
    width: 6,
    height: 6,
    borderRadius: 2,
    backgroundColor: "#FFFFFF",
  },
  selectedHalo: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "rgba(255, 255, 255, 0.22)",
    alignItems: "center",
    justifyContent: "center",
  },
  selectedNucleus: {
    width: 10,
    height: 10,
    borderRadius: 99,
    backgroundColor: "#FFFFFF",
  },
  verdictSeal: {
    width: 28,
    height: 28,
    borderRadius: Radii.pill,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  missedBadge: {
    borderWidth: 1.5,
  },
  missedRing: {
    width: 11,
    height: 11,
    borderRadius: 6,
    borderWidth: 2.2,
  },
});
