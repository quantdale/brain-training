/**
 * StimulusToken — crisp CVD-safe SVG shape + visible label token for Pair Recall.
 *
 * Every stimulus carries an unmistakable geometric SVG silhouette, a high-contrast
 * CVD-safe hue, and a short visible shape label so pairs are never color-only.
 */
import { memo } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Path, Polygon, Rect } from "react-native-svg";

import { testId } from "@/sdk";
import { ThemedText } from "@/components/themed-text";
import { Spacing } from "@/constants/theme";

import type { StimulusSymbol } from "../pairs";
import { GAME_ID } from "../types";

export interface StimulusTokenProps {
  stimulus: StimulusSymbol;
  /** SVG icon size in dp (default 28). */
  size?: number;
  /** Render the short visible shape name beside/below the SVG (default true). */
  showLabel?: boolean;
  /** Layout direction when `showLabel` is true. */
  layout?: "row" | "column";
}

function renderShape(stimulus: StimulusSymbol) {
  const { shape, color } = stimulus;
  switch (shape) {
    case "circle":
      return <Circle cx="16" cy="16" r="12" fill={color} />;
    case "square":
      return <Rect x="4.5" y="4.5" width="23" height="23" rx="4" fill={color} />;
    case "triangle":
      return <Polygon points="16,3 29,27 3,27" fill={color} />;
    case "star":
      return (
        <Polygon
          points="16,2.5 19.9,11.2 29.4,12.2 22.2,18.6 24.3,28 16,23.1 7.7,28 9.8,18.6 2.6,12.2 12.1,11.2"
          fill={color}
        />
      );
    case "diamond":
      return <Polygon points="16,2.5 29.5,16 16,29.5 2.5,16" fill={color} />;
    case "heart":
      return (
        <Path
          d="M16 27.5 C16 27.5 4 19.8 4 11.4 C4 7.3 7.2 4.5 10.9 4.5 C13.2 4.5 15 5.8 16 7.4 C17 5.8 18.8 4.5 21.1 4.5 C24.8 4.5 28 7.3 28 11.4 C28 19.8 16 27.5 16 27.5 Z"
          fill={color}
        />
      );
    case "chevron":
      return <Polygon points="4,7 28,7 16,27.5" fill={color} />;
    case "ring":
      return (
        <Circle
          cx="16"
          cy="16"
          r="10.5"
          fill="none"
          stroke={color}
          strokeWidth="4.5"
        />
      );
  }
}

export const StimulusToken = memo(function StimulusToken({
  stimulus,
  size = 28,
  showLabel = true,
  layout = "column",
}: StimulusTokenProps) {
  return (
    <View
      testID={testId(GAME_ID, "stimulus-token", String(stimulus.id))}
      style={layout === "row" ? styles.row : styles.column}
    >
      <Svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {renderShape(stimulus)}
      </Svg>
      {showLabel ? (
        <ThemedText
          type="caption"
          themeColor="textSecondary"
          numberOfLines={1}
          style={styles.label}
        >
          {stimulus.shortName}
        </ThemedText>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.oneHalf,
  },
  column: {
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  label: {
    fontWeight: "600",
  },
});
