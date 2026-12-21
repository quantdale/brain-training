// Jest globals imported explicitly (repo has no @types/jest).
import { describe, expect, it } from '@jest/globals';
import { createRng } from '@/sdk';
import type { DifficultyLevel } from '@/sdk';

import { flexibilityGameReducer } from '../reducer';
import { continuationStamp, createInitialFlexibilityState, matchesUnder } from '../types';
import type { FlexibilityGameState } from '../types';
import { generateRound, pickInitialRule, pickNextRule, planDiscoveryBlocks } from '../generator';
import { perfectSessionScore, roundScore } from '../scoring';
import { FLEXIBILITY_DIFFICULTY_PARAMS } from '../difficulty';

function startSession(
  seed: string,
  level: DifficultyLevel = 'normal',
  sessionId = 's1',
): FlexibilityGameState {
  let state = createInitialFlexibilityState();
  state = flexibilityGameReducer(state, { type: 'select-difficulty', level });
  state = flexibilityGameReducer(state, { type: 'start-session', seed, sessionId, startedAtMs: 100 });
  return state;
}

function correctPick(state: FlexibilityGameState, responseMs = 0): FlexibilityGameState {
  return flexibilityGameReducer(state, {
    type: 'pick-card',
    index: state.round?.correctIndex ?? 0,
    responseMs,
  });
}

function wrongPick(state: FlexibilityGameState, responseMs = 0): FlexibilityGameState {
  const wrong = ((state.round?.correctIndex ?? 0) + 1) % 4;
  return flexibilityGameReducer(state, { type: 'pick-card', index: wrong, responseMs });
}

function next(state: FlexibilityGameState): FlexibilityGameState {
  return flexibilityGameReducer(state, { stamp: continuationStamp(state), type: 'next-round' });
}

function expireNotice(state: FlexibilityGameState): FlexibilityGameState {
  return flexibilityGameReducer(state, { type: 'notice-expired' });
}

/** Play `count` correct rounds (pick + next-round each). */
function playCorrectRounds(state: FlexibilityGameState, count: number): FlexibilityGameState {
  let current = state;
  for (let i = 0; i < count; i += 1) {
    current = next(correctPick(current));
  }
  return current;
}

describe('select-difficulty', () => {
  it('selects a level in the intro', () => {
    const state = flexibilityGameReducer(createInitialFlexibilityState(), {
      type: 'select-difficulty',
      level: 'hard',
    });
    expect(state.difficulty).toBe('hard');
  });

  it('ignores selection mid-session', () => {
    const state = flexibilityGameReducer(startSession('x'), {
      type: 'select-difficulty',
      level: 'easy',
    });
    expect(state.difficulty).toBe('normal');
  });
});

describe('start-session', () => {
  it('resolves the difficulty and opens round 1 in roundActive', () => {
    const state = startSession('seed-1');
    expect(state.phase).toBe('roundActive');
    expect(state.profile?.level).toBe('normal');
    expect(state.round).not.toBeNull();
    expect(state.round?.candidates).toHaveLength(4);
    expect(state.roundIndex).toBe(0);
    expect(state.rounds).toBe(FLEXIBILITY_DIFFICULTY_PARAMS.normal.rounds);
    expect(state.switchEvery).toBe(FLEXIBILITY_DIFFICULTY_PARAMS.normal.switchEvery);
    expect(state.blockIndex).toBe(0);
    expect(state.roundsInBlock).toBe(0);
    expect(state.lastPickIndex).toBe(-1);
    expect(state.stats).toEqual({
      score: 0,
      roundsPlayed: 0,
      correctPicks: 0,
      mistakes: 0,
      bestStreak: 0,
      streak: 0,
      totalResponseMs: 0,
      scoredPicks: 0,
      postSwitchPlayed: 0,
      postSwitchCorrect: 0,
      discoveryPlayed: 0,
      discoveryCorrect: 0,
      perseverativeErrors: 0,
    });
    expect(state.sessionId).toBe('s1');
    expect(state.startedAtMs).toBe(100);
  });

  it('opens cued (block 0 is never a discovery stretch)', () => {
    for (const seed of ['d-open-1', 'd-open-2', 'd-open-3']) {
      expect(startSession(seed).discoveryBlock).toBe(false);
    }
  });

  it('opens with the seed-derived rule and generates round 1 deterministically', () => {
    const a = startSession('det');
    const b = startSession('det');
    const rule = pickInitialRule(createRng('det'));
    expect(a.rule).toBe(rule);
    expect(a.round).toEqual(b.round);
    expect(a.round).toEqual(
      generateRound({
        rng: createRng('det'),
        roundIndex: 0,
        rule,
        numShapes: 3,
        numColors: 3,
        prevTarget: null,
      }),
    );
  });

  it('uses the selected difficulty params', () => {
    const expert = startSession('e', 'expert');
    expect(expert.rounds).toBe(12);
    expect(expert.switchEvery).toBe(3);
    expect(expert.profile?.parameters.numShapes).toBe(4);
    const adaptive = startSession('a', 'adaptive');
    expect(adaptive.switchEvery).toBe(4);
  });
});

