/**
 * Tutorial — first-play interactive tutorial for the Rule Grid game.
 *
 * Three steps: a short explanation of the Latin-square rule, an interactive
 * 3×3 practice where the player deduces and taps the missing center symbol
 * using row/column crosshairs, and a completion screen.
 */
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { createRng, testId } from '@/sdk';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { GameButton, TutorialFrame } from '@/components/game-ui';

import { generateSquare } from '../generator';
import { GAME_ID } from '../types';
import { Grid } from './grid';

/** Deterministic demo seed so the tutorial board is identical on every device. */
export const TUTORIAL_DEMO_SEED = 'rule-grid-tutorial-demo-v1';
const DEMO_SIZE = 3;

type TutorialStep = 'intro' | 'demo' | 'done';

export interface TutorialProps {
  onComplete: () => void;
  /** Dev-only QA skip; the parent passes it only when `isDevBuild()`. */
  onSkip?: () => void;
}

export function Tutorial({ onComplete, onSkip }: TutorialProps) {
  const [step, setStep] = useState<TutorialStep>('intro');
  const [solved, setSolved] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const demo = useMemo(() => {
    const square = generateSquare(DEMO_SIZE, createRng(TUTORIAL_DEMO_SEED));
    const blankIndex = 4; // center cell
    const blankRow = Math.floor(blankIndex / DEMO_SIZE);
    const blankCol = blankIndex % DEMO_SIZE;
    const answer = square[blankRow][blankCol];
    const rowValues = square[blankRow]
      .filter((_, column) => column !== blankCol)
      .map((value) => value + 1);
    const columnValues = square
      .filter((_, row) => row !== blankRow)
      .map((row) => row[blankCol] + 1);
    return { square, blankIndex, answer, rowValues, columnValues };
  }, []);

  const handlePracticePick = (value: number) => {
    if (solved) return;
    if (value === demo.answer) {
      setSolved(true);
      setFeedback(null);
    } else {
      setFeedback('That symbol is already in the highlighted row or column.');
    }
  };

  return (
    <TutorialFrame gameId={GAME_ID}>
      {step === 'intro' ? (
        <View style={styles.body}>
          <ThemedText type="headline">How to play</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Every row and every column contains each symbol exactly once. Use the
            highlighted crosshairs and optional pencil notes to deduce the only
            symbol that fits the asked cell.
          </ThemedText>
          <GameButton
            testID={testId(GAME_ID, 'tutorial-next')}
            label="Try an example"
            onPress={() => setStep('demo')}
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

      {step === 'demo' ? (
        <View style={styles.body}>
          <ThemedText type="headline">Practice</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            The center cell&apos;s row already has {demo.rowValues.join(' and ')}, and its
            column already has {demo.columnValues.join(' and ')}. Pick the missing symbol:
          </ThemedText>
          <Grid
            size={DEMO_SIZE}
            square={demo.square}
            blankIndex={demo.blankIndex}
            targetValue={solved ? demo.answer : undefined}
            renderSymbol={(value) => String(value + 1)}
            testIdCell={(index) => testId(GAME_ID, 'tutorial-cell', String(index))}
          />
          <View style={styles.optionRow}>
            {[0, 1, 2].map((val) => (
              <GameButton
                key={val}
                small
                variant={solved && val === demo.answer ? 'primary' : 'secondary'}
                testID={testId(GAME_ID, 'tutorial-option', String(val))}
                label={String(val + 1)}
                disabled={solved}
                onPress={() => handlePracticePick(val)}
              />
            ))}
          </View>
          {feedback !== null ? (
            <ThemedText
              type="small"
              themeColor="dangerText"
              testID={testId(GAME_ID, 'tutorial-feedback')}>
              {feedback}
            </ThemedText>
          ) : null}
          {solved ? (
            <ThemedText
              type="smallBold"
              themeColor="successText"
              testID={testId(GAME_ID, 'tutorial-solved')}>
              Correct! The missing symbol is {demo.answer + 1}.
            </ThemedText>
          ) : null}
          <GameButton
            testID={testId(GAME_ID, 'tutorial-next')}
            label={solved ? 'Continue' : 'Got it'}
            onPress={() => setStep('done')}
          />
        </View>
      ) : null}

      {step === 'done' ? (
        <View style={styles.body}>
          <ThemedText type="headline">You&apos;ve got it</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Ready to play for real — answer correctly before time runs out to earn points!
          </ThemedText>
          <GameButton
            testID={testId(GAME_ID, 'tutorial-done')}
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
  optionRow: {
    flexDirection: 'row',
    gap: Spacing.two,
    justifyContent: 'center',
  },
});
