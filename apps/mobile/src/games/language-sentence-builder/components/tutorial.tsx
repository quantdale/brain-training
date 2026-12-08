/**
 * Tutorial — first-play interactive tutorial for the Sentence Builder game.
 *
 * Steps: intro → demo (tap words in correct order on a short example) → done.
 * The demo is deterministic and resets on replay via key remounting.
 */
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { createRng, testId } from '@/sdk';
import { ThemedText } from '@/components/themed-text';
import { MinTouchTarget } from '@/components/a11y/touch-target';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { GameButton, TutorialFrame } from '@/components/game-ui';

import { generateRound } from '../generator';
import { SENTENCE_BANK } from '../content/sentence-bank';
import { computeRoundScoreForOrders } from '../scoring';
import { GAME_ID } from '../types';
import { WordChips } from './word-grid';

/** Deterministic demo seed so the tutorial is identical on every device. */
export const TUTORIAL_DEMO_SEED = 'sentence-builder-tutorial-demo-v1';

type TutorialStep = 'intro' | 'demo' | 'done';

export interface TutorialProps {
  onComplete: () => void;
  onSkip?: () => void;
}

export function Tutorial({ onComplete, onSkip }: TutorialProps) {
  const [step, setStep] = useState<TutorialStep>('intro');

  return (
    <TutorialFrame gameId={GAME_ID}>
      {step === 'intro' ? (
        <View style={styles.body}>
          <ThemedText type="headline">How to play</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Tap scrambled words to place them onto the sentence rail. Tap any placed word or Undo
            to adjust the order anytime before time runs out.
          </ThemedText>
          <GameButton
            testID={testId(GAME_ID, 'tutorial-next')}
            label="Try a demo"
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
        <DemoRound
          onDone={() => setStep('done')}
          onSkip={onSkip}
        />
      ) : null}

      {step === 'done' ? (
        <View style={styles.body}>
          <ThemedText type="headline">You&apos;ve got it</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            The timer pauses when you pause the game, so take your time.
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

interface DemoRoundProps {
  onDone: () => void;
  onSkip?: () => void;
}

/** One demo round: a short scrambled sentence with tap-to-place and tap-to-return. */
function DemoRound({ onDone, onSkip }: DemoRoundProps) {
  const theme = useTheme();
  const demoSentence = useMemo(() => {
    const rng = createRng(TUTORIAL_DEMO_SEED);
    return generateRound({
      rng,
      roundIndex: 0,
      bank: SENTENCE_BANK,
      minWords: 4,
      maxWords: 6,
      prevCategory: null,
      usedCategories: [],
    });
  }, []);

  const { scrambled } = demoSentence;
  const [taps, setTaps] = useState<readonly number[]>([]);
  const completed = taps.length >= scrambled.original.length;
  const playerOrder = taps.map((idx) => scrambled.scrambled[idx]);
  const allCorrect =
    completed && computeRoundScoreForOrders(scrambled.acceptedOrders, playerOrder).passed;

  const handleTapWord = (scrambledIndex: number) => {
    if (allCorrect) return;
    setTaps((prev) => (prev.includes(scrambledIndex) ? prev : [...prev, scrambledIndex]));
  };

  const handleUnplace = (railIndex: number) => {
    if (allCorrect) return;
    setTaps((prev) => [...prev.slice(0, railIndex), ...prev.slice(railIndex + 1)]);
  };

  return (
    <View style={styles.body}>
      <ThemedText type="headline">Demo</ThemedText>
      <ThemedText type="small" themeColor="textSecondary" testID={testId(GAME_ID, 'tutorial-demo-status')}>
        {allCorrect
          ? 'Perfect!'
          : completed
            ? 'Tap any placed word to adjust the order.'
            : `Tap the words in the correct order (${scrambled.original.length - taps.length} left)`}
      </ThemedText>
      <View
        style={[styles.rail, { borderColor: theme.border, backgroundColor: theme.surface }]}
        testID={testId(GAME_ID, 'tutorial-rail')}>
        {playerOrder.length === 0 ? (
          <ThemedText type="small" themeColor="textSecondary">
            Your sentence appears here…
          </ThemedText>
        ) : (
          playerOrder.map((word, i) => (
            <Pressable
              key={`${word}-${i}`}
              testID={testId(GAME_ID, 'tutorial-placed', String(i))}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${word}`}
              onPress={() => handleUnplace(i)}
              style={[
                styles.railChip,
                { backgroundColor: theme.languageSoft, borderColor: theme.language },
              ]}>
              <ThemedText type="smallBold" style={{ color: theme.language }}>
                {word}
              </ThemedText>
            </Pressable>
          ))
        )}
      </View>
      <WordChips
        words={scrambled.scrambled}
        tappedIndices={taps}
        disabled={allCorrect}
        testIDScope="tutorial-grid"
        onTapWord={handleTapWord}
      />
      <GameButton
        testID={testId(GAME_ID, 'tutorial-demo-next')}
        label={allCorrect ? 'Got it' : 'Try the game'}
        onPress={onDone}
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
  );
}

const styles = StyleSheet.create({
  body: {
    gap: Spacing.three,
  },
  rail: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.oneHalf,
    padding: Spacing.two,
    borderRadius: Radii.medium,
    borderWidth: 1.5,
    minHeight: 48,
    alignItems: 'center',
  },
  railChip: {
    ...MinTouchTarget,
    borderRadius: Radii.pill,
    borderWidth: 1.5,
    paddingVertical: Spacing.one,
    paddingHorizontal: Spacing.twoHalf,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
