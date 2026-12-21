import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { CompleteSessionInput } from '@/db';
import { createFakeClock, createInMemoryTutorialStore, testId } from '@/sdk';
import {
  advanceTime,
  makeCompletedTutorialStore,
  makeSessionPersister,
} from '@/test-utils';

import {
  ECHO_PULSE_ADAPTIVE_BLOCK_SIZE,
  ECHO_PULSE_ADAPTIVE_START_LEVEL,
  FEEDBACK_PULSE_MS,
  GAME_ID,
  GAME_VERSION,
  evaluateEchoPulseBeat,
  generateEchoPulseAdaptiveBlock,
  generateEchoPulseInitialAdaptiveSequence,
  getEchoPulseConfig,
  nextEchoPulseAdaptiveLevel,
  type EchoPulseBeat,
  type EchoPulseBeatOutcome,
} from '../engine';
import EchoPulseScreen from '../screen';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

/** Drive a full 16-beat Adaptive Echo Pulse session via zero-latency `onPressIn`. */
async function playFullAdaptiveSession(options: {
  seed: string;
  clock: ReturnType<typeof createFakeClock>;
  answerCorrectly: boolean;
  onBeatSeen?: (beat: EchoPulseBeat, ruleText: string) => void;
}) {
  const { seed, clock, answerCorrectly, onBeatSeen } = options;
  const cfg = getEchoPulseConfig('adaptive');

  let level = ECHO_PULSE_ADAPTIVE_START_LEVEL;
  let blockIndex = 0;
  let beats = generateEchoPulseInitialAdaptiveSequence(seed, level);
  let streak = 0;
  let blockOutcomes: EchoPulseBeatOutcome[] = [];

  // Advance through opening warmup beats (buttons must remain disabled during warmup).
  const warmups = beats.filter((b) => b.isWarmup);
  for (let w = 0; w < warmups.length; w += 1) {
    expect(screen.getByTestId(testId(GAME_ID, 'warmup-pill'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'btn-match'))).toBeDisabled();
    await advanceTime(clock, cfg.warmupBeatMs);
  }

  for (let scoredIdx = 0; scoredIdx < cfg.scoredBeats; scoredIdx += 1) {
    const scoredBeats = beats.filter((b) => !b.isWarmup);
    const beat = scoredBeats[scoredIdx];
    expect(beat).toBeDefined();

    const ruleBadge = screen.getByTestId(testId(GAME_ID, 'rule-badge'));
    expect(ruleBadge).toHaveTextContent(`${beat.nBack}-BACK ECHO`);
    expect(screen.getByTestId(testId(GAME_ID, 'btn-match'))).toHaveTextContent(
      `MATCH (${beat.nBack}-BACK)`,
    );
    onBeatSeen?.(beat, `${beat.nBack}-BACK ECHO`);

    await advanceTime(clock, 450);

    const choice = answerCorrectly
      ? beat.isMatch
        ? 'match'
        : 'different'
      : beat.isMatch
        ? 'different'
        : 'match';
    const button = screen.getByTestId(
      testId(GAME_ID, choice === 'match' ? 'btn-match' : 'btn-different'),
    );
    await fireEvent(button, 'pressIn');

    expect(screen.getByTestId(testId(GAME_ID, 'feedback-pill'))).toBeOnTheScreen();

    const outcome = evaluateEchoPulseBeat(beat, choice, 450, streak, beat.beatWindowMs);
    streak = outcome.streakAfter;
    blockOutcomes.push(outcome);

    if (blockOutcomes.length === ECHO_PULSE_ADAPTIVE_BLOCK_SIZE) {
      level = nextEchoPulseAdaptiveLevel(level, blockOutcomes);
      blockOutcomes = [];
      const remaining = cfg.scoredBeats - (scoredIdx + 1);
      if (remaining > 0) {
        blockIndex += 1;
        beats = generateEchoPulseAdaptiveBlock(
          seed,
          blockIndex,
          beats,
          level,
          Math.min(ECHO_PULSE_ADAPTIVE_BLOCK_SIZE, remaining),
        );
      }
    }

    await advanceTime(clock, FEEDBACK_PULSE_MS);
  }
}

