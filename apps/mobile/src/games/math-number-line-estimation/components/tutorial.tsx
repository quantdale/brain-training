/**
 * Tutorial — interactive first-play tutorial for Number Line Estimation.
 *
 * Three steps: a short explanation, an untimed interactive placement practice
 * on `[0, 10]` (target `7`) where the player drags/taps/steps the ruler and
 * submits an estimate (misses prompt a retry), and a completion screen.
 * Completion marks the tutorial done via the tutorial lifecycle; a dev-only
 * skip button (rendered by the parent only in dev builds) uses the QA skip
 * path.
 */
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { TutorialFrame } from '@/components/game-ui';
import { Spacing } from '@/constants/theme';

import { testId } from '@/sdk';
import { GAME_ID } from '../types';
import { GameButton } from './button';
import { NumberLine } from './number-line';

type TutorialStep = 'intro' | 'practice' | 'done';

/** Deterministic untimed practice round: place 7 on [0, 10] within ±2. */
export const TUTORIAL_PRACTICE_MIN = 0;
export const TUTORIAL_PRACTICE_MAX = 10;
export const TUTORIAL_PRACTICE_TARGET = 7;
export const TUTORIAL_PRACTICE_TOLERANCE = 2;

export interface TutorialProps {
  onComplete: () => void;
  /** Dev-only QA skip; the parent passes it only when `isDevBuild()`. */
  onSkip?: () => void;
  /** Optional fixed width for deterministic tests. */
  numberLineWidth?: number;
}

export function Tutorial({ onComplete, onSkip, numberLineWidth }: TutorialProps) {
  const [step, setStep] = useState<TutorialStep>('intro');
  const [attempt, setAttempt] = useState(0);
  const [lastEstimate, setLastEstimate] = useState<number | null>(null);

  const handlePracticeEstimate = (value: number) => {
    setLastEstimate(value);
    if (Math.abs(value - TUTORIAL_PRACTICE_TARGET) <= TUTORIAL_PRACTICE_TOLERANCE) {
      setStep('done');
    } else {
      setAttempt((prev) => prev + 1);
    }
  };

  return (
    <TutorialFrame gameId={GAME_ID}>
      {step === 'intro' ? (
        <View style={styles.body} key="intro">
          <ThemedText type="headline">How to play</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Each round shows a target number and a line with labeled endpoints.
            Tap or drag the ruler, or use the coarse and fine step buttons, then
            submit your estimate. Closer estimates score more.
          </ThemedText>
          <GameButton
            testID={testId(GAME_ID, 'tutorial-next')}
            label="Try a practice"
            onPress={() => setStep('practice')}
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

      {step === 'practice' ? (
        <View style={styles.body} key="practice">
          <ThemedText type="headline">Practice</ThemedText>
          <ThemedText
            type="small"
            themeColor="textSecondary"
            testID={testId(GAME_ID, 'tutorial-practice-status')}>
            {lastEstimate === null
              ? `Place ${TUTORIAL_PRACTICE_TARGET} on the line from ${TUTORIAL_PRACTICE_MIN} to ${TUTORIAL_PRACTICE_MAX}, then submit.`
              : `You placed ${lastEstimate} — try again closer to ${TUTORIAL_PRACTICE_TARGET}.`}
          </ThemedText>
          <NumberLine
            key={attempt}
            lineMin={TUTORIAL_PRACTICE_MIN}
            lineMax={TUTORIAL_PRACTICE_MAX}
            target={TUTORIAL_PRACTICE_TARGET}
            onEstimate={handlePracticeEstimate}
            width={numberLineWidth}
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

      {step === 'done' ? (
        <View style={styles.body} key="done">
          <ThemedText type="headline">You’ve got it</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {lastEstimate !== null
              ? `Nice estimate (${lastEstimate} for ${TUTORIAL_PRACTICE_TARGET})! `
              : ''}
            Ranges grow, tick marks disappear on Hard and Expert, and the
            tolerance tightens as you climb difficulty.
          </ThemedText>
          <GameButton
            testID={testId(GAME_ID, 'tutorial-done')}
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
});
