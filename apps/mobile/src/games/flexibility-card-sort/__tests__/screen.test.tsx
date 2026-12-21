/**
 * CardSortScreen integration tests.
 *
 * Renders the real screen with injected seams (fake clock, tutorial store,
 * fixed session seed, fake persister) and drives the full game loop with
 * fake timers: intro → tutorial → rule blocks → rule-switch notice → rounds
 * → results → persistence. Pause freeze semantics (including response-time
 * exclusion) and the dev-only QA force paths are covered too.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { createFakeClock, createInMemoryTutorialStore, createRng, testId } from '@/sdk';
import type { DifficultyLevel } from '@/sdk';
import type { CompleteSessionInput } from '@/db';
import { computeXp } from '@/rating/pipeline';

import { TUTORIAL_DEMO_SEED } from '../components/tutorial';
import { RULE_LABELS } from '../components/rule-banner';
import { generateRound, pickInitialRule, pickNextRule, planDiscoveryBlocks } from '../generator';
import { flexibilityParamsForLevel } from '../difficulty';
import CardSortScreen, { MISS_DISCOVERY_ADVANCE_MS } from '../screen';
import { seedToNumber } from '../session';
import type { SessionPersistence } from '../session';
import { GAME_ID } from '../types';
import type { Card, FlexibilityRawResult, GeneratedRound, RuleId } from '../types';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

const NOTICE_MS = 2000; // easy

/** Tutorial store that already completed the tutorial (skips first-play). */
function completedStore() {
  const store = createInMemoryTutorialStore();
  store.setTutorialState(GAME_ID, { completed: true, replayRequested: false, version: '1.0.0' });
  return store;
}

function makePersister(): SessionPersistence & { completeSession: jest.Mock } {
  const completeSession = jest.fn(
    async (input: CompleteSessionInput) => ({
      session: input.session,
      ledgerEntry: null,
      balance: 0,
    }),
  );
  return { completeSession } as SessionPersistence & { completeSession: jest.Mock };
}

async function renderScreen(options: {
  seed?: string;
  store?: ReturnType<typeof createInMemoryTutorialStore>;
  clock?: ReturnType<typeof createFakeClock>;
  persister?: ReturnType<typeof makePersister>;
} = {}) {
  const clock = options.clock ?? createFakeClock(0);
  const store = options.store ?? completedStore();
  const persister = options.persister ?? makePersister();
  const result = await render(
    <CardSortScreen
      clock={clock}
      tutorialStore={store}
      sessionSeed={options.seed ?? 'screen-test-seed'}
      persistSession={persister}
    />,
  );
  return { clock, store, persister, result };
}

/** Advance both the fake lifecycle clock and the jest timers (RNTL act is async). */
async function advanceTime(clock: ReturnType<typeof createFakeClock>, ms: number) {
  await act(async () => {
    clock.advance(ms);
    jest.advanceTimersByTime(ms);
  });
}

/**
 * Replay the deterministic generator for a fixed-level session: rules
 * alternate per block from the seed's initial rule, targets chain.
 */
function expectedRounds(seed: string, level: Exclude<DifficultyLevel, 'adaptive'>): GeneratedRound[] {
  const params = flexibilityParamsForLevel(level);
  let rule: RuleId = pickInitialRule(createRng(seed), params.numDimensions);
  let lastBlock = 0;
  const rounds: GeneratedRound[] = [];
  let prevTarget: Card | null = null;
  for (let roundIndex = 0; roundIndex < params.rounds; roundIndex += 1) {
    const block = Math.floor(roundIndex / params.switchEvery);
    if (block !== lastBlock) {
      rule = pickNextRule(createRng(seed), block, rule, params.numDimensions);
      lastBlock = block;
    }
    const round = generateRound({
      rng: createRng(seed),
      roundIndex,
      rule,
      numShapes: params.numShapes,
      numColors: params.numColors,
      numCounts: params.numCounts,
      numFills: params.numFills,
      numDimensions: params.numDimensions,
      prevTarget,
    });
    rounds.push(round);
    prevTarget = round.target;
  }
  return rounds;
}

