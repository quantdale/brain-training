/**
 * Tutorial — first-play interactive tutorial for the Value Order game.
 *
 * Three steps: a concise intro, an interactive 3-tile practice round (including
 * one disguised expression so the player practices mental evaluation + ordering),
 * and a completion screen. Completion marks the tutorial done via the tutorial
 * lifecycle; a dev-only skip button (rendered by the parent only in dev builds)
 * uses the QA skip path.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { GestureResponderEvent } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { TutorialFrame } from '@/components/game-ui';
import { Spacing } from '@/constants/theme';
import { testId } from '@/sdk';

import { GAME_ID } from '../types';
import type { ValueOrderingRound } from '../types';
import { GameButton } from './button';
import { ValueGrid } from './value-grid';

type TutorialStep = 'intro' | 'demo' | 'done';

/** Deterministic 3-tile practice round in unsorted display order (12 < 3 × 5 < 19). */
export const TUTORIAL_DEMO_ROUND: ValueOrderingRound = {
  tiles: [
    { id: 't0', kind: 'plain', display: '19', value: 19 },
    { id: 't1', kind: 'expression', display: '3 × 5', value: 15 },
    { id: 't2', kind: 'plain', display: '12', value: 12 },
  ],
};

const DEMO_ASCENDING_IDS = [...TUTORIAL_DEMO_ROUND.tiles]
  .sort((a, b) => a.value - b.value)
  .map((tile) => tile.id);

export interface TutorialProps {
  onComplete: () => void;
  /** Dev-only QA skip; the parent passes it only when `isDevBuild()`. */
  onSkip?: () => void;
}

export function Tutorial({ onComplete, onSkip }: TutorialProps) {
  const [step, setStep] = useState<TutorialStep>('intro');
  const [tappedIds, setTappedIds] = useState<readonly string[]>([]);
  const [wrongTap, setWrongTap] = useState(false);

  // A tutorial owns its rendered step/attempt until it advances or closes.
  // Publish that boundary before React commits so queued native controls
  // cannot retry, complete or skip a later teaching cue.
  const ownerRef = useRef({
    step: 'intro' as TutorialStep | 'closed',
    attempt: 0,
    mounted: true,
    tappedIds: [] as readonly string[],
  });
  const deliveredPresses = useRef(new WeakSet<object>());
  useEffect(() => {
    const owner = ownerRef.current;
    owner.mounted = true;
    return () => {
      owner.mounted = false;
    };
  }, []);

  const claimPress = useCallback((event?: GestureResponderEvent) => {
    const payload = event?.nativeEvent;
    if (payload == null) return true;
    if (deliveredPresses.current.has(payload)) return false;
    deliveredPresses.current.add(payload);
    return true;
  }, []);

  const handleNext = (event?: GestureResponderEvent) => {
    const owner = ownerRef.current;
    if (!owner.mounted || owner.step !== 'intro' || !claimPress(event)) return;
    owner.step = 'demo';
    owner.tappedIds = [];
    setTappedIds([]);
    setWrongTap(false);
    setStep('demo');
  };

  const handleDemoTap = (tileId: string, event?: GestureResponderEvent) => {
    const owner = ownerRef.current;
    if (!owner.mounted || owner.step !== 'demo' || !claimPress(event)) return;
    const expectedId = DEMO_ASCENDING_IDS[owner.tappedIds.length];
    if (tileId !== expectedId) {
      owner.attempt += 1;
      owner.tappedIds = [];
      setTappedIds([]);
      setWrongTap(true);
      return;
    }
    const nextTapped = [...owner.tappedIds, tileId];
    owner.tappedIds = nextTapped;
    setWrongTap(false);
    setTappedIds(nextTapped);
    if (nextTapped.length === DEMO_ASCENDING_IDS.length) {
      owner.step = 'done';
      setStep('done');
    }
  };

  const handleComplete = (event?: GestureResponderEvent) => {
    const owner = ownerRef.current;
    if (!owner.mounted || owner.step !== 'done' || !claimPress(event)) return;
    owner.step = 'closed';
    onComplete();
  };

  const handleSkip = (event?: GestureResponderEvent) => {
    const owner = ownerRef.current;
    if (!owner.mounted || owner.step !== step || !claimPress(event)) return;
    owner.step = 'closed';
    onSkip?.();
  };

  return (
    <TutorialFrame gameId={GAME_ID}>
      {step === 'intro' ? (
        <View style={styles.body} key="intro">
          <ThemedText type="headline">How to play</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Tap the tiles from{' '}
            <ThemedText type="small">smallest</ThemedText> to{' '}
            <ThemedText type="small">largest</ThemedText> before time runs out.
            Some tiles hide their value behind expressions like 3 × 5, fractions,
            or powers. One wrong tap ends the round.
          </ThemedText>
          <GameButton
            testID={testId(GAME_ID, 'tutorial-next')}
            label="Try a practice round"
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
        <View style={styles.body} key="demo">
          <ThemedText type="headline">Practice</ThemedText>
          <ThemedText
            type="small"
            themeColor={wrongTap ? 'dangerText' : 'textSecondary'}
            testID={testId(GAME_ID, 'tutorial-demo-status')}>
            {wrongTap
              ? 'Not quite — start with the smallest value.'
              : tappedIds.length === 0
                ? 'Tap from smallest to largest.'
                : `${DEMO_ASCENDING_IDS.length - tappedIds.length} more to go.`}
          </ThemedText>
          <ValueGrid
            round={TUTORIAL_DEMO_ROUND}
            tappedIds={tappedIds}
            onTapTile={handleDemoTap}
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

      {step === 'done' ? (
        <View style={styles.body} key="done">
          <ThemedText type="headline">You’ve got it</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Faster perfect rounds score more, and higher difficulties add
            fractions, percentages, powers, and roots in tighter bands.
          </ThemedText>
          <GameButton
            testID={testId(GAME_ID, 'tutorial-done')}
            label="Start playing"
            onPress={handleComplete}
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
