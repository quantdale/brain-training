/**
 * PauseOverlay — shared opaque pause shrine (task 10.2).
 *
 * Canonical pause contract: see `@/sdk/pause` (`createPauseOverlaySpec`).
 * The backdrop is fully opaque (`bt.canvas` under a softly blurred realm haze)
 * so zero challenge pixels peek through while paused; the parent screen hides
 * its content from the accessibility tree while paused
 * (`importantForAccessibility` / `accessibilityElementsHidden`).
 *
 * Theme-aware, generic: callers supply `gameId`, `onResume`, `onQuit`.
 *
 * Reachability contract (campaign 009 + 011 device findings):
 * - The root must stay a NON-grouping, unlabeled container. Adding
 *   `accessibilityLabel` (+ `importantForAccessibility="yes"`) turns the
 *   overlay into a single Android a11y leaf that absorbs Resume/Quit —
 *   uiautomator then sees a childless "Paused." node and the session becomes
 *   unresumable (reproduced on 3 games in the 011 catalog run). The paused
 *   state is announced imperatively instead, and the SR cursor is parked on
 *   Resume so TalkBack users land inside the overlay.
 */
import { Pause } from "lucide-react-native";
import { useEffect, useRef } from "react";
import { Image, Platform, StyleSheet, Text, View } from "react-native";

import { getBrioWorldByCategory } from "@/brio/artwork";
import { BrioFonts, domainKeyForCategory, hexAlpha, useBrioTheme } from "@/brio/theme";
import { announce } from "@/components/a11y/announcements";
import { requestAccessibilityFocus } from "@/components/a11y/focus";
import { Radii, Spacing } from "@/constants/theme";
import { getGameDefinition } from "@/registry/registry";
import { createPauseOverlaySpec, testId } from "@/sdk";

import { GameButton } from "./game-button";

export interface PauseOverlayProps {
  gameId: string;
  onResume: () => void;
  onQuit: () => void;
}

export function PauseOverlay({ gameId, onResume, onQuit }: PauseOverlayProps) {
  const bt = useBrioTheme();
  const definition = getGameDefinition(gameId);
  const world = getBrioWorldByCategory(definition?.primaryCategory);
  const swatch = bt.domains[domainKeyForCategory(definition?.primaryCategory)];
  const spec = createPauseOverlaySpec(gameId);
  const resumeRef = useRef<View | null>(null);

  useEffect(() => {
    // No live region on the root: a labeled/grouping root collapses the
    // subtree into one a11y leaf on Android (see contract above). Announce
    // imperatively on every platform instead.
    announce(spec.accessibilityLabel);
    requestAccessibilityFocus(resumeRef);
  }, [spec.accessibilityLabel]);

  return (
    <View
      style={[styles.overlay, { backgroundColor: bt.canvas }]}
      testID={spec.testID}
      importantForAccessibility="auto"
    >
      {/* Atmospheric realm haze rendered over solid `bt.canvas` so challenge
          content underneath is 100% obscured while keeping the world mood. */}
      <View style={[StyleSheet.absoluteFillObject, { pointerEvents: "none" }]}>
        <Image
          source={world.art}
          resizeMode="cover"
          blurRadius={Platform.OS === "web" ? 8 : 12}
          style={[styles.backdropArt, { opacity: bt.dark ? 0.28 : 0.24 }]}
          accessibilityIgnoresInvertColors
        />
        <View
          style={[
            StyleSheet.absoluteFillObject,
            {
              backgroundColor: bt.dark
                ? "rgba(8, 13, 34, 0.72)"
                : "rgba(253, 244, 231, 0.70)",
            },
          ]}
        />
      </View>

      <View
        style={[
          styles.shrine,
          {
            backgroundColor: bt.cardGlassStrong,
            borderColor: bt.border,
            borderBottomColor: bt.cardLip,
            boxShadow: bt.dark
              ? "0 18px 42px rgba(4, 7, 22, 0.58)"
              : "0 14px 36px rgba(56, 40, 24, 0.14)",
          },
        ]}
      >
        <View style={[styles.accentBar, { backgroundColor: world.accent }]} />

        <View style={styles.shrineBody}>
          <View
            style={[
              styles.emblem,
              {
                backgroundColor: swatch.soft,
                borderColor: swatch.softBorder,
                borderBottomColor: hexAlpha(world.lip, bt.dark ? 0.55 : 0.32),
              },
            ]}
          >
            <Pause size={24} color={swatch.accent} strokeWidth={2.4} />
          </View>

          <View
            style={[
              styles.realmPill,
              {
                backgroundColor: swatch.soft,
                borderColor: swatch.softBorder,
              },
            ]}
          >
            <View style={[styles.realmDot, { backgroundColor: world.accent }]} />
            <Text
              numberOfLines={1}
              style={[
                styles.realmText,
                { color: swatch.softText, fontFamily: BrioFonts.display },
              ]}
            >
              {world.realmTitle}
            </Text>
          </View>

          <Text
            testID={testId(gameId, "pause-title")}
            style={[
              styles.title,
              { color: bt.ink, fontFamily: BrioFonts.display },
            ]}
          >
            Paused
          </Text>

          <Text
            style={[
              styles.subtitle,
              { color: bt.inkSecondary, fontFamily: BrioFonts.sans },
            ]}
          >
            The challenge is hidden and the timers are frozen.
          </Text>

          <View style={styles.actions}>
            <GameButton
              ref={resumeRef}
              testID={testId(gameId, "resume")}
              label="Resume"
              onPress={onResume}
              style={styles.actionButton}
            />
            <GameButton
              testID={testId(gameId, "quit")}
              label="Quit"
              variant="secondary"
              onPress={onQuit}
              style={[
                styles.actionButton,
                {
                  backgroundColor: bt.surfaceAlt,
                  borderWidth: 1,
                  borderColor: bt.border,
                  borderBottomWidth: 3,
                  borderBottomColor: bt.cardLip,
                },
              ]}
            />
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: Radii.large,
    justifyContent: "center",
    alignItems: "center",
    padding: Spacing.four,
    overflow: "hidden",
  },
  backdropArt: {
    ...StyleSheet.absoluteFillObject,
    width: "100%",
    height: "100%",
  },
  shrine: {
    width: "100%",
    maxWidth: 360,
    borderRadius: 26,
    borderWidth: 1,
    borderBottomWidth: 4,
    overflow: "hidden",
  },
  accentBar: {
    height: 3.5,
    width: "100%",
  },
  shrineBody: {
    alignItems: "center",
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.four,
    paddingBottom: Spacing.four,
    gap: 10,
  },
  emblem: {
    width: 56,
    height: 56,
    borderRadius: 18,
    borderWidth: 1,
    borderBottomWidth: 3,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 2,
  },
  realmPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  realmDot: {
    width: 6,
    height: 6,
    borderRadius: 999,
  },
  realmText: {
    fontSize: 11.5,
    fontWeight: "700",
    letterSpacing: 0.2,
  },
  title: {
    fontSize: 26,
    lineHeight: 32,
    fontWeight: "800",
    letterSpacing: -0.5,
    textAlign: "center",
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "500",
    textAlign: "center",
    maxWidth: 280,
  },
  actions: {
    // Wraps and centers instead of clipping Resume/Quit at a 2x system font
    // scale or on a compact width (065).
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    alignItems: "center",
    gap: Spacing.twoHalf,
    marginTop: Spacing.two,
    width: "100%",
  },
  actionButton: {
    minWidth: 128,
  },
});