async function startRound(seed: string, level: Exclude<DifficultyLevel, 'adaptive'> = 'easy') {
  const view = await renderScreen({ seed });
  await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', level)));
  await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
  return view;
}

async function pickCorrect(round: GeneratedRound) {
  await fireEvent.press(
    screen.getByTestId(`${testId(GAME_ID, 'card-grid')}.card.${round.correctIndex}`),
  );
}

describe('CardSortScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('renders the intro with difficulty options and starts a session', async () => {
    await renderScreen({ seed: 'intro' });

    expect(screen.getByTestId(testId(GAME_ID, 'intro'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'help'))).toBeOnTheScreen();
    for (const level of ['easy', 'normal', 'hard', 'expert', 'adaptive']) {
      expect(screen.getByTestId(testId(GAME_ID, 'difficulty', level))).toBeOnTheScreen();
    }

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'expert')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    expect(screen.getByTestId(testId(GAME_ID, 'round', '1'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'rule-banner'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'target-card'))).toBeOnTheScreen();
    expect(screen.getByTestId(`${testId(GAME_ID, 'card-grid')}.card.0`)).toBeOnTheScreen();
    expect(screen.getByTestId(`${testId(GAME_ID, 'card-grid')}.card.3`)).toBeOnTheScreen();
  });

  it('opens the tutorial on first play, walks the rule-switch demo, and does not reopen it', async () => {
    const store = createInMemoryTutorialStore();
    const { result } = await renderScreen({ seed: 'tut', store });

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-next')));

    const rng = createRng(TUTORIAL_DEMO_SEED);
    const demoRound1 = generateRound({
      rng,
      roundIndex: 0,
      rule: 'color',
      numShapes: 3,
      numColors: 3,
      prevTarget: null,
    });
    const demoRound2 = generateRound({
      rng,
      roundIndex: 1,
      rule: 'shape',
      numShapes: 3,
      numColors: 3,
      prevTarget: demoRound1.target,
    });

    // Demo round 1: match by color.
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-demo-status'))).toHaveTextContent(/by color/);
    await fireEvent.press(
      screen.getByTestId(`${testId(GAME_ID, 'tutorial-grid')}.card.${demoRound1.correctIndex}`),
    );

    // The rule-switch notice teaches the transition to shape.
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-notice'))).toHaveTextContent(
      RULE_LABELS.shape,
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-notice-continue')));

    // Demo round 2: now match by shape.
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-demo-status'))).toHaveTextContent(/by shape/);
    await fireEvent.press(
      screen.getByTestId(`${testId(GAME_ID, 'tutorial-grid')}.card.${demoRound2.correctIndex}`),
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-done')));

    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    // A fresh mount with the same store must not reopen the tutorial.
    await result.unmount();
    await render(
      <CardSortScreen clock={createFakeClock()} tutorialStore={store} sessionSeed="tut" />,
    );
    expect(screen.queryByTestId(testId(GAME_ID, 'tutorial'))).toBeNull();
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();

    // The help button requests a replay.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'help')));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
  });

  it('skips the tutorial via the dev-only QA button', async () => {
    await renderScreen({ seed: 'skip', store: createInMemoryTutorialStore() });
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-skip')));
    expect(screen.getByTestId(testId(GAME_ID, 'start'))).toBeOnTheScreen();
  });

  it('plays a full easy session across a rule switch and persists the record', async () => {
    const seed = 'screen-easy-seed';
    const { clock, persister } = await startRound(seed, 'easy');
    const rounds = expectedRounds(seed, 'easy'); // 8 rounds, 4+4 blocks

    for (let round = 0; round < 4; round += 1) {
      expect(screen.getByTestId(testId(GAME_ID, 'rule-banner-text'))).toHaveTextContent(
        RULE_LABELS[rounds[round].rule],
      );
      await pickCorrect(rounds[round]);
      expect(screen.getByTestId(testId(GAME_ID, 'round-correct'))).toBeOnTheScreen();
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'next-round')));
    }

    // Block boundary: the explicit rule-switch notice appears with the new rule.
    expect(screen.getByTestId(testId(GAME_ID, 'switch-notice'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'switch-notice-rule'))).toHaveTextContent(
      RULE_LABELS[rounds[4].rule],
    );

    // The notice auto-expires on the SDK-monotonic-clock timer.
    await advanceTime(clock, NOTICE_MS);
    expect(screen.queryByTestId(testId(GAME_ID, 'switch-notice'))).toBeNull();
    expect(screen.getByTestId(testId(GAME_ID, 'round', '5'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'rule-banner-text'))).toHaveTextContent(
      RULE_LABELS[rounds[4].rule],
    );

    for (let round = 4; round < 8; round += 1) {
      await pickCorrect(rounds[round]);
      if (round < 7) {
        await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'next-round')));
      }
    }

    // Final round: the result card's button leads to the results screen.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'next-round')));
    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'accuracy'))).toHaveTextContent('100%');
    expect(screen.getByTestId(testId(GAME_ID, 'switch-accuracy'))).toHaveTextContent('100%');
    expect(screen.getByTestId(testId(GAME_ID, 'best-streak'))).toHaveTextContent('8');

    // Flush the async persistence chain.
    await act(async () => {});

    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const input = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    expect(input.session.gameId).toBe('flexibility-card-sort');
    expect(input.session.seed).toBe(seedToNumber(seed));
    expect(input.session.durationMs).toBe(NOTICE_MS); // active play time only
    expect(input.session.xp).toBe(computeXp(1, 'easy')); // pipeline-backed default hook
    expect(input.session.normalizedResult).toBe(1);
    const raw = input.session.rawResult as FlexibilityRawResult;
    expect(raw.score).toBe(8 * 150); // 100 + full speed bonus per round
    expect(raw.postSwitchPlayed).toBe(1);
    expect(raw.postSwitchCorrect).toBe(1);
    expect(raw.diagnosticMetadata.gameVersion).toBe('2.1.0');
    expect(raw.diagnosticMetadata.seed).toBe(seed);
    expect(raw.difficulty).toBe('easy');
    expect(raw.forced).toBe(false);
    expect(input.session.difficulty).toEqual(
      expect.objectContaining({ level: 'easy', challengeRating: 0.2 }),
    );
  });

  it('lets the player skip the notice with tap-to-continue', async () => {
    const seed = 'notice-tap';
    const { clock } = await startRound(seed, 'easy');
    const rounds = expectedRounds(seed, 'easy');

    for (let round = 0; round < 4; round += 1) {
      await pickCorrect(rounds[round]);
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'next-round')));
    }
    expect(screen.getByTestId(testId(GAME_ID, 'switch-notice'))).toBeOnTheScreen();

    // Tap continue before the timer elapses.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'switch-notice-continue')));
    expect(screen.queryByTestId(testId(GAME_ID, 'switch-notice'))).toBeNull();
    expect(screen.getByTestId(testId(GAME_ID, 'round', '5'))).toBeOnTheScreen();
    expect(clock.now()).toBe(0); // no wall time was consumed
  });

  it('fails the round on a wrong pick and shows the correct match', async () => {
    const seed = 'wrong-pick';
    await startRound(seed, 'easy');
    const rounds = expectedRounds(seed, 'easy');

    const wrong = (rounds[0].correctIndex + 1) % 4;
    await fireEvent.press(screen.getByTestId(`${testId(GAME_ID, 'card-grid')}.card.${wrong}`));

    expect(screen.getByTestId(testId(GAME_ID, 'round-wrong'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'score'))).toHaveTextContent('Score 0');
    const correctCard = rounds[0].candidates[rounds[0].correctIndex];
    expect(screen.getByTestId(testId(GAME_ID, 'round-explainer'))).toHaveTextContent(
      new RegExp(`${correctCard.color}.*${correctCard.shape}`),
    );

    // The next round continues under the same rule (no switch mid-block).
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'next-round')));
    expect(screen.getByTestId(testId(GAME_ID, 'round', '2'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'rule-banner-text'))).toHaveTextContent(
      RULE_LABELS[rounds[1].rule],
    );
  });

  it('pauses: the opaque overlay appears, timers freeze, and response time excludes the pause', async () => {
    const { clock } = await startRound('pause-test', 'normal');
    const rounds = expectedRounds('pause-test', 'normal');

    await advanceTime(clock, 1000); // 1s of thinking time
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'pause')));
    expect(screen.getByTestId('flexibility-card-sort.pause-overlay')).toBeOnTheScreen();

    // Frozen: elapsed background time must not count toward the response time.
    await advanceTime(clock, 5000);
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'resume')));
    expect(screen.queryByTestId('flexibility-card-sort.pause-overlay')).toBeNull();

    // Pick immediately: responseMs ≈ 1000 → speed bonus 50*(1 - 1000/5000) = 40.
    await pickCorrect(rounds[0]);
    expect(screen.getByTestId(testId(GAME_ID, 'score'))).toHaveTextContent('Score 140');
  });

  it('force-win ends the session as a perfect run and marks it forced', async () => {
    const { persister } = await startRound('qa-win', 'normal');

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'forced-badge'))).toBeOnTheScreen();
    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const input = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    expect((input.session.rawResult as FlexibilityRawResult).forced).toBe(true);
    expect(input.session.normalizedResult).toBe(1);
  });

  it('force-lose ends the session as a failed run', async () => {
    const { persister } = await startRound('qa-lose', 'normal');

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-lose')));

    expect(screen.getByTestId(testId(GAME_ID, 'results'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'accuracy'))).toHaveTextContent('0%');
    expect(screen.getByTestId(testId(GAME_ID, 'mistakes'))).toHaveTextContent('1');
    await act(async () => {});
    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const input = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    expect((input.session.rawResult as FlexibilityRawResult).forced).toBe(true);
    expect(input.session.normalizedResult).toBe(0);
  });

  it('runs discovery stretches: unannounced rule, masked notice, reveal on a miss', async () => {
    // Find a normal-tier seed whose block 1 is planned as discovery.
    const params = flexibilityParamsForLevel('normal');
    let seed = '';
    for (let s = 0; s < 200; s += 1) {
      seed = `disc-screen-${s}`;
      if (
        planDiscoveryBlocks(seed, Math.ceil(params.rounds / params.switchEvery), params.discoveryRate)[1]
      ) {
        break;
      }
    }
    await startRound(seed, 'normal');
    const rounds = expectedRounds(seed, 'normal');

    // Block 0 stays cued: the banner announces each rule.
    for (let round = 0; round < 3; round += 1) {
      expect(screen.getByTestId(testId(GAME_ID, 'rule-banner-text'))).toBeOnTheScreen();
      await pickCorrect(rounds[round]);
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'next-round')));
    }

    // The switch notice masks the NEW rule for the discovery stretch.
    expect(screen.getByTestId(testId(GAME_ID, 'switch-notice-masked'))).toBeOnTheScreen();
    expect(screen.queryByTestId(testId(GAME_ID, 'switch-notice-rule'))).toBeNull();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'switch-notice-continue')));

    // Inside the stretch the banner is replaced by the neutral placeholder.
    expect(screen.getByTestId(testId(GAME_ID, 'rule-banner-masked'))).toHaveTextContent(
      /Infer the sorting rule/,
    );
    expect(screen.queryByTestId(testId(GAME_ID, 'rule-banner-text'))).toBeNull();

    // A correct sort confirms silently — no rule name may leak.
    await pickCorrect(rounds[3]);
    expect(screen.getByTestId(testId(GAME_ID, 'round-explainer'))).toHaveTextContent(
      /Kept — sorted correctly under the hidden rule/,
    );
    expect(screen.queryByTestId(testId(GAME_ID, 'rule-reveal'))).toBeNull();

    // A miss reveals exactly which rule was active (the teaching signal).
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'next-round')));
    const missRound = rounds[4];
    const wrongIndex = (missRound.correctIndex + 1) % missRound.candidates.length;
    await fireEvent.press(
      screen.getByTestId(`${testId(GAME_ID, 'card-grid')}.card.${wrongIndex}`),
    );
    expect(screen.getByTestId(testId(GAME_ID, 'rule-reveal'))).toHaveTextContent(
      new RegExp(`matched by ${missRound.rule}`),
    );
  });

  it('never enters a discovery stretch on easy (banner always labeled)', async () => {
    const seed = 'easy-cued-screen';
    const params = flexibilityParamsForLevel('easy');
    expect(planDiscoveryBlocks(seed, Math.ceil(params.rounds / params.switchEvery), params.discoveryRate)).toEqual([
      false,
      false,
    ]);
    await startRound(seed, 'easy');
    const rounds = expectedRounds(seed, 'easy');
    expect(screen.getByTestId(testId(GAME_ID, 'rule-banner-text'))).toHaveTextContent(
      RULE_LABELS[rounds[0].rule],
    );
    expect(screen.queryByTestId(testId(GAME_ID, 'rule-banner-masked'))).toBeNull();
  });
  it('persists the final adaptive challenge rating in the session record', async () => {
    // Regression: the record difficulty kept the SDK adaptive baseline (0.5)
    // instead of the computed final challenge rating.
    const { persister } = await renderScreen({ seed: 'adaptive-rating' });

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'difficulty', 'adaptive')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'qa-toggle')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'force-win')));
    await act(async () => {});

    expect(persister.completeSession).toHaveBeenCalledTimes(1);
    const input = persister.completeSession.mock.calls[0][0] as CompleteSessionInput;
    const raw = input.session.rawResult as FlexibilityRawResult;
    const difficulty = input.session.difficulty as { challengeRating: number };
    expect(difficulty.challengeRating).toBeCloseTo(raw.challengeRating);
    expect(difficulty.challengeRating).not.toBe(0.5);
  });

  it('auto-advances to the next round after 350ms without blocking manual tap', async () => {
    const seed = 'auto-advance-card-sort';
    const { clock } = await startRound(seed, 'easy');
    const rounds = expectedRounds(seed, 'easy');

    await pickCorrect(rounds[0]);
    expect(screen.getByTestId(testId(GAME_ID, 'round-correct'))).toBeOnTheScreen();

    await advanceTime(clock, 350);
    expect(screen.getByTestId(testId(GAME_ID, 'round', '2'))).toBeOnTheScreen();
  });

  it('performs leak-free unannounced shifts on Hard without showing a switch notice and holds miss feedback >= 1500ms', async () => {
    const params = flexibilityParamsForLevel('hard');
    let seed = '';
    for (let s = 0; s < 200; s += 1) {
      seed = `hard-unannounced-${s}`;
      if (
        planDiscoveryBlocks(seed, Math.ceil(params.rounds / params.switchEvery), params.discoveryRate)[1]
      ) {
        break;
      }
    }
    const { clock } = await startRound(seed, 'hard');
    const rounds = expectedRounds(seed, 'hard');

    // Hard block 0 has switchEvery = 3 rounds.
    for (let i = 0; i < params.switchEvery; i += 1) {
      await pickCorrect(rounds[i]);
      await advanceTime(clock, 350);
    }

    // Block 1 is discovery on Hard → skips SwitchNotice completely, lands directly on Round 4 masked!
    expect(screen.queryByTestId(testId(GAME_ID, 'switch-notice'))).toBeNull();
    expect(screen.getByTestId(testId(GAME_ID, 'round', '4'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'rule-banner-masked'))).toBeOnTheScreen();

    // Missing in a discovery block must hold feedback >= 1500ms (not wipe it in 350ms).
    const discoveryRound = rounds[params.switchEvery];
    const wrongIdx = (discoveryRound.correctIndex + 1) % discoveryRound.candidates.length;
    await fireEvent.press(
      screen.getByTestId(`${testId(GAME_ID, 'card-grid')}.card.${wrongIdx}`),
    );
    expect(screen.getByTestId(testId(GAME_ID, 'rule-reveal'))).toBeOnTheScreen();
    await advanceTime(clock, 1000);
    expect(screen.getByTestId(testId(GAME_ID, 'rule-reveal'))).toBeOnTheScreen();
    expect(MISS_DISCOVERY_ADVANCE_MS).toBeGreaterThanOrEqual(1500);
    await advanceTime(clock, MISS_DISCOVERY_ADVANCE_MS - 1000);
    expect(screen.getByTestId(testId(GAME_ID, 'round', '5'))).toBeOnTheScreen();
  });
});