describe('pick-card', () => {
  it('scores a correct pick with the speed bonus', () => {
    let state = startSession('pick-c');
    const speedTargetMs = 5000;
    state = flexibilityGameReducer(state, { type: 'pick-card', index: state.round!.correctIndex, responseMs: 1000 });
    expect(state.phase).toBe('roundResult');
    expect(state.roundOutcome).toBe('correct');
    expect(state.stats.roundsPlayed).toBe(1);
    expect(state.stats.correctPicks).toBe(1);
    expect(state.stats.mistakes).toBe(0);
    expect(state.stats.scoredPicks).toBe(1);
    expect(state.stats.totalResponseMs).toBe(1000);
    expect(state.stats.streak).toBe(1);
    expect(state.stats.bestStreak).toBe(1);
    expect(state.stats.score).toBe(roundScore(true, 1000, speedTargetMs));
    expect(state.lastPickIndex).toBe(state.round!.correctIndex);
  });

  it('penalizes a wrong pick: 0 score, mistake counted, streak reset', () => {
    const state = wrongPick(startSession('pick-w'), 500);
    expect(state.phase).toBe('roundResult');
    expect(state.roundOutcome).toBe('wrong');
    expect(state.stats.roundsPlayed).toBe(1);
    expect(state.stats.correctPicks).toBe(0);
    expect(state.stats.mistakes).toBe(1);
    expect(state.stats.streak).toBe(0);
    expect(state.stats.score).toBe(0);
    expect(state.stats.totalResponseMs).toBe(500);
  });

  it('is ignored outside roundActive (notice, result, paused)', () => {
    const inNotice = playCorrectRounds(startSession('x'), 3); // block of 3 done → notice
    expect(inNotice.phase).toBe('ruleSwitchNotice');
    const after = flexibilityGameReducer(inNotice, { type: 'pick-card', index: 0, responseMs: 1 });
    expect(after.phase).toBe('ruleSwitchNotice');

    const inResult = correctPick(startSession('r'));
    const afterResult = flexibilityGameReducer(inResult, { type: 'pick-card', index: 0, responseMs: 1 });
    expect(afterResult.stats.roundsPlayed).toBe(1);

    const paused = flexibilityGameReducer(startSession('p'), { type: 'pause' });
    const afterPaused = flexibilityGameReducer(paused, {
      type: 'pick-card',
      index: 0,
      responseMs: 1,
    });
    expect(afterPaused.stats.roundsPlayed).toBe(0);
  });

  it('counts post-switch rounds (the flexibility diagnostic)', () => {
    // easy: switchEvery 4 → after 4 correct rounds the rule switches.
    let state = playCorrectRounds(startSession('ps', 'easy'), 4);
    expect(state.phase).toBe('ruleSwitchNotice');
    state = expireNotice(state);
    expect(state.phase).toBe('roundActive');
    expect(state.blockIndex).toBe(1);
    expect(state.roundsInBlock).toBe(0);

    state = correctPick(state);
    expect(state.stats.postSwitchPlayed).toBe(1);
    expect(state.stats.postSwitchCorrect).toBe(1);
    expect(state.stats.postSwitchCorrect).toBeLessThanOrEqual(state.stats.postSwitchPlayed);

    // A wrong pick on a post-switch round counts the attempt but not the hit.
    let state2 = playCorrectRounds(startSession('ps2', 'easy'), 4);
    state2 = expireNotice(next(state2));
    state2 = wrongPick(state2);
    expect(state2.stats.postSwitchPlayed).toBe(1);
    expect(state2.stats.postSwitchCorrect).toBe(0);
  });
});

