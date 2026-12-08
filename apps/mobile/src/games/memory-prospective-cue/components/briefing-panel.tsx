/**
 * BriefingPanel — the between-rounds intention briefing.
 *
 * NEW signals are shown as glyph+label chips (learn these); RETIRED ones are
 * announced (drop them); surviving intentions are counted but NEVER named —
 * the player must still be holding them, which is the prospective-memory
 * demand. During the stream this panel is gone entirely: no on-screen
 * reminder exists.
 *
 * Entrance animation uses React Native's `Animated` and snaps immediately when
 * `usePrefersReducedMotion()` is enabled.
 */
import { useEffect, useState } from "react";
import { Animated, StyleSheet, View } from "react-native";

import { testId } from "@/sdk";
import { usePrefersReducedMotion } from "@/components/a11y";
import { ThemedText } from "@/components/themed-text";
import { AppIcon } from "@/components/ui/app-icon";
import { Radii, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";

import { glyphById } from "../glyphs";
import { GAME_ID } from "../types";
import type { ProspectiveRound } from "../types";

export interface BriefingPanelProps {
  /** The round about to start (new/retired lists come from it). */
  round: ProspectiveRound;
  /** Previously-active signals that carry over unnamed (count only). */
  survivorIds: readonly number[];
}

/** One signal glyph chip (briefing + post-round reveal). */
export function GlyphChip({
  glyphId,
  retired = false,
}: {
  glyphId: number;
  retired?: boolean;
}) {
  const theme = useTheme();
  const glyph = glyphById(glyphId);
  return (
    <View style={styles.chipWrap}>
      <View
        style={[
          styles.chip,
          {
            backgroundColor: retired ? theme.dangerSoft : theme.stage,
            borderColor: retired ? theme.danger : theme.memory,
          },
        ]}
        testID={testId(GAME_ID, "briefing-chip", String(glyphId))}
        accessibilityLabel={glyph.label}
      >
        <ThemedText
          type="default"
          style={{ color: glyph.color, fontSize: 30 }}
          allowFontScaling={false}
        >
          {glyph.glyph}
        </ThemedText>
      </View>
      <ThemedText
        type="caption"
        themeColor={retired ? "dangerSoftText" : "textSecondary"}
        numberOfLines={1}
      >
        {glyph.label}
      </ThemedText>
    </View>
  );
}

export function BriefingPanel({ round, survivorIds }: BriefingPanelProps) {
  const theme = useTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [entrance] = useState(() => new Animated.Value(reducedMotion ? 1 : 0));

  useEffect(() => {
    if (reducedMotion) {
      entrance.setValue(1);
      return;
    }
    entrance.setValue(0);
    const anim = Animated.timing(entrance, {
      toValue: 1,
      duration: 200,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [round, reducedMotion, entrance]);

  const translateY = entrance.interpolate({
    inputRange: [0, 1],
    outputRange: [10, 0],
  });

  return (
    <Animated.View
      style={[styles.panel, { opacity: entrance, transform: [{ translateY }] }]}
      testID={testId(GAME_ID, "briefing")}
    >
      <View
        style={[
          styles.sectionCard,
          { backgroundColor: theme.memorySoft, borderColor: theme.memory },
        ]}
      >
        <View accessibilityRole="header">
          <ThemedText
            type="bodyLarge"
            themeColor="memorySoftText"
            testID={testId(GAME_ID, "briefing-new-title")}
          >
            New signals — tap SIGNAL when you see them:
          </ThemedText>
        </View>
        <View style={styles.chipRow}>
          {round.newSignalIds.map((id) => (
            <GlyphChip key={id} glyphId={id} />
          ))}
        </View>
      </View>

      {round.retiredSignalIds.length > 0 ? (
        <View
          style={[
            styles.sectionCard,
            { backgroundColor: theme.dangerSoft, borderColor: theme.danger },
          ]}
        >
          <ThemedText
            type="smallBold"
            themeColor="dangerSoftText"
            testID={testId(GAME_ID, "briefing-retired")}
          >
            Retired — no longer signals:
          </ThemedText>
          <View style={styles.chipRow}>
            {round.retiredSignalIds.map((id) => (
              <View key={id} style={styles.retiredChip}>
                <GlyphChip glyphId={id} retired />
                <AppIcon
                  name="close"
                  tone="dangerText"
                  size={12}
                  style={{ height: 17 }}
                />
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {survivorIds.length > 0 ? (
        <View
          style={[
            styles.carryPill,
            { backgroundColor: theme.surfaceSunken, borderColor: theme.border },
          ]}
        >
          <ThemedText
            type="small"
            themeColor="textSecondary"
            testID={testId(GAME_ID, "briefing-carrying")}
          >
            {survivorIds.length} earlier signal
            {survivorIds.length > 1 ? "s" : ""} still active — no reminders,
            keep them in mind.
          </ThemedText>
        </View>
      ) : null}

      <ThemedText type="caption" themeColor="textSecondary">
        Everything else is a GO symbol. The watchlist will not be shown again
        this round.
      </ThemedText>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  panel: {
    gap: Spacing.two,
    alignItems: "stretch",
  },
  sectionCard: {
    gap: Spacing.two,
    borderRadius: Radii.medium,
    borderWidth: 1.5,
    padding: Spacing.three,
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.two,
  },
  chipWrap: {
    alignItems: "center",
    gap: 2,
  },
  chip: {
    borderRadius: Radii.medium,
    borderWidth: 1.5,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.oneHalf,
    minWidth: 76,
    alignItems: "center",
    gap: 2,
  },
  retiredChip: {
    alignItems: "center",
    gap: Spacing.oneHalf,
  },
  carryPill: {
    borderRadius: Radii.medium,
    borderWidth: 1,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
});
