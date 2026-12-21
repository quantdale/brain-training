/**
 * Tutorial — first-play interactive tutorial for the Mental Rotation game (canary C migration).
 *
 * Mechanics stay here; the card shell is the shared `TutorialFrame` and all
 * generic buttons are the shared `GameButton`. Per-game `BlockShape` boards stay local.
 */
import { useCallback, useRef, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';

import { createRng, testId } from '@/sdk';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { GameButton, TutorialFrame } from '@/components/game-ui';

import { generateRound } from '../generator';
import type { RotationRound } from '../generator';
import { GAME_ID } from '../types';
import type { RoundKind, SpatialDifficultyParams } from '../types';
import { BlockShape, responsiveShapeCanvasSize } from './block-shape';

/** Deterministic demo seed so the tutorial board is identical on every device. */
export const TUTORIAL_DEMO_SEED = 'spatial-tutorial-demo-v1';

/** Demo rounds mirror a hard-level round (no timer in the tutorial). */
const DEMO_PARAMS: SpatialDifficultyParams = {
  blocks: 4,
  angleMask: 14,
  timeBudgetMs: 16_000,
  rounds: 1,
};

const DEMO_ATTEMPTS = 10;

type TutorialStep = 'intro' | 'demo' | 'done';

/** Deterministic demo round of the wanted kind (bounded re-draws). Exported for tests. */
export function buildDemoRound(seed: string, salt: string, wantedKind: RoundKind): RotationRound {
  for (let attempt = 0; attempt < DEMO_ATTEMPTS; attempt += 1) {
    const round = generateRound({
      rng: createRng(seed).fork(`demo:${salt}:attempt:${attempt}`),
      roundIndex: 0,
      params: DEMO_PARAMS,
      prevTarget: null,
    });
    if (round.kind === wantedKind) return round;
  }
  return generateRound({
    rng: createRng(seed).fork(`demo:${salt}:final`),
    roundIndex: 0,
    params: DEMO_PARAMS,
    prevTarget: null,
  });
}

export interface TutorialProps {
  onComplete: () => void;
  /** Dev-only QA skip; the parent passes it only when `isDevBuild()`. */
  onSkip?: () => void;
}

export function Tutorial({ onComplete, onSkip }: TutorialProps) {
  const [nav, setNav] = useState<{ step: TutorialStep; demoIndex: number }>({
    step: 'intro',
    demoIndex: 0,
  });
  const [attempt, setAttempt] = useState(0);
  const [rounds] = useState<readonly RotationRound[]>(() => [
    buildDemoRound(TUTORIAL_DEMO_SEED, 'same', 'same'),
    buildDemoRound(TUTORIAL_DEMO_SEED, 'different', 'different'),
  ]);
  const { step, demoIndex } = nav;
  const currentRound = rounds[demoIndex] ?? null;

  const handleDemoCorrect = useCallback(() => {
    setNav((prev) => {
      if (prev.step !== 'demo') return prev;
      const next = prev.demoIndex + 1;
      if (next >= rounds.length) {
        return { step: 'done', demoIndex: prev.demoIndex };
      }
      return { step: 'demo', demoIndex: next };
    });
  }, [rounds.length]);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable>
      {step === 'intro' ? (
        <View style={styles.body}>
          <ThemedText type="headline">How to play</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Compare the two shapes. If the candidate is the target rotated in your mind’s eye — every block and
            its color in the same arrangement — answer “Same”. If it is mirrored or has a block changed, answer
            “Different”. Answer before the timer runs out.
          </ThemedText>
          <GameButton
            testID={testId(GAME_ID, 'tutorial-next')}
            label="Try an example"
            onPress={() => setNav({ step: 'demo', demoIndex: 0 })}
          />
          {onSkip !== undefined ? (
            <GameButton
              testID={testId(GAME_ID, 'tutorial-skip')}
              label="Skip tutorial (QA)"
              variant="secondary"
              onPress={onSkip}
            />
          ) : null}
        </View>
      ) : null}

      {step === 'demo' && currentRound !== null ? (
        <DemoCard
          key={`${demoIndex}:${attempt}`}
          round={currentRound}
          roundNumber={demoIndex + 1}
          roundCount={rounds.length}
          onCorrect={handleDemoCorrect}
          onWrong={() => setAttempt((value) => value + 1)}
          onSkip={onSkip}
        />
      ) : null}

      {step === 'done' ? (
        <View style={styles.body}>
          <ThemedText type="headline">You’ve got it</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Rotations keep every block and color. Mirrored or altered shapes are different — and the shapes hide
            while the game is paused.
          </ThemedText>
          <GameButton testID={testId(GAME_ID, 'tutorial-done')} label="Got it" onPress={onComplete} />
        </View>
      ) : null}
    </TutorialFrame>
  );
}

