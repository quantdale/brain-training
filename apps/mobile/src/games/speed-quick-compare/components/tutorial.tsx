/**
 * Tutorial — first-play interactive tutorial for the Quick Compare game.
 *
 * Three steps: a concise intro, two live practice duels using the real
 * `<Comparison>` split-card board (one larger-side tap and one `=` tie tap),
 * and a completion screen. Completion marks the tutorial done via the tutorial
 * lifecycle; a dev-only skip button (rendered by the parent only in dev
 * builds) uses the QA skip path.
 */
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { TutorialFrame } from '@/components/game-ui';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { testId } from '@/sdk';

import { GAME_ID } from '../types';
import type { QuickCompareRound } from '../types';
import { GameButton } from './button';
import { Comparison } from './comparison';

type TutorialStep = 'intro' | 'practice' | 'done';

const PRACTICE_ROUNDS: readonly {
  readonly round: QuickCompareRound;
  readonly hint: string;
}[] = [
  {
    round: {
      promptType: 'magnitude',
      question: 'Tap the larger number',
      optionLabels: ['Left', 'Right'],
      hasTieOption: false,
      correctIndex: 1,
      left: { kind: 'single', numbers: [8], display: '8' },
      right: { kind: 'single', numbers: [14], display: '14' },
    },
    hint: '14 is larger than 8 — tap the right card.',
  },
  {
    round: {
      promptType: 'same-different',
      question: 'Tap the larger side, or =',
      optionLabels: ['Left', 'Right', '='],
      hasTieOption: true,
      correctIndex: 2,
      left: { kind: 'single', numbers: [9], display: '9' },
      right: { kind: 'single', numbers: [9], display: '9' },
    },
    hint: 'Both sides equal 9 — tap the center = pill.',
  },
];

export interface TutorialProps {
  onComplete: () => void;
  /** Dev-only QA skip; the parent passes it only when `isDevBuild()`. */
  onSkip?: () => void;
}

export function Tutorial({ onComplete, onSkip }: TutorialProps) {
  const [step, setStep] = useState<TutorialStep>('intro');
  const [practiceIndex, setPracticeIndex] = useState(0);
  const [wrongIndex, setWrongIndex] = useState<number | null>(null);

  const currentPractice = PRACTICE_ROUNDS[practiceIndex];

  const handlePracticeSelect = (index: number) => {
    if (index === currentPractice.round.correctIndex) {
      setWrongIndex(null);
      const next = practiceIndex + 1;
      if (next >= PRACTICE_ROUNDS.length) {
        setStep('done');
      } else {
        setPracticeIndex(next);
      }
    } else {
      setWrongIndex(index);
    }
  };

  return (
    <TutorialFrame gameId={GAME_ID}>
      {step === 'intro' ? (
        <View style={styles.body} key="intro">
          <ThemedText type="headline">How to play</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Tap the larger card directly — or tap = when both sides match.
            Fast, accurate taps score higher; rounds advance automatically.
          </ThemedText>
          <GameButton
            testID={testId(GAME_ID, 'tutorial-next')}
            label="Try a practice round"
            onPress={() => {
              setPracticeIndex(0);
              setWrongIndex(null);
              setStep('practice');
            }}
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
        <View style={styles.body} key={`practice-${practiceIndex}`}>
          <ThemedText type="small" themeColor="textSecondary" testID={testId(GAME_ID, 'tutorial-practice-step')}>
            Practice {practiceIndex + 1} of {PRACTICE_ROUNDS.length}
          </ThemedText>
          <Comparison
            round={currentPractice.round}
            selectedIndex={wrongIndex}
            lastVerdict={wrongIndex !== null ? 'incorrect' : null}
            disabled={false}
            onSelect={handlePracticeSelect}
            testID={testId(GAME_ID, 'tutorial-comparison')}
          />
          {wrongIndex !== null ? (
            <ThemedText
              type="small"
              themeColor="warningText"
              testID={testId(GAME_ID, 'tutorial-hint')}>
              {currentPractice.hint}
            </ThemedText>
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
      ) : null}

      {step === 'done' ? (
        <View style={styles.body} key="done">
          <ThemedText type="headline">Ready to duel</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Decide fast and accurately. Higher tiers bring tighter gaps and
            summed pairs.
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
