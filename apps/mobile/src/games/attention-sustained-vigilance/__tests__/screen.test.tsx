// Jest globals imported explicitly (repo has no @types/jest).
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import VigilanceScreen from '../screen';
import {
  TUTORIAL_FEEDBACK_MS,
  TUTORIAL_PRACTICE_TRIALS,
  TUTORIAL_STOP_DIGIT,
  TUTORIAL_WINDOW_MS,
} from '../components/tutorial';
import { VIGILANCE_DIFFICULTY_PARAMS } from '../difficulty';
import { generateStream } from '../generator';
import { computeNextPhaseDeadline } from '../reducer';
import { GAME_ID } from '../types';
import {
  createFakeClock,
  createInMemoryTutorialStore,
  createRng,
  noopAudioHaptics,
  setLiveAudioHaptics,
  testId,
} from '@/sdk';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Tutorial store that already completed the tutorial (skips first-play). */
function completedStore() {
  const store = createInMemoryTutorialStore();
  store.setTutorialState(GAME_ID, { completed: true, replayRequested: false, version: '1.0.0' });
  return store;
}

/** A seed whose first trial is a go trial, so a GO tap is meaningful. */
function goFirstSeed(level: 'normal' | 'expert' = 'normal'): string {
  const params = VIGILANCE_DIFFICULTY_PARAMS[level];
  for (let n = 0; ; n += 1) {
    const seed = `vig-race-${level}-${n}`;
    const { trials } = generateStream(createRng(seed), params);
    if (!trials[0].isTarget) {
      return seed;
    }
  }
}

/** Advance both the injected monotonic clock and fake timers together. */
async function advance(clock: ReturnType<typeof createFakeClock>, ms: number) {
  await act(async () => {
    clock.advance(ms);
    jest.advanceTimersByTime(ms);
  });
}

