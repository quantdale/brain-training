import { useEffect, useState } from "react";
import { Animated, StyleSheet, View } from "react-native";

import { testId } from "@/sdk";
import { usePrefersReducedMotion } from "@/components/a11y";
import { ThemedText } from "@/components/themed-text";
import { Radii, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";

import { glyphById } from "../glyphs";
import { GAME_ID } from "../types";
import type { StreamItem } from "../types";

export interface StreamViewProps {
  item: StreamItem;
  itemIndex?: number;
  fractionRemaining: number;
  disabled?: boolean;
}

const CONVEYOR_DURATION_MS = 160;

export function StreamView({
  item,
  itemIndex,
  fractionRemaining,
  disabled = false,
}: StreamViewProps) {
  const theme = useTheme();
  const reducedMotion = usePrefersReducedMotion();
  const glyph = glyphById(item.glyphId);
  const clamped = Math.min(1, Math.max(0, fractionRemaining));
  const [slideAnim] = useState(() => new Animated.Value(1));
  const transitionKey = itemIndex ?? item.glyphId;

  useEffect(() => {
    if (reducedMotion) {
      slideAnim.setValue(1);
      return;
    }
    slideAnim.setValue(0);
    const anim = Animated.timing(slideAnim, {
      toValue: 1,
      duration: CONVEYOR_DURATION_MS,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [transitionKey, reducedMotion, slideAnim]);

  const translateX = slideAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [28, 0],
  });
  const opacity = slideAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.25, 1],
  });

  return (
    <View style={styles.panel}>
      <Animated.View
        style={[
          styles.card,
          {
            backgroundColor: theme.stage,
            borderColor: theme.stageBorder,
            opacity,
            transform: [{ translateX }],
          },
        ]}
        testID={testId(GAME_ID, "stream-item")}
        accessibilityLabel={glyph.label}
        accessibilityHint="Respond with Go for normal symbols, Signal if this one is one of your memorized signals."
      >
        <ThemedText
          type="title"
          style={{ color: glyph.color, fontSize: 72 }}
          allowFontScaling={false}
        >
          {glyph.glyph}
        </ThemedText>
      </Animated.View>
      <View
        style={[styles.windowTrack, { backgroundColor: theme.border }]}
        testID={testId(GAME_ID, "window-track")}
      >
        <View
          style={[
            styles.windowFill,
            {
              backgroundColor: disabled ? theme.border : theme.memory,
              width: `${Math.round(clamped * 100)}%`,
            },
          ]}
          testID={testId(GAME_ID, "window-fill")}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    gap: Spacing.three,
    alignItems: "center",
  },
  card: {
    alignItems: "center",
    justifyContent: "center",
    minWidth: 160,
    minHeight: 140,
    borderRadius: Radii.large,
    borderWidth: 1.5,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
  },
  windowTrack: {
    alignSelf: "stretch",
    height: 8,
    borderRadius: 4,
    overflow: "hidden",
  },
  windowFill: {
    height: "100%",
    borderRadius: 4,
  },
});
