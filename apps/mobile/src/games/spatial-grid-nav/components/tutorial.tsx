/**
 * Tutorial — first-play interactive tutorial for the Spatial Grid Navigator game.
 *
 * Three steps: a short explanation, a live direct-tap demo on a small SVG grid,
 * and a completion screen. Completion marks the tutorial done via the tutorial
 * lifecycle; a dev-only skip button (rendered by the parent only in dev builds)
 * uses the QA skip path.
 */
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { testId } from '@/sdk';
import { ThemedText } from '@/components/themed-text';
import { TutorialFrame } from '@/components/game-ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { GAME_ID, cellsEqual } from '../types';
import type { Cell, Command, Dir } from '../types';
import { simulate } from '../generator';
import { GameButton } from './button';
import { CommandList, DIR_ARROW, GridBoard } from './grid';
import type { GridMarker } from './grid';

/** Deterministic demo seed so the tutorial board is identical on every device. */
export const TUTORIAL_DEMO_SEED = 'spatial-grid-nav-tutorial-v1';
const DEMO_SIDE = 5;
const DEMO_START: Cell = { row: 2, col: 2 };
const DEMO_DIR: Dir = 'N';
const DEMO_COMMANDS: readonly Command[] = [
  { type: 'forward' },
  { type: 'right' },
  { type: 'forward' },
  { type: 'forward' },
];

type TutorialStep = 'intro' | 'demo' | 'done';

export interface TutorialProps {
  onComplete: () => void;
  /** Dev-only QA skip; the parent passes it only when `isDevBuild()`. */
  onSkip?: () => void;
}

export function Tutorial({ onComplete, onSkip }: TutorialProps) {
  const [step, setStep] = useState<TutorialStep>('intro');
  const [attempt, setAttempt] = useState(0);

  return (
    <TutorialFrame gameId={GAME_ID} scrollable={step === 'demo'}>
      {step === 'intro' ? (
        <View style={styles.body}>
          <ThemedText type="headline">How to play</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            A marker sits on the grid facing a direction (shown by the arrow). Read the commands:
            move forward/back along the way it faces, or turn left/right to change facing. Tap the
            cell where the marker ends up directly on the grid.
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
          key={attempt}
          onCorrect={() => setStep('done')}
          onWrong={() => setAttempt((value) => value + 1)}
          onSkip={onSkip}
        />
      ) : null}

      {step === 'done' ? (
        <View style={styles.body}>
          <ThemedText type="headline">You&apos;ve got it</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Work the commands in order, keeping track of where you face. Ready to play for real.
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
  onCorrect: () => void;
  onWrong: () => void;
  onSkip?: () => void;
}

/** One live direct-tap demo run: shows the start + commands and accepts cell taps. */
function DemoRound({ onCorrect, onWrong, onSkip }: DemoRoundProps) {
  const theme = useTheme();
  const sim = simulate(DEMO_START, DEMO_DIR, DEMO_COMMANDS, DEMO_SIDE);
  const correct = sim.finalCell;
  const [wrongCell, setWrongCell] = useState<Cell | null>(null);

  const handleTapCell = (cell: Cell) => {
    if (cellsEqual(cell, correct)) {
      onCorrect();
    } else {
      setWrongCell(cell);
    }
  };

  const markers: GridMarker[] =
    wrongCell !== null
      ? [
          {
            cell: wrongCell,
            color: theme.dangerSoft,
            border: theme.danger,
            icon: 'close',
            iconColor: theme.danger,
          },
        ]
      : [];

  return (
    <View style={styles.body}>
      <ThemedText type="headline">Demo</ThemedText>
      <ThemedText type="small" themeColor="textSecondary" testID={testId(GAME_ID, 'tutorial-demo-status')}>
        {`Facing ${DIR_ARROW[DEMO_DIR]} at the marked cell, follow the commands and tap the final cell directly on the grid.`}
      </ThemedText>
      <View style={styles.board} testID={testId(GAME_ID, 'tutorial-board')}>
        <GridBoard
          side={DEMO_SIDE}
          start={DEMO_START}
          startDir={DEMO_DIR}
          markers={markers}
          size={216}
          onPressCell={handleTapCell}
          disabled={wrongCell !== null}
          testID={testId(GAME_ID, 'tutorial-grid')}
        />
      </View>
      <CommandList commands={DEMO_COMMANDS} testID={testId(GAME_ID, 'tutorial-commands')} />
      {wrongCell !== null ? (
        <>
          <ThemedText type="small" themeColor="warningText" testID={testId(GAME_ID, 'tutorial-wrong')}>
            Not quite — step forward north once, turn right (east), then move forward two cells.
          </ThemedText>
          <GameButton
            testID={testId(GAME_ID, 'tutorial-try-again')}
            label="Try again"
            variant="secondary"
            onPress={onWrong}
          />
        </>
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
  board: {
    alignSelf: 'center',
  },
});
