/**
 * Tutorial — first-play interactive tutorial for the Word Scramble game.
 *
 * Three steps: a short explanation, a live demo round (the player must pick
 * the correct unscrambled word from the options), and a completion screen.
 * Completion marks the tutorial done via the tutorial lifecycle; a dev-only
 * skip button (rendered by the parent only in dev builds) uses the QA skip
 * path.
 *
 * The demo is remounted with a new `key` on every replay attempt, which
 * resets its internal state without any setState-in-effect cascades.
 *
 * Migrated to shared `TutorialFrame` + `GameButton` (campaign 006R);
 * mechanics stay local.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { GestureResponderEvent } from 'react-native';

import { createRng, testId } from '@/sdk';
import { ThemedText } from '@/components/themed-text';
import { GameButton, TutorialFrame } from '@/components/game-ui';
import { Spacing } from '@/constants/theme';

import { generateRound } from '../generator';
import { GAME_ID } from '../types';
import { LetterTiles } from './letter-tiles';
import { ScrambledDisplay } from './scrambled-display';

/** Deterministic demo seed so the tutorial round is identical on every device. */
export const TUTORIAL_DEMO_SEED = 'word-scramble-tutorial-demo-v1';

type TutorialStep = 'intro' | 'demo' | 'done';

export interface TutorialProps {
  onComplete: () => void;
  /** Dev-only QA skip; the parent passes it only when `isDevBuild()`. */
  onSkip?: () => void;
}

export function Tutorial({ onComplete, onSkip }: TutorialProps) {
  const [step, setStep] = useState<TutorialStep>('intro');
  const [attempt, setAttempt] = useState(0);

  // A tutorial owns its rendered step/attempt until it advances or closes.
  // Publish that boundary before React commits so queued native controls
  // cannot retry, complete or skip a later teaching cue.
  const ownerRef = useRef({
    step: 'intro' as TutorialStep | 'closed', attempt: 0, mounted: true,
  });
  const deliveredPresses = useRef(new WeakSet<object>());
  useEffect(() => {
    const owner = ownerRef.current;
    owner.mounted = true;
    return () => { owner.mounted = false; };
  }, []);
  const claimPress = useCallback((event?: GestureResponderEvent) => {
    const payload = event?.nativeEvent;
    if (payload == null) return true;
    if (deliveredPresses.current.has(payload)) return false;
    deliveredPresses.current.add(payload);
    return true;
  }, []);
  const isCurrentDemo = useCallback(() => {
    const owner = ownerRef.current;
    return owner.mounted && owner.step === 'demo' && owner.attempt === attempt;
  }, [attempt]);
  const handleDemoDone = () => {
    if (!isCurrentDemo()) return;
    ownerRef.current.step = 'done';
    setStep('done');
  };
  const handleRetry = (event?: GestureResponderEvent) => {
    if (!isCurrentDemo() || !claimPress(event)) return;
    ownerRef.current.attempt += 1;
    setAttempt(ownerRef.current.attempt);
  };
  const handleNext = (event?: GestureResponderEvent) => {
    const owner = ownerRef.current;
    if (!owner.mounted || owner.step !== 'intro' || !claimPress(event)) return;
    owner.step = 'demo';
    setStep('demo');
  };
  const handleComplete = (event?: GestureResponderEvent) => {
    const owner = ownerRef.current;
    if (!owner.mounted || owner.step !== 'done' || !claimPress(event)) return;
    owner.step = 'closed';
    onComplete();
  };
  const handleSkip = (event?: GestureResponderEvent) => {
    const owner = ownerRef.current;
    if (!owner.mounted || owner.step !== step || owner.attempt !== attempt ||
        !claimPress(event)) return;
    owner.step = 'closed';
    onSkip?.();
  };

  return (
    <TutorialFrame gameId={GAME_ID}>
      {step === 'intro' ? (
        <View style={styles.body}>
          <ThemedText type="headline">How to play</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            You&apos;ll see a scrambled word and a category hint. Tap letter tiles
            in order to build the word, tap a placed tile or Backspace to adjust,
            then submit. Longer words earn more points — take your time, rounds
            never expire.
          </ThemedText>
          <GameButton
            testID={testId(GAME_ID, 'tutorial-next')}
            label="Try a demo"
            onPress={handleNext}
          />
          {onSkip !== undefined ? (
            <GameButton
              testID={testId(GAME_ID, 'tutorial-skip')}
              label="Skip tutorial (QA)"
              variant="secondary"
              onPress={handleSkip}
            />
          ) : null}
        </View>
      ) : null}

      {step === 'demo' ? (
        <DemoRound
          key={attempt}
          attempt={attempt}
          onRetry={handleRetry}
          onDone={handleDemoDone}
          isCurrentDemo={isCurrentDemo}
          claimPress={claimPress}
          onSkip={onSkip === undefined ? undefined : handleSkip}
        />
      ) : null}

      {step === 'done' ? (
        <View style={styles.body}>
          <ThemedText type="headline">You&apos;ve got it</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Ready to play for real — arrange all letter tiles and submit when
            you&apos;re sure. The challenge is hidden while paused.
          </ThemedText>
          <GameButton
            testID={testId(GAME_ID, 'tutorial-done')}
            label="Got it"
            onPress={handleComplete}
          />
        </View>
      ) : null}
    </TutorialFrame>
  );
}

