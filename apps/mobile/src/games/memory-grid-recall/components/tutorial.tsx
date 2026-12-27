import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View, type GestureResponderEvent } from "react-native";

import { createRng, systemClock, testId, type Clock } from "@/sdk";
import { ThemedText } from "@/components/themed-text";
import { GameButton, TutorialFrame } from "@/components/game-ui";
import { Spacing } from "@/constants/theme";

import { generateTargetCells } from "../generator";
import { GAME_ID } from "../types";
import { Board } from "./board";
import type { CellVisualState } from "./cell";

export const TUTORIAL_DEMO_SEED = "memory-grid-recall-tutorial-demo-v1";
const DEMO_GRID_SIZE = 9;
const DEMO_TARGET_COUNT = 2;
const DEMO_STUDY_MS = 1500;

type TutorialStep = "intro" | "demo" | "done";

export interface TutorialProps {
  clock?: Clock;
  onComplete: () => void;
  onSkip?: () => void;
}

export function Tutorial({ onComplete, onSkip, clock = systemClock }: TutorialProps) {
  const [step, setStep] = useState<TutorialStep>("intro");

  return (
    <TutorialFrame gameId={GAME_ID}>
      {step === "intro" ? (
        <View style={styles.body}>
          <ThemedText type="headline">How to play</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            A pattern of cells lights up — study it. When it disappears, tap the
            same cells to rebuild the pattern. Longer patterns appear as you
            improve.
          </ThemedText>
          <GameButton
            testID={testId(GAME_ID, "tutorial-next")}
            label="Try a demo"
            onPress={() => setStep("demo")}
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

      {step === "demo" ? (
        <DemoBoard clock={clock} onDone={() => setStep("done")} onSkip={onSkip} />
      ) : null}

      {step === "done" ? (
        <View style={styles.body}>
          <ThemedText type="headline">You’ve got it</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Ready to play for real — the board hides during pauses, so keep your
            phone close.
          </ThemedText>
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

interface DemoBoardProps {
  clock: Clock;
  onDone: () => void;
  onSkip?: () => void;
}

function DemoBoard({ onDone, onSkip, clock }: DemoBoardProps) {
  const targets = useMemo<readonly number[]>(
    () =>
      generateTargetCells({
        rng: createRng(TUTORIAL_DEMO_SEED),
        roundIndex: 0,
        gridSize: DEMO_GRID_SIZE,
        targetCount: DEMO_TARGET_COUNT,
        prevTargets: null,
      }),
    [],
  );
  const [studying, setStudying] = useState(true);
  const [selections, setSelections] = useState<number[]>([]);
  const deliveredPresses = useRef(new WeakSet<object>());
  const alive = useRef(false);
  useLayoutEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  useLayoutEffect(() => {
    if (!studying) {
      return;
    }
    const deadline = clock.now() + DEMO_STUDY_MS;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const expire = () => {
      if (cancelled) return;
      const remainingMs = deadline - clock.now();
      if (remainingMs > 0) timer = setTimeout(expire, remainingMs);
      else { cancelled = true; setStudying(false); }
    };
    timer = setTimeout(expire, DEMO_STUDY_MS);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [studying, clock]);

  const handleTap = (index: number, event?: GestureResponderEvent) => {
    if (studying || !alive.current) {
      return;
    }
    const nativePress = event?.nativeEvent;
    if (nativePress != null) {
      if (deliveredPresses.current.has(nativePress)) return;
      deliveredPresses.current.add(nativePress);
    }
    setSelections((prev) =>
      prev.includes(index) ? prev.filter((c) => c !== index) : [...prev, index],
    );
  };

  const targetSet = new Set(targets);
  const allCorrect =
    selections.length === targets.length &&
    selections.every((c) => targetSet.has(c));
  const wrongSelected = selections.some((c) => !targetSet.has(c));

  const visualFor = (index: number): CellVisualState => {
    if (studying) {
      return targetSet.has(index) ? "target" : "idle";
    }
    if (targetSet.has(index) && selections.includes(index)) {
      return "found";
    }
    if (!targetSet.has(index) && selections.includes(index)) {
      return "extra";
    }
    return "idle";
  };

  return (
    <View style={styles.body}>
      <ThemedText type="headline">Demo</ThemedText>
      <ThemedText
        type="small"
        themeColor="textSecondary"
        testID={testId(GAME_ID, "tutorial-demo-status")}
      >
        {studying
          ? "Memorize the highlighted cells…"
          : allCorrect
            ? "Perfect!"
            : `Tap the ${DEMO_TARGET_COUNT} highlighted cells to rebuild the pattern`}
      </ThemedText>
      <Board
        gridSize={DEMO_GRID_SIZE}
        testID={testId(GAME_ID, "tutorial-grid")}
        visualFor={visualFor}
        disabled={studying}
        onPressCell={handleTap}
      />
      {!studying && allCorrect ? (
        <GameButton
          testID={testId(GAME_ID, "tutorial-demo-done")}
          label="That’s it"
          onPress={onDone}
        />
      ) : null}
      {!studying && wrongSelected ? (
        <GameButton
          testID={testId(GAME_ID, "tutorial-demo-retry")}
          label="Clear and retry"
          variant="secondary"
          onPress={() => setSelections([])}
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
  );
}

const styles = StyleSheet.create({
  body: {
    gap: Spacing.three,
  },
});