describe('next-round', () => {
  it('continues within a block: same rule, next round generated', () => {
    let state = startSession('nr');
    const firstTarget = state.round!.target;
    const firstRule = state.rule;
    state = next(correctPick(state));
    expect(state.phase).toBe('roundActive');
    expect(state.roundIndex).toBe(1);
    expect(state.roundsInBlock).toBe(1);
    expect(state.rule).toBe(firstRule);
    expect(state.round?.rule).toBe(firstRule);
    expect(state.round?.target).not.toEqual(firstTarget);
    expect(state.prevTarget).toEqual(firstTarget);
    expect(state.lastPickIndex).toBe(-1);
  });

  it('enters the rule-switch notice at a block boundary on cued tiers', () => {
    const initial = pickInitialRule(createRng('block'), 3);
    let state = playCorrectRounds(startSession('block', 'easy'), 4);
    expect(state.phase).toBe('ruleSwitchNotice');
    expect(state.rule).toBe(pickNextRule(createRng('block'), 1, initial, 3));
    expect(state.blockIndex).toBe(1);
    expect(state.roundsInBlock).toBe(0);
    expect(state.round).toBeNull();
    expect(state.roundOutcome).toBeNull();
    expect(state.roundIndex).toBe(4);
    expect(state.prevTarget).not.toBeNull();
  });

  it('adapts the switch frequency at a block boundary (adaptive) with unannounced discovery shifts', () => {
    // adaptive: switchEvery 4; a perfect first block → 3 (harder, floored >= 3 for discovery).
    let state = playCorrectRounds(startSession('ad', 'adaptive'), 4);
    expect(['ruleSwitchNotice', 'roundActive']).toContain(state.phase);
    expect(state.blockIndex).toBe(1);
    expect(state.switchEvery).toBe(3);
    // a half-correct block (2/4) → 5 (easier).
    let state2 = startSession('ad2', 'adaptive');
    state2 = next(correctPick(state2));
    state2 = next(correctPick(state2));
    state2 = next(wrongPick(state2));
    state2 = next(wrongPick(state2));
    // Discovery shifts on adaptive skip ruleSwitchNotice cleanly (zero leak).
    expect(state2.discoveryBlock ? state2.phase === 'roundActive' : state2.phase === 'ruleSwitchNotice').toBe(true);
    expect(state2.blockIndex).toBe(1);
    expect(state2.switchEvery).toBe(5);
  });

  it('tracks prevRule and counts WCST perseverative errors when picking a card matching the previous rule', () => {
    // Easy: 4 rounds per block, cued switch to a new rule on block 1.
    let state = playCorrectRounds(startSession('persev-seed', 'easy'), 4);
    const prevRule = state.prevRule;
    expect(prevRule).not.toBeNull();
    expect(prevRule).not.toBe(state.rule);
    state = expireNotice(state);
    expect(state.round).not.toBeNull();
    const perseverativeIndex = state.round!.candidates.findIndex(
      (card, idx) =>
        idx !== state.round!.correctIndex &&
        matchesUnder(prevRule!, card, state.round!.target),
    );
    expect(perseverativeIndex).toBeGreaterThanOrEqual(0);
    state = flexibilityGameReducer(state, {
      type: 'pick-card',
      index: perseverativeIndex,
      responseMs: 250,
    });
    expect(state.roundOutcome).toBe('wrong');
    expect(state.stats.mistakes).toBe(1);
    expect(state.stats.perseverativeErrors).toBe(1);
  });

  it('moves to results after the final round', () => {
    let state = startSession('final', 'easy'); // 8 rounds, 4+4 with one notice
    for (let round = 0; round < 4; round += 1) {
      state = next(correctPick(state));
    }
    state = expireNotice(state);
    for (let round = 0; round < 4; round += 1) {
      state = next(correctPick(state));
    }
    expect(state.phase).toBe('results');
    expect(state.stats.roundsPlayed).toBe(8);
    expect(state.stats.correctPicks).toBe(8);
    expect(state.stats.score).toBe(perfectSessionScore(FLEXIBILITY_DIFFICULTY_PARAMS.easy));
    expect(state.stats.postSwitchPlayed).toBe(1);
    expect(state.stats.postSwitchCorrect).toBe(1);
  });

  it('is ignored outside roundResult', () => {
    const inActive = startSession('n');
    const after = flexibilityGameReducer(inActive, { stamp: continuationStamp(inActive), type: 'next-round' });
    expect(after.roundIndex).toBe(0);
  });
});

