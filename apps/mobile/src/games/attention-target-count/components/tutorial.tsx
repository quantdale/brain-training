/**
 * Tutorial — first-play interactive practice round for the Target Count game.
 *
 * Play-to-learn flow: presents a real 3×3 symbol grid and live `CountOptions`
 * so the player counts the target symbol and taps the matching number directly
 * inside the tutorial drawer. A correct tap reveals an emerald feedback drawer
 * with "Start playing"; a wrong tap reveals an amber retry drawer.
 */
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { testId } from '@/sdk';
import { ThemedText } from '@/components/themed-text';
import { AppIcon } from '@/components/ui/app-icon';
import { GameButton, TutorialFrame } from '@/components/game-ui';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { GAME_ID } from '../types';
import { CountOptions } from './count-options';
import type { CountOptionVisualState } from './count-options';
import { Grid } from './grid';
import { SYMBOLS, SYMBOL_NAMES } from '../generator';

/** Deterministic demo content so the tutorial example is identical on every device. */
const DEMO_TARGET_INDEX = SYMBOLS.indexOf('★');
const DEMO_CELLS = ['★', '●', '★', '▲', '■', '★', '◆', '●', '★'];
const DEMO_OPTIONS = [2, 3, 4, 5, 6] as const;

export interface TutorialProps {
  onComplete: () => void;
  /** Dev-only QA skip; the parent passes it only when `isDevBuild()`. */
  onSkip?: () => void;
}

export function Tutorial({ onComplete, onSkip }: TutorialProps) {
  const theme = useTheme();
  const [selected, setSelected] = useState<number | null>(null);
  const demoTargetCount = DEMO_CELLS.filter((c) => c === SYMBOLS[DEMO_TARGET_INDEX]).length;
  const isAnswered = selected !== null;
  const isCorrect = selected === demoTargetCount;

  const visualFor = (value: number): CountOptionVisualState => {
    if (!isAnswered) return 'idle';
    if (value === demoTargetCount && isCorrect) return 'correct';
    if (value === selected && !isCorrect) return 'wrong';
    return 'dim';
  };

  return (
    <TutorialFrame gameId={GAME_ID} scrollable>
      <View style={styles.body}>
        <ThemedText type="headline">Practice round</ThemedText>
        <ThemedText
          type="bodyLarge"
          themeColor="text"
          testID={testId(GAME_ID, 'tutorial-demo-status')}>
          Count the {SYMBOL_NAMES[DEMO_TARGET_INDEX]} {SYMBOLS[DEMO_TARGET_INDEX]}
        </ThemedText>

        <Grid
          cells={DEMO_CELLS}
          testIdCell={(i) => testId(GAME_ID, 'tutorial-cell', String(i))}
          disabled
        />

        <CountOptions
          options={DEMO_OPTIONS}
          onSelect={(value) => {
            if (!isAnswered) setSelected(value);
          }}
          disabled={isAnswered}
          visualFor={visualFor}
        />

        {isAnswered ? (
          <View
            style={[
              styles.feedbackDrawer,
              {
                backgroundColor: isCorrect ? theme.successSoft : theme.warningSoft,
                borderColor: isCorrect ? theme.success : theme.warning,
              },
            ]}
            testID={testId(GAME_ID, isCorrect ? 'tutorial-feedback-correct' : 'tutorial-feedback-wrong')}>
            <View style={styles.feedbackRow}>
              <View
                style={[
                  styles.feedbackBadge,
                  { backgroundColor: isCorrect ? theme.success : theme.warning },
                ]}
                importantForAccessibility="no-hide-descendants">
                <AppIcon
                  name={isCorrect ? 'check' : 'close'}
                  color={isCorrect ? theme.successOn : theme.warningOn}
                  size={14}
                  style={{ height: 18 }}
                />
              </View>
              <ThemedText
                type="bodyLarge"
                themeColor={isCorrect ? 'successSoftText' : 'warningSoftText'}>
                {isCorrect
                  ? `Spot on! There are ${demoTargetCount} ${SYMBOL_NAMES[DEMO_TARGET_INDEX]}s.`
                  : `Not quite — count each ${SYMBOLS[DEMO_TARGET_INDEX]} and try again.`}
              </ThemedText>
            </View>
            {isCorrect ? (
              <GameButton
                testID={testId(GAME_ID, 'tutorial-done')}
                label="Start playing"
                onPress={onComplete}
              />
            ) : (
              <GameButton
                testID={testId(GAME_ID, 'tutorial-retry')}
                label="Try again"
                variant="secondary"
                onPress={() => setSelected(null)}
              />
            )}
          </View>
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
    </TutorialFrame>
  );
}

const styles = StyleSheet.create({
  body: {
    gap: Spacing.three,
  },
  feedbackDrawer: {
    gap: Spacing.three,
    borderRadius: Radii.medium,
    borderWidth: 1.5,
    padding: Spacing.three,
  },
  feedbackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  feedbackBadge: {
    borderRadius: Radii.pill,
    paddingHorizontal: Spacing.oneHalf,
    paddingVertical: Spacing.half,
  },
});
