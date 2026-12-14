/**
 * FlipCueBanner — dramatic "Rule Shift Alert Plate" for Color Stroop.
 *
 * Uses high-contrast nocturnal framing (`p.stage`) with electric phosphor-lime
 * (INK COLOR) or luminous amethyst (WORD) accents and a spring entrance pop so
 * mid-game rule inversions feel unmistakable and electric.
 */
import { useEffect, useState } from "react";
import { Animated, StyleSheet, View } from "react-native";

import { usePrefersReducedMotion } from "@/components/a11y/reduced-motion";
import { ThemedText } from "@/components/themed-text";
import { Radii, Spacing } from "@/constants/theme";
import { useCortexTheme } from "@/reboot/theme";

import type { AnswerRule } from "../types";

interface FlipCueBannerProps {
  newRule: AnswerRule;
  testID?: string;
}

const AMETHYST_ACCENT = "#C084FC";
const AMETHYST_INK = "#160D24";

export function FlipCueBanner({ newRule, testID }: FlipCueBannerProps) {
  const p = useCortexTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (reducedMotion) {
      scale.setValue(1);
      return;
    }
    scale.setValue(0.86);
    const pop = Animated.spring(scale, {
      toValue: 1,
      friction: 5,
      tension: 220,
      useNativeDriver: true,
    });
    pop.start();
    return () => pop.stop();
  }, [newRule, reducedMotion, scale]);

  const isInk = newRule === "ink";
  const accent = isInk ? p.phosphor : AMETHYST_ACCENT;
  const accentInk = isInk ? p.phosphorInk : AMETHYST_INK;
  const ruleLabel = isInk ? "INK COLOR" : "WORD";
  const description = isInk
    ? "Tap the color the word is written in"
    : "Tap the color the word says";

  return (
    <Animated.View
      style={[
        styles.plate,
        {
          backgroundColor: p.stage,
          borderColor: accent,
          transform: [{ scale }],
        },
      ]}
      testID={testID}
      accessibilityLabel={`Rule changed. Now answer the ${ruleLabel}.`}
    >
      {/* Corner accent registration ticks */}
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[styles.tick, styles.tickTL, { borderColor: accent }]}
      />
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[styles.tick, styles.tickTR, { borderColor: accent }]}
      />
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[styles.tick, styles.tickBL, { borderColor: accent }]}
      />
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[styles.tick, styles.tickBR, { borderColor: accent }]}
      />

      <View style={[styles.alertPill, { backgroundColor: accent }]}>
        <ThemedText type="caption" style={[styles.title, { color: accentInk }]}>
          RULE CHANGE!
        </ThemedText>
      </View>

      <ThemedText type="title" style={[styles.rule, { color: p.stageInk }]}>
        Answer the{" "}
        <ThemedText type="title" style={[styles.ruleAccent, { color: accent }]}>
          {ruleLabel}
        </ThemedText>
      </ThemedText>

      <ThemedText type="small" style={[styles.description, { color: p.stageMuted }]}>
        {description}
      </ThemedText>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  plate: {
    position: "relative",
    alignSelf: "stretch",
    paddingHorizontal: 20,
    paddingVertical: 22,
    borderRadius: 24,
    borderWidth: 2.5,
    borderBottomWidth: 6,
    alignItems: "center",
    marginVertical: Spacing.two,
    gap: 10,
  },
  alertPill: {
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: Radii.pill,
  },
  title: {
    fontWeight: "900",
    fontSize: 12,
    letterSpacing: 1.8,
  },
  rule: {
    fontWeight: "900",
    fontSize: 24,
    lineHeight: 30,
    textAlign: "center",
  },
  ruleAccent: {
    fontWeight: "900",
    fontSize: 24,
    lineHeight: 30,
  },
  description: {
    textAlign: "center",
    fontWeight: "600",
  },
  tick: {
    position: "absolute",
    width: 11,
    height: 11,
    opacity: 0.75,
  },
  tickTL: {
    top: 10,
    left: 10,
    borderTopWidth: 2,
    borderLeftWidth: 2,
    borderTopLeftRadius: 3,
  },
  tickTR: {
    top: 10,
    right: 10,
    borderTopWidth: 2,
    borderRightWidth: 2,
    borderTopRightRadius: 3,
  },
  tickBL: {
    bottom: 10,
    left: 10,
    borderBottomWidth: 2,
    borderLeftWidth: 2,
    borderBottomLeftRadius: 3,
  },
  tickBR: {
    bottom: 10,
    right: 10,
    borderBottomWidth: 2,
    borderRightWidth: 2,
    borderBottomRightRadius: 3,
  },
});
