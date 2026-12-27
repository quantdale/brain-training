import { StyleSheet, View } from "react-native";

import { testId } from "@/sdk";
import { ThemedText } from "@/components/themed-text";
import { Radii, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";

import { GAME_ID } from "../types";
import type { PairRecallRound } from "../types";
import { CuePanel } from "./cue-panel";
import type { CueVerdict } from "./cue-panel";

export interface CueFeedbackProps {
  round: PairRecallRound;
  cueIndex: number;
  responseId: number;
  correct: boolean;
}

export function CueFeedback({
  round,
  cueIndex,
  responseId,
  correct,
}: CueFeedbackProps) {
  const theme = useTheme();
  const pair = round.pairs[round.cueOrder[cueIndex]];
  const verdict: CueVerdict = {
    responseId,
    correctResponseId: pair.responseId,
    correct,
  };

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: theme.surfaceSunken, borderColor: theme.border },
      ]}
      testID={testId(GAME_ID, "cue-feedback")}
    >
      <ThemedText
        type="small"
        themeColor={correct ? "successText" : "dangerText"}
        testID={testId(GAME_ID, "cue-feedback-status")}
      >
        {correct ? "Previous answer: Correct" : "Previous answer: Wrong pick"}
      </ThemedText>
      <CuePanel
        round={round}
        cueIndex={cueIndex}
        disabled
        verdict={verdict}
        cueTestIDKey="feedback-cue"
        paletteTestIDKey="feedback-palette"
        optionTestIDKey="feedback-response"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.two,
    alignItems: "center",
    borderRadius: Radii.large,
    borderWidth: 1,
    padding: Spacing.two,
  },
});
