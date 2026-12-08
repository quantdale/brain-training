/**
 * Tutorial — interactive 5-trial Go/No-Go practice tutorial for Signal Watch.
 *
 * Three steps:
 * 1. `intro`: concise explanation of the Go/Hold rule (`Stop number: 3`).
 * 2. `practice`: live 5-trial interactive Go/No-Go stream (`[7, 4, 3, 8, 3]`)
 *    with exact `setTimeout` per-trial windows and immediate emerald/amber/danger
 *    feedback. Mistakes replay that trial so the player feels both tapping GO
 *    and inhibiting on the stop number before finishing.
 * 3. `done`: completion confirmation leading directly into play.
 */
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { testId } from '@/sdk';
import { ThemedText } from '@/components/themed-text';
import { TutorialFrame } from '@/components/game-ui';
import { AppIcon } from '@/components/ui/app-icon';
import { Radii, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import { GAME_ID } from '../types';
import type { TrialVerdict } from '../types';
import { GameButton } from './button';

/** Deterministic 5-trial Go/No-Go practice sequence (3 Go + 2 Stop). */
export const TUTORIAL_STOP_DIGIT = 3;
export const TUTORIAL_PRACTICE_TRIALS: readonly number[] = [7, 4, 3, 8, 3];
/** Generous practice response window (ms) so new players can comfortably react. */
export const TUTORIAL_WINDOW_MS = 1400;
/** Brief feedback pause (ms) before advancing or retrying a practice trial. */
export const TUTORIAL_FEEDBACK_MS = 650;

type TutorialStep = 'intro' | 'practice' | 'done';

const PRACTICE_FEEDBACK: Readonly<
  Record<
    TrialVerdict,
    { label: string; icon: 'check' | 'close' | 'time'; kind: 'success' | 'danger' | 'warning'; textToken: 'successText' | 'dangerText' | 'warningText' }
  >
> = {
  hit: {
    label: 'Nice! Tapped on a Go number.',
    icon: 'check',
    kind: 'success',
    textToken: 'successText',
  },
  'correct-hold': {
    label: `Great hold! You let ${TUTORIAL_STOP_DIGIT} pass.`,
    icon: 'check',
    kind: 'success',
    textToken: 'successText',
  },
  commission: {
    label: `Hold! ${TUTORIAL_STOP_DIGIT} is the stop number — try again.`,
    icon: 'close',
    kind: 'danger',
    textToken: 'dangerText',
  },
  omission: {
    label: `Missed! Tap GO on every number except ${TUTORIAL_STOP_DIGIT}.`,
    icon: 'time',
    kind: 'warning',
    textToken: 'warningText',
  },
};

export interface TutorialProps {
  onComplete: () => void;
  /** Dev-only QA skip; the parent passes it only when `isDevBuild()`. */
  onSkip?: () => void;
}

export function Tutorial({ onComplete, onSkip }: TutorialProps) {
  const [step, setStep] = useState<TutorialStep>('intro');

  return (
    <TutorialFrame gameId={GAME_ID} scrollable>
      {step === 'intro' ? (
        <View style={styles.body} key="intro">
          <ThemedText type="headline">How to play</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Numbers flash one at a time. Tap GO for every number — except the
            stop number. When the stop number appears, hold your tap and let it
            pass.
          </ThemedText>
          <GameButton
            testID={testId(GAME_ID, 'tutorial-next')}
            label="Try 5 practice trials"
            onPress={() => setStep('practice')}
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
        <PracticeStage
          key="practice"
          onDone={() => setStep('done')}
          onSkip={onSkip}
        />
      ) : null}

      {step === 'done' ? (
        <View style={styles.body} key="done">
          <ThemedText type="headline">You’ve got it</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            Faster levels shorten the response window and make the stop number
            rarer. Pausing hides the stream and freezes every timer.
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

interface PracticeStageProps {
  onDone: () => void;
  onSkip?: () => void;
}

function PracticeStage({ onDone, onSkip }: PracticeStageProps) {
  const theme = useTheme();
  const [trialIndex, setTrialIndex] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [verdict, setVerdict] = useState<TrialVerdict | null>(null);

  const digit = TUTORIAL_PRACTICE_TRIALS[trialIndex] ?? TUTORIAL_PRACTICE_TRIALS[0];
  const isStop = digit === TUTORIAL_STOP_DIGIT;
  const total = TUTORIAL_PRACTICE_TRIALS.length;

  // Exact per-trial response window timeout.
  useEffect(() => {
    if (verdict !== null) return;
    const timer = setTimeout(() => {
      setVerdict(isStop ? 'correct-hold' : 'omission');
    }, TUTORIAL_WINDOW_MS);
    return () => clearTimeout(timer);
  }, [trialIndex, attempt, verdict, isStop]);

  // Brief feedback window before advancing on a clean trial or retrying on an error.
  useEffect(() => {
    if (verdict === null) return;
    const clean = verdict === 'hit' || verdict === 'correct-hold';
    const timer = setTimeout(() => {
      if (clean) {
        if (trialIndex + 1 >= total) {
          onDone();
        } else {
          setTrialIndex((idx) => idx + 1);
          setVerdict(null);
        }
      } else {
        setAttempt((n) => n + 1);
        setVerdict(null);
      }
    }, TUTORIAL_FEEDBACK_MS);
    return () => clearTimeout(timer);
  }, [verdict, trialIndex, total, onDone]);

  const handleGo = () => {
    if (verdict !== null) return;
    setVerdict(isStop ? 'commission' : 'hit');
  };

  const feedback = verdict !== null ? PRACTICE_FEEDBACK[verdict] : null;
  const cardFill = feedback === null ? theme.surface : theme[`${feedback.kind}Soft`];
  const cardBorder = feedback === null ? theme.borderStrong : theme[feedback.kind];

  return (
    <View style={styles.body}>
      <View style={styles.headerRow}>
        <ThemedText type="headline" testID={testId(GAME_ID, 'tutorial-progress')}>
          Practice {trialIndex + 1}/{total}
        </ThemedText>
        <ThemedText type="smallBold" themeColor="textSecondary">
          Hold on {TUTORIAL_STOP_DIGIT}
        </ThemedText>
      </View>

      <View
        style={[
          styles.card,
          {
            backgroundColor: cardFill,
            borderColor: cardBorder,
            borderWidth: feedback === null ? 2 : 3,
          },
        ]}
        testID={testId(GAME_ID, 'tutorial-stage')}
        accessible
        accessibilityRole="text"
        accessibilityLabel={
          feedback !== null
            ? `${feedback.label} Stop number ${TUTORIAL_STOP_DIGIT}.`
            : `Practice number ${digit}. Tap GO for every number except ${TUTORIAL_STOP_DIGIT}.`
        }>
        <ThemedText
          type="display"
          themeColor={verdict === null ? 'text' : 'textSecondary'}
          style={verdict !== null ? styles.blankDigit : undefined}
          testID={testId(GAME_ID, 'tutorial-digit')}>
          {verdict === null ? String(digit) : '·'}
        </ThemedText>
        {feedback !== null ? (
          <View
            style={[styles.badge, { backgroundColor: theme[feedback.kind] }]}
            importantForAccessibility="no-hide-descendants">
            <AppIcon
              name={feedback.icon}
              color={theme[`${feedback.kind}On`]}
              size={13}
              style={{ height: 18 }}
            />
          </View>
        ) : null}
      </View>

      <ThemedText
        type="smallBold"
        themeColor={feedback !== null ? feedback.textToken : 'textSecondary'}
        style={styles.feedbackText}
        testID={testId(GAME_ID, 'tutorial-feedback')}>
        {feedback !== null
          ? feedback.label
          : isStop
            ? `Wait — ${TUTORIAL_STOP_DIGIT} is the stop number`
            : `Tap GO — hold on ${TUTORIAL_STOP_DIGIT}`}
      </ThemedText>

      <GameButton
        testID={testId(GAME_ID, 'tutorial-go')}
        label="GO"
        onPress={handleGo}
        disabled={verdict !== null}
        hint={`Tap GO for every number except ${TUTORIAL_STOP_DIGIT}.`}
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
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  card: {
    alignSelf: 'center',
    width: 136,
    height: 136,
    borderRadius: Radii.large,
    alignItems: 'center',
    justifyContent: 'center',
  },
  blankDigit: {
    opacity: 0.25,
  },
  badge: {
    position: 'absolute',
    top: Spacing.two,
    right: Spacing.two,
    borderRadius: Radii.pill,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
  },
  feedbackText: {
    textAlign: 'center',
  },
});