describe('discovery stretches (unannounced rule)', () => {
  /** Find a seed where block 1 of a normal session is planned as discovery. */
  function seedWithDiscoveryBlock1(): string {
    for (let s = 0; s < 200; s += 1) {
      const seed = `disc-${s}`;
      if (planDiscoveryBlocks(seed, Math.ceil(10 / 3), FLEXIBILITY_DIFFICULTY_PARAMS.normal.discoveryRate)[1]) {
        return seed;
      }
    }
    throw new Error('no discovery seed found');
  }

  it('enters a discovery block with the rule unannounced and tracks inference stats', () => {
    const seed = seedWithDiscoveryBlock1();
    let state = playCorrectRounds(startSession(seed, 'normal'), 3); // first block done
    expect(state.phase).toBe('ruleSwitchNotice');
    // The NEW block's plan flag is already visible during the notice so the
    // UI can mask the announcement.
    expect(state.discoveryBlock).toBe(true);
    state = expireNotice(state);
    expect(state.phase).toBe('roundActive');
    expect(state.discoveryBlock).toBe(true);

    // A correct pick in the dark: counted as inferred-correct.
    state = correctPick(state);
    expect(state.stats.discoveryPlayed).toBe(1);
    expect(state.stats.discoveryCorrect).toBe(1);
  });

  it('counts a missed discovery round as played but not inferred', () => {
    const seed = seedWithDiscoveryBlock1();
    let state = expireNotice(playCorrectRounds(startSession(seed, 'normal'), 3));
    state = wrongPick(state);
    expect(state.stats.discoveryPlayed).toBe(1);
    expect(state.stats.discoveryCorrect).toBe(0);
    expect(state.stats.mistakes).toBe(1);
  });

  it('keeps cued blocks out of the discovery stats', () => {
    // Easy plans no discovery blocks at all.
    let state = playCorrectRounds(startSession('cued-only', 'easy'), 4);
    expect(state.phase).toBe('ruleSwitchNotice');
    expect(state.discoveryBlock).toBe(false);
    state = expireNotice(state);
    state = correctPick(state);
    expect(state.stats.discoveryPlayed).toBe(0);
    expect(
      planDiscoveryBlocks('cued-only', 2, FLEXIBILITY_DIFFICULTY_PARAMS.easy.discoveryRate),
    ).toEqual([false, false]);
  });

  it('force-win replays the deterministic plan into the discovery stats', () => {
    const seed = 'force-disc';
    const params = FLEXIBILITY_DIFFICULTY_PARAMS.normal;
    const forced = flexibilityGameReducer(startSession(seed, 'normal'), { type: 'qa/force-win' });
    const plan = planDiscoveryBlocks(seed, Math.ceil(params.rounds / params.switchEvery), params.discoveryRate);
    let expected = 0;
    for (let b = 0; b < plan.length; b += 1) {
      if (plan[b]) expected += Math.min(params.switchEvery, params.rounds - b * params.switchEvery);
    }
    expect(forced.stats.discoveryPlayed).toBe(expected);
    expect(forced.stats.discoveryCorrect).toBe(expected);
  });
});

