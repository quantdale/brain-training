/**
 * Cell — BRIO Physical 3D Beveled Keycap Tile for Memory Grid Recall.
 *
 * Tactile 3D keycap language in both Daylight Studio (Light) and Midnight
 * Arcade (Dark):
 * - `idle`: crisp raised 3D keycap tile (`borderBottomWidth: 5`) that
 *   physically depresses into its switch well on press.
 * - `target` (study): glowing vibrant berry-coral (`#FF4D6D`) illumination
 *   with crisp white jewel core, glossy top highlight, and spring bounce pop.
 * - `selected` (input): locked-in berry-coral keycap with bright pearl nucleus.
 * - `found` (verified hit): vivid emerald mint (`#10B981`) keycap with ✓ seal
 *   and celebratory spring bounce.
 * - `extra` (wrong pick): crisp coral-red miss keycap with ✕ seal & horizontal
 *   shake animation.
 * - `missed`: warm amber dashed recessed ghost socket + hollow ring ○
 *   (NEVER green ✓, AT-07).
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

const BERRY_FLASH = "#FF4D6D";
const BERRY_FLASH_LIP = "#C9184A";
const BERRY_SELECTED = "#F43F6E";
const BERRY_SELECTED_LIP = "#B81442";
const EMERALD_HIT = "#10B981";
const EMERALD_HIT_LIP = "#047857";
const CORAL_MISS = "#F43F5E";
const CORAL_MISS_LIP = "#BE123C";
const AMBER_GHOST = "#F59E0B";

const KEYCAP_LIP_DEPTH = 5;
const KEYCAP_PRESSED_LIP = 1;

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
      scaleAnim.setValue(0.92);
      shakeAnim.setValue(0);
      const anim = Animated.parallel([
        Animated.spring(scaleAnim, {
          toValue: 1,
          friction: 5,
          tension: 240,
          useNativeDriver: true,
        }),
        Animated.sequence([
          Animated.timing(shakeAnim, { toValue: -6, duration: 36, useNativeDriver: true }),
          Animated.timing(shakeAnim, { toValue: 6, duration: 36, useNativeDriver: true }),
          Animated.timing(shakeAnim, { toValue: -4, duration: 32, useNativeDriver: true }),
          Animated.timing(shakeAnim, { toValue: 4, duration: 32, useNativeDriver: true }),
          Animated.timing(shakeAnim, { toValue: 0, duration: 30, useNativeDriver: true }),
        ]),
      ]);
      anim.start();
      return () => anim.stop();
    }

    if (visual === "target" || visual === "found") {
      scaleAnim.setValue(0.8);
      const pop = Animated.spring(scaleAnim, {
        toValue: 1,
        friction: 4.2,
        tension: 240,
        useNativeDriver: true,
      });
      pop.start();
      return () => pop.stop();
    }

    if (visual === "selected" || visual === "missed") {
      scaleAnim.setValue(0.88);
      const pop = Animated.spring(scaleAnim, {
        toValue: 1,
        friction: 5.2,
        tension: 220,
        useNativeDriver: true,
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
  const isLit = visual === "target" || visual === "selected";
  const depressed = isPressed && !disabled && !isMissed;

  const faceBg =
    visual === "target"
      ? BERRY_FLASH
      : visual === "selected"
        ? BERRY_SELECTED
        : visual === "found"
          ? EMERALD_HIT
          : visual === "extra"
            ? CORAL_MISS
            : visual === "missed"
              ? t.dark
                ? "#2A2011"
                : "#FEF3C7"
              : t.dark
                ? "#222B49"
                : "#FFFFFF";

  const borderColor =
    visual === "target"
      ? "#FF8FA3"
      : visual === "selected"
        ? "#FF9BB0"
        : visual === "found"
          ? "#34D399"
          : visual === "extra"
            ? "#FDA4AF"
            : visual === "missed"
              ? AMBER_GHOST
              : t.dark
                ? "#364370"
                : "#D9E1F2";

  const lipColor =
    visual === "target"
      ? BERRY_FLASH_LIP
      : visual === "selected"
        ? BERRY_SELECTED_LIP
        : visual === "found"
          ? EMERALD_HIT_LIP
          : visual === "extra"
            ? CORAL_MISS_LIP
            : t.dark
              ? "#0D1226"
              : "#C5CFE6";

  const verdictIcon =
    visual === "found" ? "check" : visual === "extra" ? "close" : null;
  const verdictFill =
    visual === "found"
      ? "rgba(4, 92, 62, 0.36)"
      : visual === "extra"
        ? "rgba(136, 19, 55, 0.38)"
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

  const glowStyle =
    visual === "target"
      ? {
          shadowColor: BERRY_FLASH,
          shadowOffset: { width: 0, height: 4 },
          shadowOpacity: t.dark ? 0.55 : 0.38,
          shadowRadius: 8,
          elevation: 5,
        }
      : visual === "found"
        ? {
            shadowColor: EMERALD_HIT,
            shadowOffset: { width: 0, height: 3 },
            shadowOpacity: t.dark ? 0.45 : 0.3,
            shadowRadius: 6,
            elevation: 4,
          }
        : null;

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
          glowStyle,
          isMissed
            ? {
                backgroundColor: faceBg,
                borderColor,
                borderWidth: 2,
                borderStyle: "dashed",
              }
            : {
                backgroundColor: faceBg,
                borderColor,
                borderWidth: 1.5,
                borderBottomColor: lipColor,
                borderBottomWidth: depressed ? KEYCAP_PRESSED_LIP : KEYCAP_LIP_DEPTH,
                marginTop: depressed ? KEYCAP_LIP_DEPTH - KEYCAP_PRESSED_LIP : 0,
              },
        ]}
      >
        {/* Top glossy candy highlight across physical keycap crown */}
        {!isMissed ? (
          <View
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.topGloss,
              {
                backgroundColor:
                  visual === "idle"
                    ? t.dark
                      ? "rgba(255, 255, 255, 0.12)"
                      : "rgba(255, 255, 255, 0.95)"
                    : "rgba(255, 255, 255, 0.42)",
              },
            ]}
          />
        ) : null}

        {/* Subtle tactile dimple on idle keycaps */}
        {visual === "idle" ? (
          <View
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.idleDimple,
              {
                backgroundColor: t.dark
                  ? "rgba(165, 180, 252, 0.18)"
                  : "#DCE3F2",
              },
            ]}
          />
        ) : null}

        {/* Glowing berry-coral target illumination diamond jewel */}
        {visual === "target" ? (
          <View
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            style={styles.flashBadge}
          >
            <View style={styles.flashCore} />
          </View>
        ) : null}

        {/* Selected recall lock-in pearl pip */}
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
                borderColor: "rgba(255, 255, 255, 0.55)",
              },
            ]}
            importantForAccessibility="no-hide-descendants"
          >
            <AppIcon name={verdictIcon} color={verdictOn} size={18} />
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

        {/* Subtle inner radiant ring for lit berry states */}
        {isLit ? (
          <View
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            style={styles.litInnerRim}
          />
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
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  topGloss: {
    position: "absolute",
    top: 3,
    left: 10,
    right: 10,
    height: 3,
    borderRadius: 99,
  },
  litInnerRim: {
    position: "absolute",
    top: 2,
    right: 2,
    bottom: 2,
    left: 2,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.24)",
  },
  idleDimple: {
    width: 7,
    height: 7,
    borderRadius: 99,
  },
  flashBadge: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: "rgba(255, 255, 255, 0.92)",
    backgroundColor: "rgba(255, 255, 255, 0.24)",
    alignItems: "center",
    justifyContent: "center",
    transform: [{ rotate: "45deg" }],
  },
  flashCore: {
    width: 7,
    height: 7,
    borderRadius: 2,
    backgroundColor: "#FFFFFF",
  },
  selectedHalo: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: "rgba(255, 255, 255, 0.26)",
    alignItems: "center",
    justifyContent: "center",
  },
  selectedNucleus: {
    width: 11,
    height: 11,
    borderRadius: 99,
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
    borderWidth: 2.4,
  },
});
