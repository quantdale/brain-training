/**
 * Cell — one 3D beveled tactile ceramic/phosphor tile of the Grid Recall
 * "Luminous Vault Matrix".
 *
 * Visual states:
 * - `idle`: recessed nocturnal ceramic slate with subtle registration pip.
 * - `target` (study): luminous phosphor-lime glow with rotated inner diamond core.
 * - `selected` (input): warm brass-gold ceramic lock-in with glowing pip.
 * - `found` (correct): gleaming emerald-gold tile with crisp ✓ seal & spring bounce.
 * - `extra` (wrong): coral-red flash with ✕ seal & horizontal micro-shake.
 * - `missed`: dashed golden ghost outline + hollow ring ○ (NEVER green ✓, AT-07).
 *
 * Verdicts remain multi-channel (fill + border style/weight + glyph/ring +
 * explicit accessibility label) and all animations respect
 * `usePrefersReducedMotion()`.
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
import { useCortexTheme } from "@/reboot/theme";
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

export const Cell = memo(function Cell({
  index,
  visual,
  disabled = false,
  onPressCell,
}: CellProps) {
  const theme = useTheme();
  const p = useCortexTheme();
  const reducedMotion = usePrefersReducedMotion();

  const [scaleAnim] = useState(() => new Animated.Value(1));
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
      scaleAnim.setValue(0.92);
      shakeAnim.setValue(0);
      const anim = Animated.parallel([
        Animated.spring(scaleAnim, {
          toValue: 1,
          friction: 5,
          tension: 220,
          useNativeDriver: true,
        }),
        Animated.sequence([
          Animated.timing(shakeAnim, { toValue: -6, duration: 40, useNativeDriver: true }),
          Animated.timing(shakeAnim, { toValue: 6, duration: 40, useNativeDriver: true }),
          Animated.timing(shakeAnim, { toValue: -4, duration: 36, useNativeDriver: true }),
          Animated.timing(shakeAnim, { toValue: 4, duration: 36, useNativeDriver: true }),
          Animated.timing(shakeAnim, { toValue: 0, duration: 36, useNativeDriver: true }),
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
      scaleAnim.setValue(visual === "found" ? 0.8 : 0.86);
      const pop = Animated.spring(scaleAnim, {
        toValue: 1,
        friction: visual === "found" ? 4.5 : 5.5,
        tension: visual === "found" ? 210 : 190,
        useNativeDriver: true,
      });
      pop.start();
      return () => pop.stop();
    }
  }, [visual, reducedMotion, scaleAnim, shakeAnim]);

  // Tactile ceramic/phosphor tile palette per state
  const isMissed = visual === "missed";
  const backgroundColor =
    visual === "target"
      ? p.phosphor
      : visual === "selected"
        ? p.brass
        : visual === "found"
          ? p.emerald
          : visual === "extra"
            ? p.coral
            : visual === "missed"
              ? "rgba(245, 200, 66, 0.14)"
              : p.stageRaised;

  const borderColor =
    visual === "target"
      ? "rgba(255, 255, 255, 0.45)"
      : visual === "selected"
        ? "rgba(255, 245, 214, 0.45)"
        : visual === "found"
          ? p.brass
          : visual === "extra"
            ? "rgba(255, 224, 210, 0.45)"
            : visual === "missed"
              ? p.brass
              : "rgba(244, 237, 224, 0.12)";

  const lipColor =
    visual === "target"
      ? p.dark
        ? "#84A322"
        : "#7C9B1E"
      : visual === "selected"
        ? "#7D5404"
        : visual === "found"
          ? "#0B4D31"
          : visual === "extra"
            ? "#872A0B"
            : visual === "missed"
              ? p.brass
              : "#070D0B";

  const borderWidth = isMissed ? 2.5 : visual === "found" ? 2 : 1.5;
  const borderStyle = isMissed ? "dashed" : "solid";

  const verdictIcon =
    visual === "found" ? "check" : visual === "extra" ? "close" : null;
  const verdictFill =
    visual === "found"
      ? "rgba(11, 46, 31, 0.45)"
      : visual === "extra"
        ? "rgba(74, 18, 5, 0.45)"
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
    <Animated.View
      style={{
        transform: [{ translateX: shakeAnim }, { scale: scaleAnim }],
      }}
    >
      <Pressable
        testID={testId(GAME_ID, "cell", String(index))}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ disabled, selected: visual === "selected" }}
        disabled={disabled}
        onPress={onPressCell ? (event) => onPressCell(index, event) : undefined}
        style={({ pressed }) => {
          const depressed = pressed && !disabled;
          return [
            styles.cell,
            {
              backgroundColor,
              borderColor,
              borderWidth,
              borderStyle,
              borderBottomColor: lipColor,
              borderBottomWidth: isMissed ? 2.5 : depressed ? 2 : 5,
              transform: depressed ? [{ translateY: 2 }] : undefined,
            },
          ];
        }}
      >
        {/* Subtle top ceramic highlight edge for raised tiles */}
        {!isMissed ? (
          <View
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            style={[
              styles.topSheen,
              {
                opacity: visual === "idle" ? 0.08 : 0.28,
              },
            ]}
          />
        ) : null}

        {/* Idle registration pip */}
        {visual === "idle" ? (
          <View
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            style={styles.idlePip}
          />
        ) : null}

        {/* Study / target inner diamond core */}
        {visual === "target" ? (
          <View
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            style={[styles.diamondOuter, { borderColor: p.phosphorInk }]}
          >
            <View style={[styles.diamondInner, { backgroundColor: p.phosphorInk }]} />
          </View>
        ) : null}

        {/* Selected input lock-in pip */}
        {visual === "selected" ? (
          <View
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            style={[styles.selectedPip, { backgroundColor: p.stage }]}
          />
        ) : null}

        {/* Verdict seal for found (✓) and extra (✕) */}
        {verdictIcon !== null && verdictFill !== null && verdictOn !== null ? (
          <View
            testID={testId(GAME_ID, "cell-verdict", String(index))}
            style={[
              styles.verdictSeal,
              {
                backgroundColor: verdictFill,
                borderColor: visual === "found" ? p.brass : "rgba(255,255,255,0.4)",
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
                backgroundColor: p.stage,
                borderColor: p.brass,
              },
            ]}
            importantForAccessibility="no-hide-descendants"
          >
            <View
              testID={testId(GAME_ID, "cell-verdict-missed", String(index))}
              style={[styles.missedRing, { borderColor: p.brass }]}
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
    borderRadius: Radii.medium,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  topSheen: {
    position: "absolute",
    top: 2,
    left: 6,
    right: 6,
    height: 3,
    borderRadius: 2,
    backgroundColor: "#FFFFFF",
  },
  idlePip: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "rgba(244, 237, 224, 0.16)",
  },
  diamondOuter: {
    width: 22,
    height: 22,
    borderRadius: 4,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
    transform: [{ rotate: "45deg" }],
  },
  diamondInner: {
    width: 8,
    height: 8,
    borderRadius: 2,
  },
  selectedPip: {
    width: 14,
    height: 14,
    borderRadius: 7,
    opacity: 0.78,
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
    borderWidth: 2,
  },
  missedRing: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2.5,
  },
});