describe('notice-expired / notice-continue', () => {
  it('generates the next round under the new rule on expiry', () => {
    let state = playCorrectRounds(startSession('ne', 'easy'), 4);
    const newRule = state.rule;
    expect(state.phase).toBe('ruleSwitchNotice');
    state = expireNotice(state);
    expect(state.phase).toBe('roundActive');
    expect(state.round?.rule).toBe(newRule);
    expect(state.roundIndex).toBe(4);
    expect(state.roundsInBlock).toBe(0);
    expect(state.round).not.toBeNull();
  });

  it('tap-to-continue behaves identically to expiry', () => {
    const initial = pickInitialRule(createRng('nc'), 3);
    let state = playCorrectRounds(startSession('nc', 'easy'), 4);
    state = flexibilityGameReducer(state, { type: 'notice-continue' });
    expect(state.phase).toBe('roundActive');
    expect(state.round?.rule).toBe(pickNextRule(createRng('nc'), 1, initial, 3));
  });

  it('is ignored while paused', () => {
    let state = playCorrectRounds(startSession('np', 'easy'), 4);
    state = flexibilityGameReducer(state, { type: 'pause' });
    expect(state.paused).toBe(true);
    const after = expireNotice(state);
    expect(after.phase).toBe('ruleSwitchNotice');
  });

  it('is ignored outside the notice phase', () => {
    const inActive = startSession('x');
    expect(expireNotice(inActive).phase).toBe('roundActive');
  });
});

describe('pause / resume', () => {
  it('pauses during any session phase and resumes from paused', () => {
    const inActive = flexibilityGameReducer(startSession('p'), { type: 'pause' });
    expect(inActive.paused).toBe(true);
    const resumed = flexibilityGameReducer(inActive, { type: 'resume' });
    expect(resumed.paused).toBe(false);
    expect(flexibilityGameReducer(resumed, { type: 'resume' }).paused).toBe(false);

    const inResult = correctPick(startSession('p2'));
    expect(flexibilityGameReducer(inResult, { type: 'pause' }).paused).toBe(true);

    const inNotice = playCorrectRounds(startSession('p3', 'easy'), 4);
    expect(flexibilityGameReducer(inNotice, { type: 'pause' }).paused).toBe(true);
  });

  it('cannot pause in the intro or on results, or twice', () => {
    const inIntro = flexibilityGameReducer(createInitialFlexibilityState(), { type: 'pause' });
    expect(inIntro.paused).toBe(false);
    let state = flexibilityGameReducer(startSession('p4'), { type: 'pause' });
    state = flexibilityGameReducer(state, { type: 'pause' });
    expect(state.paused).toBe(true);
  });
});

describe('tutorial actions', () => {
  it('opens and closes the tutorial', () => {
    const opened = flexibilityGameReducer(createInitialFlexibilityState(), { type: 'tutorial-open' });
    expect(opened.tutorialOpen).toBe(true);
    expect(flexibilityGameReducer(opened, { type: 'tutorial-close' }).tutorialOpen).toBe(false);
  });
});

describe('session finalization + persistence states', () => {
  it('stores the finalization payload', () => {
    const state = flexibilityGameReducer(createInitialFlexibilityState(), {
      type: 'session-finalized',
      xp: 12,
      normalized: 0.75,
      activeDurationMs: 30_000,
      pausedDurationMs: 2_000,
      completedAtMs: 30_100,
    });
    expect(state.xp).toBe(12);
    expect(state.normalized).toBe(0.75);
    expect(state.activeDurationMs).toBe(30_000);
  });

  it('tracks persistence progress', () => {
    let state = flexibilityGameReducer(createInitialFlexibilityState(), { type: 'persistence-started' });
    expect(state.persistState).toBe('started');
    state = flexibilityGameReducer(state, { type: 'persistence-failed', message: 'boom' });
    expect(state.persistState).toBe('failed');
    expect(state.lastError).toBe('boom');
    expect(flexibilityGameReducer(state, { type: 'persistence-succeeded' }).persistState).toBe(
      'succeeded',
    );
  });
});

