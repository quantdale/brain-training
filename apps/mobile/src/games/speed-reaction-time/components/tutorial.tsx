/**
 * Tutorial — first-play interactive tutorial for the Reaction Time game.
 *
 * Three steps: a short explanation, a live demo on the real trigger (the demo
 * signal appears after a fixed delay; tapping during the wait restarts the
 * demo — a false start shows the penalty in a safe context — and tapping the
 * GO completes it), and a completion screen. Completion marks the tutorial
 * done via the tutorial lifecycle; a dev-only skip button (rendered by the
 * parent only in dev builds) uses the QA skip path. The card shell is the
 * shared `TutorialFrame` (campaign 065), so the surface matches every other
 * game's tutorial.
 *
 * The demo uses a fixed delay (no RNG) so it behaves identically on every
 * device; the demo is remounted with a new `key` on every replay attempt,
 * which resets its internal wait/GO state without any setState-in-effect
 * cascades.
 */
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { testId } from '@/sdk';
import { ThemedText } from '@/components/themed-text';
import { TutorialFrame } from '@/components/game-ui';
import { Spacing } from '@/constants/theme';

import { GAME_ID } from '../types';
import { GameButton } from './button';
import { TriggerButton } from './trigger';

/** Fixed demo wait so the tutorial is identical on every device. */
export const TUTORIAL_DEMO_DELAY_MS = 1200;
/** Fixed hold window for the No-Go practice trial in the tutorial. */
export const TUTORIAL_HOLD_WINDOW_MS = 1200;

type TutorialStep = 'intro' | 'demo' | 'done';
type DemoTrial = 'go' | 'nogo';

export interface TutorialProps {
  onComplete: () => void;
  /** Dev-only QA skip; the parent passes it only when `isDevBuild()`. */
  onSkip?: () => void;
}

export function Tutorial({ onComplete, onSkip }: TutorialProps) {
  const [step, setStep] = useState<TutorialStep>('intro');
  const [trial, setTrial] = useState<DemoTrial>('go');
  const [attempt, setAttempt] = useState(0);
  const [feedback, setFeedback] = useState<string | null>(null);

  return (
    <TutorialFrame gameId={GAME_ID}>
      {step === 'intro' ? (
        <View style={styles.body}>
          <ThemedText type="headline">How to play</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Tap fast on green GO. Hold still on red ✕. Early taps or tapping red ✕ count as false starts.
          </ThemedText>
          <GameButton
            testID={testId(GAME_ID, 'tutorial-next')}
            label="Practice Go & Hold"
            onPress={() => {
              setTrial('go');
              setAttempt(0);
              setFeedback(null);
              setStep('demo');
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

      {step === 'demo' ? (
        <DemoTrigger
          key={`${trial}-${attempt}`}
          trial={trial}
          feedback={feedback}
          onMistake={(reason) => {
            setFeedback(reason);
            setAttempt((value) => value + 1);
          }}
          onTrialPassed={() => {
            setFeedback(null);
            if (trial === 'go') {
              setTrial('nogo');
              setAttempt(0);
            } else {
              setStep('done');
            }
          }}
          onSkip={onSkip}
        />
      ) : null}

      {step === 'done' ? (
        <View style={styles.body}>
          <ThemedText type="headline">You’ve got it</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Green GO means tap immediately; red ✕ means hold still.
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

interface DemoTriggerProps {
  trial: DemoTrial;
  feedback: string | null;
  onMistake: (reason: string) => void;
  onTrialPassed: () => void;
  onSkip?: () => void;
}

/**
 * Interactive 2-trial Go/No-Go practice:
 * - Trial 1 (`go`): wait for green GO, then tap.
 * - Trial 2 (`nogo`): wait for red ✕, then hold still until the window completes.
 */
function DemoTrigger({ trial, feedback, onMistake, onTrialPassed, onSkip }: DemoTriggerProps) {
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    const revealTimer = setTimeout(() => setRevealed(true), TUTORIAL_DEMO_DELAY_MS);
    return () => clearTimeout(revealTimer);
  }, []);

  useEffect(() => {
    if (!revealed || trial !== 'nogo') return;
    const holdTimer = setTimeout(() => onTrialPassed(), TUTORIAL_HOLD_WINDOW_MS);
    return () => clearTimeout(holdTimer);
  }, [revealed, trial, onTrialPassed]);

  const handlePress = () => {
    if (!revealed) {
      onMistake('Too early — wait for the signal.');
      return;
    }
    if (trial === 'go') {
      onTrialPassed();
    } else {
      onMistake('Red ✕ means hold still — try again.');
    }
  };

  const statusText = !revealed
    ? feedback ?? 'Watch the button…'
    : trial === 'go'
      ? 'Tap the button now!'
      : 'Hold still — do not tap!';

  return (
    <View style={styles.body}>
      <ThemedText type="headline">
        {trial === 'go' ? 'Practice 1/2: GO' : 'Practice 2/2: HOLD'}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary" testID={testId(GAME_ID, 'tutorial-demo-status')}>
        {statusText}
      </ThemedText>
      <TriggerButton
        active={revealed}
        hold={trial === 'nogo'}
        testID={testId(GAME_ID, 'tutorial-trigger')}
        onPress={handlePress}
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
});
