/**
 * Tutorial — first-play interactive tutorial for the Visual Search game.
 *
 * Teaches Treisman conjunction search: a Target Cue Card displays the exact
 * (shape + pattern/color) pair to match, and the 2×2 demo board contains
 * conjunction distractors (some sharing shape, some sharing tone).
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { StyleSheet, View, type GestureResponderEvent } from 'react-native';

import { createRng, testId } from '@/sdk';
import { ThemedText } from '@/components/themed-text';
import { GameButton, TutorialFrame } from '@/components/game-ui';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { generateConjunctionRound, type ConjunctionRound } from '../generator';
import { GAME_ID } from '../types';
import { describeConjunctionItem } from './conjunction-glyph';
import { ConjunctionGlyph } from './conjunction-glyph-view';
import { TileGrid } from './grid';
import type { TileVisualState } from './tile';

/** Deterministic demo seed so the tutorial board is identical on every device. */
export const TUTORIAL_DEMO_SEED = 'attention-visual-search-tutorial-v1';
const DEMO_GRID_SIZE = 4;

type TutorialStep = 'intro' | 'demo' | 'done';

export interface TutorialProps {
  onComplete: () => void;
  /** Dev-only QA skip; the parent passes it only when `isDevBuild()`. */
  onSkip?: () => void;
}

export function Tutorial({ onComplete, onSkip }: TutorialProps) {
  const [step, setStep] = useState<TutorialStep>('intro');
  const [attempt, setAttempt] = useState(0);
  const deliveredPresses = useRef(new WeakSet<object>());

  return (
    <TutorialFrame gameId={GAME_ID}>
      {step === 'intro' ? (
        <View style={styles.body}>
          <ThemedText type="headline">How to play</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Check the target cue card at the top, then tap the one tile that matches BOTH its shape and color pattern. Distractors share one feature but never both.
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
        <DemoGrid
          key={attempt}
          attempt={attempt}
          onWrong={() => setAttempt((value) => value + 1)}
          onDone={() => setStep('done')}
          onSkip={onSkip}
          deliveredPresses={deliveredPresses}
        />
      ) : null}

      {step === 'done' ? (
        <View style={styles.body}>
          <ThemedText type="headline">You’ve got it</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Clears advance automatically so you stay in rhythm. Ready to play!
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

interface DemoGridProps {
  deliveredPresses: { current: WeakSet<object> };
  attempt: number;
  onWrong: () => void;
  onDone: () => void;
  onSkip?: () => void;
}

/** One demo run: shows the conjunction target cue card and 4-tile grid. */
function DemoGrid({ attempt, onWrong, onDone, onSkip, deliveredPresses }: DemoGridProps) {
  const theme = useTheme();
  const [round] = useState<ConjunctionRound>(() =>
    generateConjunctionRound({
      rng: createRng(TUTORIAL_DEMO_SEED),
      roundIndex: attempt,
      gridSize: DEMO_GRID_SIZE,
      prevTargetIndex: null,
    }),
  );
  const [found, setFound] = useState(false);
  const [wrongTile, setWrongTile] = useState<number | null>(null);
  const alive = useRef(false);
  const claimed = useRef(false);
  useLayoutEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const handleTap = (index: number, event?: GestureResponderEvent) => {
    if (found || !alive.current || claimed.current) {
      return;
    }
    const nativePress = event?.nativeEvent;
    if (nativePress != null) {
      if (deliveredPresses.current.has(nativePress)) return;
      deliveredPresses.current.add(nativePress);
    }
    claimed.current = true;
    if (index === round.targetIndex) {
      setFound(true);
      onDone();
    } else {
      setWrongTile(index);
      onWrong();
    }
  };

  const visualFor = (index: number): TileVisualState => {
    if (found) {
      return index === round.targetIndex ? 'selected' : 'idle';
    }
    return index === wrongTile ? 'error' : 'idle';
  };

  return (
    <View style={styles.body}>
      <ThemedText type="headline">Demo</ThemedText>
      <View
        style={[styles.cueCard, { backgroundColor: theme.surface, borderColor: theme.border }]}
        testID={testId(GAME_ID, 'tutorial-cue')}>
        <ConjunctionGlyph item={round.target} size={28} />
        <ThemedText type="small" themeColor="text" testID={testId(GAME_ID, 'tutorial-demo-status')}>
          {found ? 'Perfect!' : `Find: ${describeConjunctionItem(round.target)}`}
        </ThemedText>
      </View>
      <TileGrid
        gridSize={DEMO_GRID_SIZE}
        items={round.items}
        testID={testId(GAME_ID, 'tutorial-grid')}
        visualFor={visualFor}
        onPressTile={handleTap}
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
  cueCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Radii.medium,
    borderWidth: 1.5,
  },
});
