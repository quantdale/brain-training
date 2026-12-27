import { useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { Elevation, Radii, Spacing } from "@/constants/theme";
import { resolveCelebrationCosmeticStyle, useActiveCosmetics } from "@/cosmetics";
import { ThemedText } from "@/components/themed-text";
import { launchAnimation } from "@/components/ui/motion";
import { useTheme } from "@/hooks/use-theme";
import { usePrefersReducedMotion } from "@/components/a11y/reduced-motion";
export interface RewardCelebrationPayload {
  id?: string;
  title: string;
  xp?: number;
  coins?: number;
  cosmeticName?: string;
  emoji?: string;
}

type CelebrationListener = (
  payload: Required<RewardCelebrationPayload>,
) => void;

const listeners = new Set<CelebrationListener>();

let seq = 0;

export function celebrateReward(payload: RewardCelebrationPayload): void {
  const full: Required<RewardCelebrationPayload> = {
    id: payload.id ?? `reward-${Date.now()}-${seq++}`,
    title: payload.title,
    xp: payload.xp ?? 0,
    coins: payload.coins ?? 0,
    cosmeticName: payload.cosmeticName ?? "",
    emoji: payload.emoji ?? "",
  };
  listeners.forEach((listener) => listener(full));
}

export interface RewardCelebrationHostProps {
  celebrationCosmeticId?: string;
}

export function RewardCelebrationHost({
  celebrationCosmeticId,
}: RewardCelebrationHostProps = {}) {
  const theme = useTheme();
  const activeCosmetics = useActiveCosmetics();
  const celebrationStyle = resolveCelebrationCosmeticStyle(
    celebrationCosmeticId ?? activeCosmetics.celebration,
  );
  const [current, setCurrent] =
    useState<Required<RewardCelebrationPayload> | null>(null);
  const opacity = useMemo(() => new Animated.Value(0), []);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prefersReducedMotion = usePrefersReducedMotion();
  const announcedIdRef = useRef<string | null>(null);

  useEffect(() => {
    const listener: CelebrationListener = (payload) => {
      setCurrent(payload);
      if (timer.current) {
        clearTimeout(timer.current);
      }
      timer.current = setTimeout(() => setCurrent(null), 3500);
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (timer.current) {
        clearTimeout(timer.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!current) {
      return;
    }
    if (announcedIdRef.current !== current.id) {
      announcedIdRef.current = current.id;
      const bits = [
        current.title,
        current.xp > 0 ? `+${current.xp} XP` : null,
        current.coins > 0 ? `+${current.coins} coins` : null,
        current.cosmeticName ? `Unlocked ${current.cosmeticName}` : null,
      ]
        .filter(Boolean)
        .join(", ");
      AccessibilityInfo.announceForAccessibility(bits);
    }
    if (prefersReducedMotion) {
      opacity.setValue(1);
      return;
    }
    opacity.setValue(0);
    return launchAnimation(
      Animated.timing(opacity, {
        toValue: 1,
        duration: 220,
        easing: Easing.out(Easing.ease),
        useNativeDriver: Platform.OS !== "web",
      }),
    );
  }, [current, opacity, prefersReducedMotion]);

  if (!current) {
    return null;
  }

  const rewardBits = [
    current.xp > 0 ? `+${current.xp} XP` : null,
    current.coins > 0 ? `+${current.coins} coins` : null,
    current.cosmeticName ? `Unlocked ${current.cosmeticName}` : null,
  ].filter(Boolean);

  const displayEmoji = current.emoji || celebrationStyle.defaultEmoji;
  const borderColor =
    celebrationStyle.id === "cos-celebrate-classic"
      ? theme.accent
      : celebrationStyle.borderColor;

  return (
    <Animated.View
      style={[styles.overlay, { opacity }]}
      testID="reward-celebration"
    >
      <View
        testID="reward-celebration-card"
        style={[
          styles.card,
          {
            backgroundColor: theme.overlaySurface,
            borderColor,
          },
          Elevation.raised,
        ]}>
        {celebrationStyle.flourish ? (
          <ThemedText
            type="caption"
            testID="reward-celebration-cosmetic"
            accessibilityLabel={`${celebrationStyle.name} celebration`}
            style={[styles.flourish, { color: celebrationStyle.borderColor }]}>
            {celebrationStyle.flourish}
          </ThemedText>
        ) : null}
        <Text style={[styles.emoji, { color: theme.overlayText }]} testID="reward-celebration-emoji">
          {displayEmoji}
        </Text>
        <ThemedText type="bodyLarge" style={[styles.title, { color: theme.overlayText }]}>{current.title}</ThemedText>
        {rewardBits.length > 0 && (
          <ThemedText type="caption" style={[styles.sub, { color: theme.overlayTextMuted }]}>{
            rewardBits.join("   ")
          }</ThemedText>
        )}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 100,
    alignItems: "center",
    paddingTop: Spacing.three,
    paddingHorizontal: Spacing.four,
    pointerEvents: "none",
  },
  card: {
    maxWidth: "100%",
    borderRadius: Radii.medium,
    borderWidth: 1.5,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.four,
    alignItems: "center",
    elevation: 4,
  },
  flourish: {
    marginBottom: 2,
    textAlign: "center",
  },
  emoji: {
    fontSize: 28,
  },
  title: {
    marginTop: 2,
    textAlign: "center",
  },
  sub: {
    marginTop: 2,
    textAlign: "center",
  },
});