interface DemoCardProps {
  round: RotationRound;
  roundNumber: number;
  roundCount: number;
  onCorrect: () => void;
  onWrong: () => void;
  onSkip?: () => void;
}

function DemoCard({ round, roundNumber, roundCount, onCorrect, onWrong, onSkip }: DemoCardProps) {
  const { width: windowWidth } = useWindowDimensions();
  const canvasSize = responsiveShapeCanvasSize(windowWidth, 96);
  const [wrongAnswer, setWrongAnswer] = useState<RoundKind | null>(null);
  // Synchronous lock prevents rapid double-taps before React commits from
  // firing `onCorrect()` twice and advancing past the end of `rounds` (PR-16).
  const answeredRef = useRef(false);

  const handleAnswer = (answer: RoundKind) => {
    if (answeredRef.current || wrongAnswer !== null) return;
    if (answer === round.kind) {
      answeredRef.current = true;
      onCorrect();
    } else {
      setWrongAnswer(answer);
    }
  };

  return (
    <View style={styles.body}>
      <ThemedText type="headline">
        Example {roundNumber} of {roundCount}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary" testID={testId(GAME_ID, 'tutorial-demo-status')}>
        Same = an exact rotated copy (colors move with the blocks).
      </ThemedText>
      <View style={styles.shapesRow}>
        <View style={styles.shapeSlot}>
          <ThemedText type="caption" themeColor="textSecondary">
            Target
          </ThemedText>
          <BlockShape blocks={round.target} kind="target" size={canvasSize} />
        </View>
        <View style={styles.shapeSlot}>
          <ThemedText type="caption" themeColor="textSecondary">
            Candidate
          </ThemedText>
          <BlockShape blocks={round.candidate} kind="candidate" size={canvasSize} />
        </View>
      </View>

      {wrongAnswer !== null ? (
        <ThemedText type="small" themeColor="warningText" testID={testId(GAME_ID, 'tutorial-wrong')}>
          {round.kind === 'same'
            ? 'Not quite — the candidate IS the target rotated. Compare block positions and colors.'
            : 'Not quite — the candidate is NOT a rotation (it is mirrored or has a changed block).'}
        </ThemedText>
      ) : null}

      <View style={styles.actions}>
        <GameButton
          testID={testId(GAME_ID, 'tutorial-same')}
          label="Same"
          style={styles.actionButton}
          onPress={() => handleAnswer('same')}
        />
        <GameButton
          testID={testId(GAME_ID, 'tutorial-different')}
          label="Different"
          variant="secondary"
          style={styles.actionButton}
          onPress={() => handleAnswer('different')}
        />
      </View>
      {wrongAnswer !== null ? (
        <GameButton
          testID={testId(GAME_ID, 'tutorial-try-again')}
          label="Try again"
          variant="secondary"
          onPress={onWrong}
        />
      ) : null}
      {onSkip !== undefined ? (
        <GameButton
          testID={testId(GAME_ID, 'tutorial-skip')}
          label="Skip tutorial (QA)"
          variant="secondary"
          onPress={onSkip}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: Spacing.twoHalf },
  shapesRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'flex-start',
    gap: Spacing.two,
  },
  shapeSlot: { flex: 1, alignItems: 'center', gap: Spacing.oneHalf },
  actions: { flexDirection: 'row', gap: Spacing.two },
  actionButton: { flex: 1 },
});
