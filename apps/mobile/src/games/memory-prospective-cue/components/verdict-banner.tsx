import { StyleSheet, View } from "react-native";

import { testId } from "@/sdk";
import { ThemedText } from "@/components/themed-text";
import { AppIcon } from "@/components/ui/app-icon";
import { Radii, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";

import { glyphById } from "../glyphs";
import { GAME_ID } from "../types";
import type { LastItemOutcome, StreamItem } from "../types";

type ResponseChoice = "go" | "signal";

type OptionRole = "correct" | "wrong" | "neutral";

const RESPONSE_LABEL: Readonly<Record<ResponseChoice, string>> = {
  go: "GO",
  signal: "SIGNAL",
};

export interface StreamVerdictBannerProps {
  readonly outcome: LastItemOutcome;
  readonly item: StreamItem;
}

function OptionChip({ choice, role }: { choice: ResponseChoice; role: OptionRole }) {
  const theme = useTheme();
  const label = RESPONSE_LABEL[choice];
  const fill =
    role === "correct"
      ? theme.successSoft
      : role === "wrong"
        ? theme.dangerSoft
        : theme.surface;
  const edge =
    role === "correct" ? theme.success : role === "wrong" ? theme.danger : theme.border;
  const badgeFill =
    role === "correct" ? theme.success : role === "wrong" ? theme.danger : null;
  const badgeOn =
    role === "correct" ? theme.successOn : role === "wrong" ? theme.dangerOn : null;
  const badgeIcon = role === "correct" ? "check" : role === "wrong" ? "close" : null;
  const accessibilityLabel =
    role === "correct"
      ? `Correct: ${label}`
      : role === "wrong"
        ? `Wrong pick: ${label}`
        : label;

  return (
    <View
      testID={testId(GAME_ID, "verdict-option", choice)}
      style={[
        styles.option,
        {
          backgroundColor: fill,
          borderColor: edge,
          borderWidth: role === "neutral" ? 1.5 : 3,
        },
      ]}
      accessibilityLabel={accessibilityLabel}>
      <ThemedText
        type="label"
        themeColor={
          role === "correct" ? "successText" : role === "wrong" ? "dangerText" : "textSecondary"
        }>
        {label}
      </ThemedText>
      {badgeIcon !== null && badgeFill !== null && badgeOn !== null ? (
        <View
          testID={testId(GAME_ID, "verdict-option-badge", choice)}
          style={[styles.optionBadge, { backgroundColor: badgeFill }]}
          importantForAccessibility="no-hide-descendants">
          <AppIcon name={badgeIcon} color={badgeOn} size={12} />
        </View>
      ) : null}
    </View>
  );
}

export function StreamVerdictBanner({ outcome, item }: StreamVerdictBannerProps) {
  const theme = useTheme();
  const glyph = glyphById(item.glyphId);
  const { correct, wasSignal, response } = outcome;
  const timedOut = response === "timeout";
  const correctChoice: ResponseChoice = wasSignal ? "signal" : "go";
  const tappedChoice: ResponseChoice | null =
    response === "go" || response === "signal" ? response : null;

  const verdict = correct
    ? ({ word: "Correct", icon: "check" as const, kind: "success", testID: "verdict-correct" } as const)
    : timedOut
      ? ({ word: "Timed out", icon: "time" as const, kind: "warning", testID: "verdict-timeout" } as const)
      : ({ word: "Wrong pick", icon: "close" as const, kind: "danger", testID: "verdict-wrong" } as const);

  const roleFor = (choice: ResponseChoice): OptionRole => {
    if (choice === correctChoice) return "correct";
    if (tappedChoice === choice) return "wrong";
    return "neutral";
  };

  const itemFact = `${glyph.label} was ${wasSignal ? "a signal" : "not a signal"}.`;
  const spoken = correct
    ? `Correct. ${itemFact} You tapped ${RESPONSE_LABEL[correctChoice]}.`
    : timedOut
      ? `Timed out. ${itemFact} Correct was ${RESPONSE_LABEL[correctChoice]}.`
      : `Wrong pick. ${itemFact} You tapped ${RESPONSE_LABEL[tappedChoice ?? correctChoice]}. Correct was ${RESPONSE_LABEL[correctChoice]}.`;

  return (
    <View
      testID={testId(GAME_ID, "verdict")}
      style={[
        styles.banner,
        {
          backgroundColor: theme[`${verdict.kind}Soft`],
          borderColor: theme[verdict.kind],
        },
      ]}
      accessible
      accessibilityRole="text"
      accessibilityLiveRegion="polite"
      accessibilityLabel={spoken}>
      <View style={styles.headerRow}>
        <View
          testID={testId(GAME_ID, "verdict-badge")}
          style={[styles.badge, { backgroundColor: theme[verdict.kind] }]}
          importantForAccessibility="no-hide-descendants">
          <AppIcon name={verdict.icon} color={theme[`${verdict.kind}On`]} size={12} />
        </View>
        <ThemedText
          type="bodyLarge"
          themeColor={verdict.kind}
          testID={testId(GAME_ID, verdict.testID)}>
          {verdict.word}
        </ThemedText>
        <View style={styles.promptGroup}>
          <ThemedText
            type="numeral"
            style={{ color: glyph.color }}
            testID={testId(GAME_ID, "verdict-prompt")}
            allowFontScaling={false}>
            {glyph.glyph}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {wasSignal ? "was a signal" : "was not a signal"}
          </ThemedText>
        </View>
      </View>
      <View style={styles.optionRow}>
        <OptionChip choice="go" role={roleFor("go")} />
        <OptionChip choice="signal" role={roleFor("signal")} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Radii.large,
    borderWidth: 3,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
  },
  badge: {
    minWidth: Spacing.four,
    height: Spacing.four,
    paddingHorizontal: Spacing.one,
    borderRadius: Radii.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  promptGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.one,
    marginLeft: "auto",
  },
  optionRow: {
    flexDirection: "row",
    justifyContent: "center",
    gap: Spacing.three,
  },
  option: {
    minWidth: 96,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    borderRadius: Radii.medium,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.one,
  },
  optionBadge: {
    width: Spacing.four,
    height: Spacing.four,
    borderRadius: Radii.pill,
    alignItems: "center",
    justifyContent: "center",
  },
});
