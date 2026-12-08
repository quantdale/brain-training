/**
 * Tutorial — interactive 3-trial Ink vs Word practice for Color Stroop.
 *
 * Trial 1 (INK): incongruent word/ink — tap the INK color.
 * Trial 2 (INK): second incongruent ink trial to lock in inhibition.
 * Trial 3 (WORD): rule flip — tap the color the WORD says.
 */
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { testId, isDevBuild } from '@/sdk';
import { ThemedText } from '@/components/themed-text';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { GameButton, TutorialFrame } from '@/components/game-ui';

import { GAME_ID } from '../types';
import type { AnswerRule, StroopColor } from '../types';
import { AnswerButtons } from './answer-buttons';
import { StimulusDisplay } from './stimulus-display';

/** Fixed seed for the tutorial demo trial. */
export const TUTORIAL_DEMO_SEED = 'tutorial-demo';

interface PracticeTrial {
  readonly word: string;
  readonly inkColor: StroopColor;
  readonly rule: AnswerRule;
  readonly correctAnswer: StroopColor;
  readonly prompt: string;
  readonly wrongHint: string;
}

export const TUTORIAL_PRACTICE_TRIALS: readonly PracticeTrial[] = [
  {
    word: 'BLUE',
    inkColor: 'red',
    rule: 'ink',
    correctAnswer: 'red',
    prompt: 'Rule: INK — tap the color of the ink.',
    wrongHint: 'Not quite — ignore the word and tap the INK color (red).',
  },
  {
    word: 'GREEN',
    inkColor: 'yellow',
    rule: 'ink',
    correctAnswer: 'yellow',
    prompt: 'Rule: INK — tap the ink color again.',
    wrongHint: 'Tap the INK color (yellow), not the word.',
  },
  {
    word: 'GREEN',
    inkColor: 'blue',
    rule: 'word',
    correctAnswer: 'green',
    prompt: 'RULE CHANGE! Rule: WORD — now tap what the word says.',
    wrongHint: 'The rule flipped to WORD — tap green.',
  },
];

interface TutorialProps {
  onComplete: () => void;
  onSkip?: () => void;
}

export function Tutorial({ onComplete, onSkip }: TutorialProps) {
  const [trialIndex, setTrialIndex] = useState(0);
  const [wrongAttempt, setWrongAttempt] = useState(false);
  const theme = useTheme();

  const isDone = trialIndex >= TUTORIAL_PRACTICE_TRIALS.length;
  const trial = !isDone ? TUTORIAL_PRACTICE_TRIALS[trialIndex] : null;

  const handleAnswer = (color: StroopColor) => {
    if (!trial) return;
    if (color === trial.correctAnswer) {
      setWrongAttempt(false);
      setTrialIndex((prev) => prev + 1);
    } else {
      setWrongAttempt(true);
    }
  };

  return (
    <TutorialFrame gameId={GAME_ID}>
      {isDone ? (
        <View style={styles.content} testID={testId(GAME_ID, 'tutorial-complete')}>
          <ThemedText type="headline" style={styles.title}>
            You&apos;re ready
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary" style={styles.body}>
            Track the active rule (INK or WORD) as it flips during the session.
          </ThemedText>
          <GameButton
            testID={testId(GAME_ID, 'tutorial-done')}
            label="Got it!"
            onPress={onComplete}
          />
        </View>
      ) : trial ? (
        <View style={styles.content}>
          <ThemedText type="caption" themeColor="textSecondary" testID={testId(GAME_ID, 'tutorial-step')}>
            Practice {trialIndex + 1}/{TUTORIAL_PRACTICE_TRIALS.length}
          </ThemedText>
          <View
            style={[
              styles.ruleBadge,
              {
                backgroundColor: trial.rule === 'word' ? theme.warningSoft : theme.accentSoft,
                borderColor: trial.rule === 'word' ? theme.warning : theme.border,
              },
            ]}
            testID={testId(GAME_ID, 'tutorial-rule')}>
            <ThemedText
              type="smallBold"
              themeColor={trial.rule === 'word' ? 'warningText' : 'text'}>
              {trial.rule === 'ink' ? 'Rule: INK COLOR' : 'RULE CHANGE: WORD'}
            </ThemedText>
          </View>
          <ThemedText
            type="small"
            themeColor={wrongAttempt ? 'dangerText' : 'textSecondary'}
            style={styles.body}
            testID={testId(GAME_ID, 'tutorial-prompt')}>
            {wrongAttempt ? trial.wrongHint : trial.prompt}
          </ThemedText>
          <StimulusDisplay
            word={trial.word}
            inkColor={trial.inkColor}
            testID={testId(GAME_ID, 'tutorial-stimulus')}
          />
          <AnswerButtons
            onPress={handleAnswer}
            testID={testId(GAME_ID, 'tutorial-answers')}
          />
          {isDevBuild() && onSkip ? (
            <GameButton
              testID={testId(GAME_ID, 'tutorial-skip')}
              label="Skip (QA)"
              variant="secondary"
              onPress={onSkip}
            />
          ) : null}
        </View>
      ) : null}
    </TutorialFrame>
  );
}

const styles = StyleSheet.create({
  content: {
    width: '100%',
    maxWidth: 400,
    gap: Spacing.two,
    alignItems: 'center',
  },
  title: {
    textAlign: 'center',
  },
  body: {
    textAlign: 'center',
  },
  ruleBadge: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    borderRadius: Radii.pill,
    borderWidth: 1,
  },
});