describe('EchoPulseScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('opens the first-play tutorial, supports interactive completion & skip, and reaches intro cleanly', async () => {
    const freshStore = createInMemoryTutorialStore();
    const { unmount } = await render(
      <EchoPulseScreen
        clock={createFakeClock(0)}
        tutorialStore={freshStore}
        sessionSeed="echo-tut"
        persistSession={makeSessionPersister()}
      />,
    );

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();

    // Step 1: 1-Back Match
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-match')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    // Step 2: 1-Back Different -> Start Playing returns to intro
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-different')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-feedback-action')));

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    await unmount();

    // Also verify skip closes tutorial directly to intro on a fresh store.
    await render(
      <EchoPulseScreen
        clock={createFakeClock(0)}
        tutorialStore={createInMemoryTutorialStore()}
        sessionSeed="echo-skip"
        persistSession={makeSessionPersister()}
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays a high-accuracy Adaptive run via onPressIn, updates live nBack label to 3-Back, and persists dynamic challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'echo-adaptive-high';

    await render(
      <EchoPulseScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    expect(screen.getByTestId(testId(GAME_ID, 'play-stage'))).toBeOnTheScreen();

    const seenRuleLabels = new Set<string>();
    await playFullAdaptiveSession({
      seed,
      clock,
      answerCorrectly: true,
      onBeatSeen: (_beat, label) => seenRuleLabels.add(label),
    });

    // Live nBack label transitioned dynamically from 2-BACK ECHO up to 3-BACK ECHO.
    expect(seenRuleLabels.has('2-BACK ECHO')).toBe(true);
    expect(seenRuleLabels.has('3-BACK ECHO')).toBe(true);

    // Results screen and summary rows.
    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'stat-nback'))).toHaveTextContent('3-Back');
    expect(screen.getByTestId(testId(GAME_ID, 'stat-accuracy'))).toHaveTextContent('100% (16/16)');
    expect(screen.getByTestId(testId(GAME_ID, 'stat-score'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'stat-hits'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'stat-streak'))).toHaveTextContent('16');
    expect(screen.getByTestId(testId(GAME_ID, 'stat-rt'))).toBeOnTheScreen();

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeGreaterThan(0.75);
    expect(difficulty.challengeRating).toBeLessThanOrEqual(1);
    expect(persisted.session.normalizedResult).toBeGreaterThan(0.9);
  });

  it('steps live nBack DOWN to 1-Back on a low-accuracy Adaptive run and persists a low challengeRating', async () => {
    const clock = createFakeClock(0);
    const persister = makeSessionPersister();
    const seed = 'echo-adaptive-low';

    await render(
      <EchoPulseScreen
        clock={clock}
        tutorialStore={makeCompletedTutorialStore(GAME_ID, GAME_VERSION)}
        sessionSeed={seed}
        persistSession={persister}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    const seenRuleLabels = new Set<string>();
    await playFullAdaptiveSession({
      seed,
      clock,
      answerCorrectly: false,
      onBeatSeen: (_beat, label) => seenRuleLabels.add(label),
    });

    expect(seenRuleLabels.has('2-BACK ECHO')).toBe(true);
    expect(seenRuleLabels.has('1-BACK ECHO')).toBe(true);
    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'stat-nback'))).toHaveTextContent('1-Back');

    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const persisted = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const difficulty = persisted.session.difficulty as { level: string; challengeRating: number };
    expect(difficulty.level).toBe('adaptive');
    expect(difficulty.challengeRating).toBeLessThan(0.35);
    expect(difficulty.challengeRating).toBeGreaterThanOrEqual(0.15);
    expect(persisted.session.normalizedResult).toBe(0);
  });
});