describe('QA force hooks (state shaping)', () => {
  it('force-win ends the session as a perfect run', () => {
    const state = flexibilityGameReducer(correctPick(startSession('qa-win')), { type: 'qa/force-win' });
    expect(state.phase).toBe('results');
    expect(state.forced).toBe(true);
    const rounds = FLEXIBILITY_DIFFICULTY_PARAMS.normal.rounds;
    expect(state.stats.roundsPlayed).toBe(rounds);
    expect(state.stats.correctPicks).toBe(rounds);
    expect(state.stats.mistakes).toBe(0);
    expect(state.stats.score).toBe(perfectSessionScore(FLEXIBILITY_DIFFICULTY_PARAMS.normal));
    expect(state.stats.bestStreak).toBe(rounds);
    // normal: switchEvery 3 → ceil(10/3) - 1 = 3 post-switch rounds, all correct.
    expect(state.stats.postSwitchPlayed).toBe(3);
    expect(state.stats.postSwitchCorrect).toBe(3);
  });

  it('force-lose ends the session with the current round failed', () => {
    const midRound = startSession('qa-lose');
    const state = flexibilityGameReducer(midRound, { type: 'qa/force-lose' });
    expect(state.phase).toBe('results');
    expect(state.forced).toBe(true);
    expect(state.stats.roundsPlayed).toBe(1);
    expect(state.stats.correctPicks).toBe(0);
    expect(state.stats.mistakes).toBe(1);
    expect(state.stats.streak).toBe(0);
  });

  it('force-lose from a scored round result keeps the recorded outcome', () => {
    const scored = correctPick(startSession('qa-lose2'));
    expect(scored.roundOutcome).toBe('correct');
    const state = flexibilityGameReducer(scored, { type: 'qa/force-lose' });
    expect(state.stats.roundsPlayed).toBe(1);
    expect(state.stats.correctPicks).toBe(1);
    expect(state.stats.mistakes).toBe(0);
  });

  it('force-lose from the notice phase counts nothing', () => {
    const inNotice = playCorrectRounds(startSession('qa-lose3', 'easy'), 4);
    const state = flexibilityGameReducer(inNotice, { type: 'qa/force-lose' });
    expect(state.stats.roundsPlayed).toBe(4);
    expect(state.stats.correctPicks).toBe(4);
  });

  it('force actions are no-ops in intro/results', () => {
    const intro = flexibilityGameReducer(createInitialFlexibilityState(), { type: 'qa/force-win' });
    expect(intro.phase).toBe('intro');
    const results = flexibilityGameReducer(correctPick(startSession('q')), { type: 'qa/force-win' });
    const after = flexibilityGameReducer(results, { type: 'qa/force-lose' });
    expect(after.phase).toBe('results');
    expect(after.forced).toBe(true);
  });

  it('force-state seeds and sets the difficulty for the next session (intro only)', () => {
    let state = flexibilityGameReducer(createInitialFlexibilityState(), {
      type: 'qa/force-state',
      patch: { seed: 'qa-seed-7', difficulty: 'expert' },
    });
    expect(state.seedOverride).toBe('qa-seed-7');
    expect(state.difficulty).toBe('expert');
    // numeric seeds normalize to strings
    state = flexibilityGameReducer(createInitialFlexibilityState(), {
      type: 'qa/force-state',
      patch: { seed: 42 },
    });
    expect(state.seedOverride).toBe('42');
    // invalid difficulty is ignored
    state = flexibilityGameReducer(createInitialFlexibilityState(), {
      type: 'qa/force-state',
      patch: { difficulty: 'insane' as DifficultyLevel },
    });
    expect(state.difficulty).toBe('normal');
    // ignored mid-session
    const mid = flexibilityGameReducer(startSession('x'), {
      type: 'qa/force-state',
      patch: { seed: 'nope' },
    });
    expect(mid.seedOverride).toBeNull();
  });
});

describe('restart resets the previous session outcome', () => {
  it('clears the authoritative completion outcome when a new session starts', () => {
    let state = startSession('stale-outcome-1');
    state = flexibilityGameReducer(state, {
      type: 'completion-outcome-received',
      xp: 40,
      currency: 7,
      deltas: [{ domain: 'flexibility', delta: 0.1, ratingAfter: 0.6 }],
    });
    expect(state.authoritativeXp).toBe(40);

    state = flexibilityGameReducer(state, {
      type: 'start-session',
      seed: 'stale-outcome-2',
      sessionId: 's2',
      startedAtMs: 200,
    });
    // The results row prefers authoritativeXp; a stale value from the previous
    // session must not bleed into the fresh one.
    expect(state.authoritativeXp).toBeNull();
    expect(state.authoritativeCurrency).toBeNull();
    expect(state.authoritativeDeltas).toEqual([]);
  });
});
