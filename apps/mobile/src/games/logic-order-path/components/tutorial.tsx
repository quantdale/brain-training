/**
 * Interactive ordering tutorial for Order Path.
 *
 * Lets players practice a 3-item precedence puzzle (`A before B`, `C before A`,
 * valid order `C → A → B`) with shuffled clues and live DAG feedback before
 * starting a real session.
 */
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { testId } from '@/sdk';
import { ThemedText } from '@/components/themed-text';
import { TutorialFrame } from '@/components/game-ui';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { GAME_ID } from '../types';
import { GameButton } from './button';
import { DagDiagram } from './dag-diagram';

export interface TutorialProps {
  onComplete: () => void;
  /** Provided only in dev builds (QA skip). */
  onSkip?: () => void;
}

const DEMO_ITEMS = ['A', 'B', 'C'] as const;
const DEMO_EDGES: readonly (readonly [string, string])[] = [
  ['A', 'B'],
  ['C', 'A'],
];
const DEMO_SOLUTION = ['C', 'A', 'B'] as const;

export function Tutorial({ onComplete, onSkip }: TutorialProps) {
  const theme = useTheme();
  const [placed, setPlaced] = useState<string[]>([]);
  const [hint, setHint] = useState<string | null>(null);

  const solved = placed.length === DEMO_SOLUTION.length;

  const handlePick = (item: string) => {
    if (solved || placed.includes(item)) return;
    const expected = DEMO_SOLUTION[placed.length];
    if (item === expected) {
      setPlaced((prev) => [...prev, item]);
      setHint(null);
    } else {
      setHint('Pick the item with no arrows pointing into it.');
    }
  };

  return (
    <TutorialFrame gameId={GAME_ID}>
      <ThemedText type="title">How to play</ThemedText>
      <ThemedText type="default">
        Follow the arrows and clues to place every item in the one valid order.
        Try this 3-item example:
      </ThemedText>

      <View style={[styles.cluesCard, { borderColor: theme.border, backgroundColor: theme.surface }]}>
        <ThemedText type="small">• A before B</ThemedText>
        <ThemedText type="small">• C before A</ThemedText>
      </View>

      <DagDiagram
        items={DEMO_ITEMS}
        edges={DEMO_EDGES}
        placedItems={placed}
        disabled={solved}
        onSelectItem={handlePick}
      />

      <View style={styles.practiceRow}>
        {DEMO_ITEMS.map((item) => (
          <GameButton
            key={item}
            small
            variant={placed.includes(item) ? 'secondary' : 'primary'}
            testID={testId(GAME_ID, 'tutorial-item', item)}
            label={item}
            disabled={placed.includes(item) || solved}
            onPress={() => handlePick(item)}
          />
        ))}
      </View>

      {hint !== null ? (
        <ThemedText type="small" themeColor="dangerText" testID={testId(GAME_ID, 'tutorial-hint')}>
          {hint}
        </ThemedText>
      ) : null}

      {solved ? (
        <ThemedText type="smallBold" themeColor="successText" testID={testId(GAME_ID, 'tutorial-solved')}>
          Nice! C → A → B satisfies every clue.
        </ThemedText>
      ) : null}

      <View style={styles.actions}>
        <GameButton
          testID={testId(GAME_ID, 'tutorial-done')}
          label={solved ? 'Start playing' : 'Got it'}
          onPress={onComplete}
        />
        {onSkip ? (
          <GameButton
            variant="secondary"
            testID={testId(GAME_ID, 'tutorial-skip')}
            label="Skip (QA)"
            onPress={onSkip}
          />
        ) : null}
      </View>
    </TutorialFrame>
  );
}

const styles = StyleSheet.create({
  cluesCard: {
    borderRadius: Radii.small,
    borderWidth: 1,
    padding: Spacing.two,
    gap: Spacing.one,
  },
  practiceRow: {
    flexDirection: 'row',
    gap: Spacing.two,
    justifyContent: 'center',
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
});