interface DemoRoundProps {
  attempt: number;
  onRetry: () => void;
  onDone: () => void;
  isCurrentDemo: () => boolean;
  claimPress: (event?: GestureResponderEvent) => boolean;
  onSkip?: () => void;
}

/** One demo run: draws a deterministic round and lets the player unscramble tiles. */
function DemoRound({ attempt, onRetry, onDone, onSkip, isCurrentDemo, claimPress }: DemoRoundProps) {
  const [round] = useState(() =>
    generateRound({
      rng: createRng(TUTORIAL_DEMO_SEED),
      roundIndex: attempt,
      optionsCount: 4,
      minWordLength: 4,
      maxWordLength: 8,
      prevAnswer: null,
    }),
  );
  const [placed, setPlaced] = useState<readonly number[]>([]);
  const [submittedOutcome, setSubmittedOutcome] = useState<'passed' | 'failed' | null>(null);
  const submittedRef = useRef(false);
  const answered = submittedOutcome !== null;
  const correct = submittedOutcome === 'passed';

  const handlePlace = useCallback(
    (tileIndex: number, event?: GestureResponderEvent) => {
      if (!isCurrentDemo() || submittedRef.current || !claimPress(event)) return;
      setPlaced((prev) => (prev.includes(tileIndex) ? prev : [...prev, tileIndex]));
    },
    [isCurrentDemo, claimPress],
  );

  const handleUnplace = useCallback(
    (slotIndex: number, event?: GestureResponderEvent) => {
      if (!isCurrentDemo() || submittedRef.current || !claimPress(event)) return;
      setPlaced((prev) => [...prev.slice(0, slotIndex), ...prev.slice(slotIndex + 1)]);
    },
    [isCurrentDemo, claimPress],
  );

  const handleBackspace = useCallback(
    (event?: GestureResponderEvent) => {
      if (!isCurrentDemo() || submittedRef.current || !claimPress(event)) return;
      setPlaced((prev) => prev.slice(0, -1));
    },
    [isCurrentDemo, claimPress],
  );

  const handleClear = useCallback(
    (event?: GestureResponderEvent) => {
      if (!isCurrentDemo() || submittedRef.current || !claimPress(event)) return;
      setPlaced([]);
    },
    [isCurrentDemo, claimPress],
  );

  const handleSubmit = useCallback(
    (event?: GestureResponderEvent) => {
      if (!isCurrentDemo() || submittedRef.current || !claimPress(event)) return;
      if (placed.length < round.scrambled.length) return;
      submittedRef.current = true;
      const word = placed.map((i) => round.scrambled[i]).join('');
      const isCorrect = word === round.answer;
      setSubmittedOutcome(isCorrect ? 'passed' : 'failed');
      if (isCorrect) onDone();
    },
    [isCurrentDemo, claimPress, placed, round.scrambled, round.answer, onDone],
  );

  return (
    <View style={styles.body}>
      <ThemedText type="headline">Demo</ThemedText>
      <ThemedText type="small" themeColor="textSecondary" testID={testId(GAME_ID, 'tutorial-demo-status')}>
        {answered && !correct
          ? 'Not quite — try again!'
          : 'Tap the letter tiles in order to spell the word.'}
      </ThemedText>
      <ScrambledDisplay
        scrambled={round.scrambled}
        category={round.category}
      />
      <LetterTiles
        scrambled={round.scrambled}
        placedIndices={placed}
        disabled={answered}
        outcome={submittedOutcome}
        testIdPrefix="tutorial"
        onPlaceLetter={handlePlace}
        onUnplaceLetter={handleUnplace}
        onBackspace={handleBackspace}
        onClear={handleClear}
      />
      {!answered ? (
        <GameButton
          testID={testId(GAME_ID, 'tutorial-submit')}
          label="Submit"
          disabled={placed.length < round.scrambled.length}
          onPress={handleSubmit}
        />
      ) : null}
      {answered && !correct ? (
        <GameButton
          testID={testId(GAME_ID, 'tutorial-retry')}
          label="Try again"
          variant="secondary"
          onPress={onRetry}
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
  body: {
    gap: Spacing.three,
  },
});