describe('VigilanceScreen exact per-phase deadlines and verdict', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    setLiveAudioHaptics(noopAudioHaptics);
  });

  it('computes exact stimulus-off, response-window, and slot-end deadlines with zero quantization', () => {
    const expert = VIGILANCE_DIFFICULTY_PARAMS.expert; // 500 on, 350 isi, 850 window
    expect(
      computeNextPhaseDeadline({ outcome: null, responseWindowMs: expert.responseWindowMs }, expert, 0),
    ).toEqual({ phase: 'stimulus-off', targetElapsedMs: 500, delayMs: 500 });
    expect(
      computeNextPhaseDeadline({ outcome: null, responseWindowMs: expert.responseWindowMs }, expert, 500),
    ).toEqual({ phase: 'response-window', targetElapsedMs: 850, delayMs: 350 });
    expect(
      computeNextPhaseDeadline({ outcome: 'hit', responseWindowMs: expert.responseWindowMs }, expert, 312),
    ).toEqual({ phase: 'slot-end', targetElapsedMs: 850, delayMs: 538 });
  });

  it('fires exact Normal phase deadlines (750ms stimulus-off, 1200ms omission, 1250ms next trial) without 250ms jitter', async () => {
    const feedback: string[] = [];
    setLiveAudioHaptics({
      ...noopAudioHaptics,
      feedback: (event) => {
        feedback.push(event);
      },
    });
    const clock = createFakeClock(0);
    const seed = goFirstSeed('normal');
    const { trials } = generateStream(createRng(seed), VIGILANCE_DIFFICULTY_PARAMS.normal);
    await render(<VigilanceScreen clock={clock} tutorialStore={completedStore()} sessionSeed={seed} />);
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    // No duplicate in-stage score strip (SessionHeader already shows Score).
    expect(screen.queryByTestId(testId(GAME_ID, 'score-live'))).toBeNull();

    // 749ms: digit is still visible.
    await advance(clock, 749);
    expect(screen.getByTestId(testId(GAME_ID, 'stimulus-digit')).props.children).toBe(String(trials[0].digit));

    // Exact 750ms: digit hides immediately.
    await advance(clock, 1);
    expect(screen.getByTestId(testId(GAME_ID, 'stimulus-digit')).props.children).toBe('·');
    expect(screen.queryByText('Missed one')).toBeNull();

    // 1199ms: still unresolved.
    await advance(clock, 449);
    expect(screen.queryByText('Missed one')).toBeNull();

    // Exact 1200ms: omission resolves immediately (zero +50ms quantization drift!).
    await advance(clock, 1);
    expect(screen.getByText('Missed one')).toBeTruthy();
    expect(feedback).toEqual(['failure']);

    // Exact 1250ms: advances to trial 2 immediately.
    await advance(clock, 50);
    expect(screen.getByTestId(testId(GAME_ID, 'trial', '2'))).toBeTruthy();
    expect(screen.getByTestId(testId(GAME_ID, 'stimulus-digit')).props.children).toBe(String(trials[1].digit));
  });

  it('fires exact Expert deadlines (500ms stimulus-off, 850ms omission) with zero +50% ticker drift', async () => {
    const clock = createFakeClock(0);
    const seed = goFirstSeed('expert');
    const { trials } = generateStream(createRng(seed), VIGILANCE_DIFFICULTY_PARAMS.expert);
    await render(<VigilanceScreen clock={clock} tutorialStore={completedStore()} sessionSeed={seed} />);
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'expert')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    expect(screen.getByTestId(testId(GAME_ID, 'trial', '1'))).toHaveTextContent('Trial 1/42');

    await advance(clock, 499);
    expect(screen.getByTestId(testId(GAME_ID, 'stimulus-digit')).props.children).toBe(String(trials[0].digit));

    await advance(clock, 1);
    expect(screen.getByTestId(testId(GAME_ID, 'stimulus-digit')).props.children).toBe('·');

    await advance(clock, 349);
    expect(screen.queryByText('Missed one')).toBeNull();

    // Exact 850ms (would have drifted to 1000–1250ms under the old 250ms ticker).
    await advance(clock, 1);
    expect(screen.getByText('Missed one')).toBeTruthy();
  });

  it('preserves exact remaining phase deadline across pause and resume without drift', async () => {
    const clock = createFakeClock(0);
    const seed = goFirstSeed('normal');
    await render(<VigilanceScreen clock={clock} tutorialStore={completedStore()} sessionSeed={seed} />);
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    // Advance 300ms active, then pause for 10s.
    await act(async () => {
      clock.advance(300);
      jest.advanceTimersByTime(300);
    });
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'pause')));
    await act(async () => {
      clock.advance(10_000);
      jest.advanceTimersByTime(10_000);
    });
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'resume')));

    // Exact 450ms remaining until stimulus-off (750 - 300 = 450).
    await act(async () => {
      clock.advance(449);
      jest.advanceTimersByTime(449);
    });
    expect(screen.getByTestId(testId(GAME_ID, 'stimulus-digit')).props.children).not.toBe('·');
    await act(async () => {
      clock.advance(1);
      jest.advanceTimersByTime(1);
    });
    expect(screen.getByTestId(testId(GAME_ID, 'stimulus-digit')).props.children).toBe('·');

    // Exact 450ms more until response-window (1200 - 750 = 450).
    await act(async () => {
      clock.advance(450);
      jest.advanceTimersByTime(450);
    });
    expect(screen.getByText('Missed one')).toBeTruthy();
  });

  it('a tap inside the window shows the hit verdict and clears the digit', async () => {
    const seed = goFirstSeed('normal');
    const { trials } = generateStream(createRng(seed), VIGILANCE_DIFFICULTY_PARAMS.normal);
    await render(<VigilanceScreen tutorialStore={completedStore()} sessionSeed={seed} />);
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    // The digit is on screen before the tap resolves the trial.
    expect(screen.getByText(String(trials[0].digit))).toBeTruthy();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'go-button')));
    expect(screen.getByText('Go!')).toBeTruthy();
    expect(
      screen.getByTestId(testId(GAME_ID, 'stage-verdict'), { includeHiddenElements: true }),
    ).toBeTruthy();
    // Resolution clears the stimulus immediately (Campaign 027): the digit
    // node stays mounted (no layout churn) but renders the blank marker.
    expect(screen.queryByText(String(trials[0].digit))).toBeNull();
    expect(
      screen.getByTestId(testId(GAME_ID, 'stimulus-digit')).props.children,
    ).toBe('·');
  });

  it('walks through the interactive 5-trial Go/No-Go tutorial practice flow', async () => {
    const store = createInMemoryTutorialStore();
    await render(<VigilanceScreen tutorialStore={store} sessionSeed={goFirstSeed('normal')} />);

    // First play opens tutorial intro automatically.
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeTruthy();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-next')));

    for (let i = 0; i < TUTORIAL_PRACTICE_TRIALS.length; i += 1) {
      const digit = TUTORIAL_PRACTICE_TRIALS[i];
      expect(screen.getByTestId(testId(GAME_ID, 'tutorial-progress'))).toHaveTextContent(
        `Practice ${i + 1}/${TUTORIAL_PRACTICE_TRIALS.length}`,
      );
      expect(screen.getByTestId(testId(GAME_ID, 'tutorial-digit'))).toHaveTextContent(String(digit));

      if (digit === TUTORIAL_STOP_DIGIT) {
        // Hold through the window on stop trials.
        await act(async () => {
          jest.advanceTimersByTime(TUTORIAL_WINDOW_MS);
        });
        expect(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback'))).toHaveTextContent(/Great hold!/);
      } else {
        // Tap GO on go trials.
        await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-go')));
        expect(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback'))).toHaveTextContent(/Nice!/);
      }

      await act(async () => {
        jest.advanceTimersByTime(TUTORIAL_FEEDBACK_MS);
      });
    }

    // Reaches completion step and marks tutorial done.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-done')));
    expect(store.getTutorialState(GAME_ID)?.completed).toBe(true);
  });
});
