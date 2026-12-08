/**
 * Tutorial — interactive play-to-learn bind/re-bind tutorial for Pair Recall.
 *
 * Three steps:
 *  1. `intro`: concise rules overview + "Practice" CTA.
 *  2. `bind`: study two CVD-safe SVG pairs (Circle → K, Triangle → J) and tap
 *     Circle's partner (K) on an interactive CuePanel with instant feedback.
 *  3. `rebind`: the SAME shapes return with SWAPPED partners (Circle → J,
 *     Triangle → K); the player must recall Circle's NEW partner (J), teaching
 *     the proactive-interference re-binding twist hands-on.
 *
 * Dev-only QA skip (`onSkip`) bypasses immediately.
 */
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { testId } from "@/sdk";
import { ThemedText } from "@/components/themed-text";
import { GameButton, TutorialFrame } from "@/components/game-ui";
import { Radii, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";

import { GAME_ID } from "../types";
import type { PairRecallRound } from "../types";
import { CuePanel, type CueVerdict } from "./cue-panel";
import { PairBoard } from "./pair-board";

/** Round 1 (initial bind): Circle → K (6), Triangle → J (5). */
const BIND_ROUND: PairRecallRound = {
  pairs: [
    { stimulusId: 0, responseId: 6 },
    { stimulusId: 2, responseId: 5 },
  ],
  cueOrder: [0, 1],
  responseOptions: [6, 5],
};

/** Round 2 (re-bind twist): Circle → J (5), Triangle → K (6). */
const REBIND_ROUND: PairRecallRound = {
  pairs: [
    { stimulusId: 0, responseId: 5 },
    { stimulusId: 2, responseId: 6 },
  ],
  cueOrder: [0, 1],
  responseOptions: [6, 5],
};

type TutorialStep = "intro" | "bind" | "rebind" | "done";

export interface TutorialProps {
  onComplete: () => void;
  /** Dev-only QA skip; the parent passes it only when `isDevBuild()`. */
  onSkip?: () => void;
}

export function Tutorial({ onComplete, onSkip }: TutorialProps) {
  const theme = useTheme();
  const [step, setStep] = useState<TutorialStep>("intro");
  const [bindVerdict, setBindVerdict] = useState<CueVerdict | null>(null);
  const [rebindVerdict, setRebindVerdict] = useState<CueVerdict | null>(null);

  const handleBindRespond = (responseId: number) => {
    const correctResponseId = 6; // Circle → K
    setBindVerdict({
      responseId,
      correctResponseId,
      correct: responseId === correctResponseId,
    });
  };

  const handleRebindRespond = (responseId: number) => {
    const correctResponseId = 5; // Circle → J (re-bound!)
    setRebindVerdict({
      responseId,
      correctResponseId,
      correct: responseId === correctResponseId,
    });
  };

  return (
    <TutorialFrame gameId={GAME_ID} scrollable>
      {step === "intro" ? (
        <View style={styles.body}>
          <ThemedText type="headline">How to play</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Match each shape to its partner letter. In later rounds, shapes return
            with NEW partners — update your memory and ignore stale pairings.
          </ThemedText>
          <GameButton
            testID={testId(GAME_ID, "tutorial-next")}
            label="Practice binding"
            onPress={() => {
              setBindVerdict(null);
              setStep("bind");
            }}
          />
          {onSkip !== undefined ? (
            <GameButton
              testID={testId(GAME_ID, "tutorial-skip")}
              label="Skip tutorial (QA)"
              variant="secondary"
              onPress={onSkip}
            />
          ) : null}
        </View>
      ) : null}

      {step === "bind" ? (
        <View style={styles.body}>
          <ThemedText type="headline">Step 1: Bind the pair</ThemedText>
          <PairBoard round={BIND_ROUND} />
          <ThemedText
            type="small"
            themeColor="textSecondary"
            testID={testId(GAME_ID, "tutorial-demo-status")}
          >
            Tap Circle&apos;s partner letter:
          </ThemedText>
          <CuePanel
            round={BIND_ROUND}
            cueIndex={0}
            disabled={bindVerdict?.correct === true}
            onRespond={handleBindRespond}
            verdict={bindVerdict}
            cueTestIDKey="tutorial-cue"
            paletteTestIDKey="tutorial-palette"
            optionTestIDKey="tutorial-response"
          />
          {bindVerdict !== null ? (
            <View
              testID={testId(GAME_ID, "tutorial-feedback")}
              style={[
                styles.feedbackBanner,
                {
                  backgroundColor: bindVerdict.correct
                    ? theme.successSoft
                    : theme.warningSoft,
                  borderColor: bindVerdict.correct
                    ? theme.success
                    : theme.warning,
                },
              ]}
            >
              <ThemedText
                type="smallBold"
                themeColor={
                  bindVerdict.correct ? "successSoftText" : "warningSoftText"
                }
              >
                {bindVerdict.correct
                  ? "Locked in! Now watch what happens when pairs change."
                  : "Not quite — Circle is paired with K. Try tapping K."}
              </ThemedText>
            </View>
          ) : null}
          {bindVerdict?.correct ? (
            <GameButton
              testID={testId(GAME_ID, "tutorial-rebind-next")}
              label="Try re-binding"
              onPress={() => {
                setRebindVerdict(null);
                setStep("rebind");
              }}
            />
          ) : null}
          {onSkip !== undefined ? (
            <GameButton
              testID={testId(GAME_ID, "tutorial-skip")}
              label="Skip tutorial (QA)"
              variant="secondary"
              onPress={onSkip}
            />
          ) : null}
        </View>
      ) : null}

      {step === "rebind" ? (
        <View style={styles.body}>
          <ThemedText type="headline">Step 2: Re-bind the twist</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            The same shapes now have NEW partners:
          </ThemedText>
          <PairBoard round={REBIND_ROUND} />
          <ThemedText
            type="small"
            themeColor="textSecondary"
            testID={testId(GAME_ID, "tutorial-rebind-status")}
          >
            Tap Circle&apos;s NEW partner letter:
          </ThemedText>
          <CuePanel
            round={REBIND_ROUND}
            cueIndex={0}
            disabled={rebindVerdict?.correct === true}
            onRespond={handleRebindRespond}
            verdict={rebindVerdict}
            cueTestIDKey="tutorial-cue"
            paletteTestIDKey="tutorial-palette"
            optionTestIDKey="tutorial-response"
          />
          {rebindVerdict !== null ? (
            <View
              testID={testId(GAME_ID, "tutorial-feedback")}
              style={[
                styles.feedbackBanner,
                {
                  backgroundColor: rebindVerdict.correct
                    ? theme.successSoft
                    : theme.warningSoft,
                  borderColor: rebindVerdict.correct
                    ? theme.success
                    : theme.warning,
                },
              ]}
            >
              <ThemedText
                type="smallBold"
                themeColor={
                  rebindVerdict.correct ? "successSoftText" : "warningSoftText"
                }
              >
                {rebindVerdict.correct
                  ? "Sharp! You overrode the old pair with the new one."
                  : "That was the OLD partner! Circle is now paired with J — try J."}
              </ThemedText>
            </View>
          ) : null}
          {rebindVerdict?.correct ? (
            <GameButton
              testID={testId(GAME_ID, "tutorial-done")}
              label="Start playing"
              onPress={onComplete}
            />
          ) : null}
          {onSkip !== undefined ? (
            <GameButton
              testID={testId(GAME_ID, "tutorial-skip")}
              label="Skip tutorial (QA)"
              variant="secondary"
              onPress={onSkip}
            />
          ) : null}
        </View>
      ) : null}

      {step === "done" ? (
        <View style={styles.body}>
          <ThemedText type="headline">You&apos;ve got it</ThemedText>
          <GameButton
            testID={testId(GAME_ID, "tutorial-done")}
            label="Got it"
            onPress={onComplete}
          />
        </View>
      ) : null}
    </TutorialFrame>
  );
}

const styles = StyleSheet.create({
  body: {
    gap: Spacing.three,
  },
  feedbackBanner: {
    borderRadius: Radii.medium,
    borderWidth: 1.5,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
});
