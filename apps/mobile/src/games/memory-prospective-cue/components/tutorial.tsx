/**
 * Tutorial — interactive 4-item practice stream tutorial for Cue Keeper.
 *
 * Three steps:
 *  1. `intro`: concise rules overview + "Practice stream" CTA.
 *  2. `briefing`: memorize one signal (`★` orange star) with no on-screen
 *     reminder once the stream starts.
 *  3. `practice`: live 4-item stream (filler, signal, filler, signal) with
 *     instant coaching feedback on wrong taps and automatic advance on right
 *     taps, completing into "Start playing".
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

import { glyphById } from "../glyphs";
import { GAME_ID, type StreamItem } from "../types";
import { GlyphChip } from "./briefing-panel";
import { ResponseControls } from "./response-controls";

const PRACTICE_SIGNAL_ID = 3; // orange star

const PRACTICE_STREAM: readonly StreamItem[] = [
  { glyphId: 1, isSignal: false }, // blue square -> GO
  { glyphId: PRACTICE_SIGNAL_ID, isSignal: true }, // orange star -> SIGNAL
  { glyphId: 2, isSignal: false }, // green triangle -> GO
  { glyphId: PRACTICE_SIGNAL_ID, isSignal: true }, // orange star -> SIGNAL
];

type TutorialStep = "intro" | "briefing" | "practice" | "done";

export interface TutorialProps {
  onComplete: () => void;
  /** Dev-only QA skip; the parent passes it only when `isDevBuild()`. */
  onSkip?: () => void;
}

export function Tutorial({ onComplete, onSkip }: TutorialProps) {
  const theme = useTheme();
  const [step, setStep] = useState<TutorialStep>("intro");
  const [itemIndex, setItemIndex] = useState(0);
  const [feedback, setFeedback] = useState<{
    correct: boolean;
    message: string;
  } | null>(null);

  const currentItem = PRACTICE_STREAM[itemIndex] ?? null;
  const currentGlyph = currentItem ? glyphById(currentItem.glyphId) : null;

  const handlePracticeRespond = (response: "go" | "signal") => {
    if (currentItem === null) return;
    const expected: "go" | "signal" = currentItem.isSignal ? "signal" : "go";
    if (response === expected) {
      const nextIndex = itemIndex + 1;
      if (nextIndex >= PRACTICE_STREAM.length) {
        setFeedback({
          correct: true,
          message: "All 4 items nailed! You're ready for the real stream.",
        });
        setStep("done");
      } else {
        setItemIndex(nextIndex);
        setFeedback({
          correct: true,
          message:
            expected === "signal"
              ? "Signal caught!"
              : "Good — normal symbol cleared with GO.",
        });
      }
    } else {
      setFeedback({
        correct: false,
        message:
          expected === "signal"
            ? "That's your orange star signal — tap SIGNAL!"
            : "Not your signal — tap GO for normal symbols!",
      });
    }
  };

  return (
    <TutorialFrame gameId={GAME_ID} scrollable>
      {step === "intro" ? (
        <View style={styles.body}>
          <ThemedText type="headline">How to play</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Brief your signal symbols, then watch the stream. Tap GO for normal
            symbols and SIGNAL the moment one of your memorized signals appears.
          </ThemedText>
          <GameButton
            testID={testId(GAME_ID, "tutorial-next")}
            label="Practice stream"
            onPress={() => {
              setItemIndex(0);
              setFeedback(null);
              setStep("briefing");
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

      {step === "briefing" ? (
        <View style={styles.body}>
          <ThemedText type="headline">Memorize your signal</ThemedText>
          <ThemedText
            type="small"
            themeColor="textSecondary"
            testID={testId(GAME_ID, "tutorial-demo-status")}
          >
            Watch for this symbol in the 4-item practice stream — tap SIGNAL
            when it appears, and GO for everything else:
          </ThemedText>
          <View style={styles.chipRow}>
            <GlyphChip glyphId={PRACTICE_SIGNAL_ID} />
          </View>
          <GameButton
            testID={testId(GAME_ID, "tutorial-briefing-start")}
            label="Start 4-item stream"
            onPress={() => {
              setItemIndex(0);
              setFeedback(null);
              setStep("practice");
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

      {step === "practice" && currentGlyph !== null ? (
        <View style={styles.body}>
          <View style={styles.practiceHeader}>
            <ThemedText type="headline">Practice stream</ThemedText>
            <ThemedText
              type="smallBold"
              themeColor="textSecondary"
              testID={testId(GAME_ID, "tutorial-practice-progress")}
            >
              {itemIndex + 1}/{PRACTICE_STREAM.length}
            </ThemedText>
          </View>
          <View
            style={[
              styles.practiceCard,
              { backgroundColor: theme.stage, borderColor: theme.stageBorder },
            ]}
            testID={testId(GAME_ID, "tutorial-stream-item")}
            accessibilityLabel={currentGlyph.label}
          >
            <ThemedText
              type="title"
              style={{ color: currentGlyph.color, fontSize: 64 }}
              allowFontScaling={false}
            >
              {currentGlyph.glyph}
            </ThemedText>
          </View>
          {feedback !== null ? (
            <View
              testID={testId(GAME_ID, "tutorial-feedback")}
              style={[
                styles.feedbackBanner,
                {
                  backgroundColor: feedback.correct
                    ? theme.successSoft
                    : theme.warningSoft,
                  borderColor: feedback.correct ? theme.success : theme.warning,
                },
              ]}
            >
              <ThemedText
                type="smallBold"
                themeColor={
                  feedback.correct ? "successSoftText" : "warningSoftText"
                }
              >
                {feedback.message}
              </ThemedText>
            </View>
          ) : null}
          <ResponseControls onRespond={handlePracticeRespond} />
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
          <ThemedText type="small" themeColor="textSecondary">
            Between rounds new signals join and old ones retire — announced
            once, then never again.
          </ThemedText>
          <GameButton
            testID={testId(GAME_ID, "tutorial-done")}
            label="Start playing"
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
  chipRow: {
    flexDirection: "row",
  },
  practiceHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  practiceCard: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: 112,
    borderRadius: Radii.large,
    borderWidth: 1.5,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
  },
  feedbackBanner: {
    borderRadius: Radii.medium,
    borderWidth: 1.5,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
});
