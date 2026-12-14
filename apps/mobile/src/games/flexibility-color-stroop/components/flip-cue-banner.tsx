/**
 * FlipCueBanner — PRISM Dichroic Violet Rule Shift Pill for Color Stroop.
 *
 * Sleek minimal rule card with luminous Dichroic Violet (`#C084FC`) glow on
 * rule inversions so mid-game switches feel immediate and refined.
 */
import { useEffect, useState } from "react";
import { Animated, StyleSheet, Text, View } from "react-native";

import { usePrefersReducedMotion } from "@/components/a11y/reduced-motion";
import { Colors, Radii, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { PRISM_DARK, PRISM_LIGHT, PrismFonts, hexAlpha } from "@/prism/theme";

import type { AnswerRule } from "../types";

interface FlipCueBannerProps {
  newRule: AnswerRule;
  testID?: string;
}

const DICHROIC_VIOLET = "#C084FC";
const VIOLET_LIGHT = "#7C3AED";

export function FlipCueBanner({ newRule, testID }: FlipCueBannerProps) {
  const theme = useTheme();
  const p = theme.background === Colors.dark.background ? PRISM_DARK : PRISM_LIGHT;
  const reducedMotion = usePrefersReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (reducedMotion) {
      scale.setValue(1);
      return;
    }
    scale.setValue(0.88);
    const pop = Animated.spring(scale, {
      toValue: 1,
      friction: 5.5,
      tension: 230,
      useNativeDriver: true,
    });
    pop.start();
    return () => pop.stop();
  }, [newRule, reducedMotion, scale]);

  const isInk = newRule === "ink";
  const violet = p.dark ? DICHROIC_VIOLET : VIOLET_LIGHT;
  const ruleLabel = isInk ? "INK COLOR" : "WORD";
  const description = isInk
    ? "Tap the color the word is written in"
    : "Tap the color the word says";

  return (
    <Animated.View
      style={[
        styles.banner,
        {
          backgroundColor: p.surface,
          borderColor: hexAlpha(violet, p.dark ? 0.65 : 0.45),
          transform: [{ scale }],
        },
      ]}
      testID={testID}
      accessibilityLabel={`Rule changed. Now answer the ${ruleLabel}.`}
    >
      {/* Subtle violet optical edge shimmer */}
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        style={[styles.topGlow, { backgroundColor: violet }]}
      />

      <View
        style={[
          styles.rulePill,
          {
            backgroundColor: hexAlpha(violet, p.dark ? 0.18 : 0.12),
            borderColor: hexAlpha(violet, 0.45),
          },
        ]}
      >
        <View style={[styles.dot, { backgroundColor: violet }]} />
        <Text style={[styles.pillText, { color: violet }]}>RULE FLIP</Text>
      </View>

      <Text style={[styles.ruleHeadline, { color: p.ink }]}>
        Answer the{" "}
        <Text style={[styles.ruleAccent, { color: violet }]}>{ruleLabel}</Text>
      </Text>

      <Text style={[styles.description, { color: p.inkSecondary }]}>
        {description}
      </Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  banner: {
    position: "relative",
    alignSelf: "stretch",
    paddingHorizontal: 20,
    paddingVertical: 20,
    borderRadius: 24,
    borderWidth: 1.5,
    alignItems: "center",
    marginVertical: Spacing.two,
    gap: 10,
    overflow: "hidden",
  },
  topGlow: {
    position: "absolute",
    top: 0,
    left: 36,
    right: 36,
    height: 2,
    borderRadius: 1,
  },
  rulePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: Radii.pill,
    borderWidth: 1,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  pillText: {
    fontFamily: PrismFonts.mono,
    fontWeight: "700",
    fontSize: 11,
    letterSpacing: 1.8,
  },
  ruleHeadline: {
    fontFamily: PrismFonts.serif,
    fontSize: 30,
    lineHeight: 36,
    textAlign: "center",
  },
  ruleAccent: {
    fontFamily: PrismFonts.serif,
    fontSize: 30,
    lineHeight: 36,
  },
  description: {
    fontFamily: PrismFonts.sans,
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
    fontWeight: "600",
  },
});
