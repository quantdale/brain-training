import { memo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { testId } from "@/sdk";
import { AppIcon } from "@/components/ui/app-icon";
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from "@/hooks/use-theme";

import { responseById, stimulusById } from "../pairs";
import { GAME_ID } from "../types";
import type { PairRecallRound } from "../types";
import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { StimulusToken } from "./stimulus-token";

export interface CueVerdict {
  readonly responseId: number;
  readonly correctResponseId: number;
  readonly correct: boolean;
}

export type OptionVerdict = "correct" | "wrong" | null;

export interface CuePanelProps {
  round: PairRecallRound;
  cueIndex: number;
  disabled?: boolean;
  onRespond?: (responseId: number) => void;
  verdict?: CueVerdict | null;
  cueTestIDKey?: string;
  paletteTestIDKey?: string;
  optionTestIDKey?: string;
}

const ResponseOption = memo(function ResponseOption({
  responseId,
  disabled,
  onRespond,
  verdict,
  testIDKey,
}: {
  responseId: number;
  disabled: boolean;
  onRespond?: (responseId: number) => void;
  verdict: OptionVerdict;
  testIDKey: string;
}) {
  const theme = useTheme();
  const response = responseById(responseId);
  const backgroundColor =
    verdict === "correct"
      ? theme.successSoft
      : verdict === "wrong"
        ? theme.dangerSoft
        : theme.surface;
  const borderColor =
    verdict === "correct"
      ? theme.success
      : verdict === "wrong"
        ? theme.danger
        : theme.border;
  const borderWidth = verdict !== null ? 3 : 1.5;
  const verdictIcon =
    verdict === "correct" ? "check" : verdict === "wrong" ? "close" : null;
  const verdictFill =
    verdict === "correct"
      ? theme.success
      : verdict === "wrong"
        ? theme.danger
        : null;
  const verdictOn =
    verdict === "correct"
      ? theme.successOn
      : verdict === "wrong"
        ? theme.dangerOn
        : null;
  const accessibilityLabel =
    verdict === "correct"
      ? `Correct: ${response.label}`
      : verdict === "wrong"
        ? `Wrong pick: ${response.label}`
        : response.label;

  return (
    <Pressable
      testID={testId(GAME_ID, testIDKey, String(responseId))}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onRespond ? () => onRespond(responseId) : undefined}
      style={({ pressed }) => [
        styles.option,
        { backgroundColor, borderColor, borderWidth },
        pressed && styles.pressed,
      ]}
    >
      <Text style={[styles.letter, { color: theme.text }]} allowFontScaling={false}>
        {response.glyph}
      </Text>
      {verdictIcon !== null && verdictFill !== null && verdictOn !== null ? (
        <View
          testID={testId(GAME_ID, `${testIDKey}-verdict`, String(responseId))}
          style={[styles.verdict, { backgroundColor: verdictFill }]}
          importantForAccessibility="no-hide-descendants"
        >
          <AppIcon name={verdictIcon} color={verdictOn} size={12} />
        </View>
      ) : null}
    </Pressable>
  );
});

function optionVerdictFor(
  verdict: CueVerdict | null | undefined,
  responseId: number,
): OptionVerdict {
  if (verdict === null || verdict === undefined) {
    return null;
  }
  if (responseId === verdict.responseId) {
    return verdict.correct ? "correct" : "wrong";
  }
  return !verdict.correct && responseId === verdict.correctResponseId
    ? "correct"
    : null;
}

export function CuePanel({
  round,
  cueIndex,
  disabled = false,
  onRespond,
  verdict = null,
  cueTestIDKey = "cue",
  paletteTestIDKey = "palette",
  optionTestIDKey = "response",
}: CuePanelProps) {
  const theme = useTheme();
  const pairIndex = round.cueOrder[cueIndex];
  const pair = round.pairs[pairIndex];
  const stimulus = stimulusById(pair.stimulusId);

  return (
    <View style={styles.panel}>
      <View
        style={[
          styles.cueCard,
          { backgroundColor: theme.stage, borderColor: theme.stageBorder },
        ]}
        testID={testId(GAME_ID, cueTestIDKey)}
        accessibilityLabel={`Which partner goes with ${stimulus.label}?`}
      >
        <StimulusToken stimulus={stimulus} size={40} showLabel layout="row" />
        <Text style={[styles.cueQuestion, { color: theme.textSecondary }]}>→ ?</Text>
      </View>
      <View style={styles.palette} testID={testId(GAME_ID, paletteTestIDKey)}>
        {round.responseOptions.map((responseId) => (
          <ResponseOption
            key={responseId}
            responseId={responseId}
            disabled={disabled}
            onRespond={onRespond}
            verdict={optionVerdictFor(verdict, responseId)}
            testIDKey={optionTestIDKey}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    gap: Spacing.three,
    alignItems: "center",
  },
  cueCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    borderRadius: Radii.large,
    borderWidth: 1.5,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
  },
  cueQuestion: {
    fontSize: 28,
  },
  palette: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.two,
    justifyContent: "center",
  },
  option: {
    minWidth: 56,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Radii.medium,
    borderWidth: 1.5,
    paddingVertical: Spacing.oneHalf,
    paddingHorizontal: Spacing.two,
  },
  pressed: {
    opacity: 0.8,
  },
  letter: {
    fontSize: 22,
    fontWeight: "700",
  },
  verdict: {
    position: "absolute",
    top: -Spacing.one,
    right: -Spacing.one,
    width: Spacing.four,
    height: Spacing.four,
    borderRadius: Radii.pill,
    alignItems: "center",
    justifyContent: "center",
  },
});
