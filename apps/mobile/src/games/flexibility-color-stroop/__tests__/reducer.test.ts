// Jest globals imported explicitly (repo has no @jest/globals).
import { describe, expect, it } from '@jest/globals';
import { createRng } from '@/sdk';
import type { DifficultyLevel } from '@/sdk';

import { colorStroopGameReducer } from '../reducer';
import { inputStamp, createInitialColorStroopState } from '../types';
import type { ColorStroopGameState } from '../types';
import { generateTrials } from '../generator';
import { perfectSessionScore } from '../scoring';
import { COLOR_STROOP_DIFFICULTY_PARAMS } from '../difficulty';

function startSession(
  seed: string,
  level: DifficultyLevel = 'normal',
  sessionId = 's1',
): ColorStroopGameState {
  let state = createInitialColorStroopState();
  state = colorStroopGameReducer(state, { type: 'select-difficulty', level });
  state = colorStroopGameReducer(state, { nowMs: 100, type: 'start-session', seed, sessionId, startedAtMs: 100 });
  return state;
}

describe('select-difficulty', () => {
  it('selects a level in the intro', () => {
    const state = colorStroopGameReducer(createInitialColorStroopState(), { type: 'select-difficulty', level: 'hard' });
    expect(state.difficulty).toBe('hard');
  });

  it('ignores selection mid-session', () => {
    const state = colorStroopGameReducer(startSession('x'), { type: 'select-difficulty', level: 'easy' });
    expect(state.difficulty).toBe('normal');
  });
});

describe('start-session', () => {
  it('resolves the difficulty and opens the first trial in the stimulus phase', () => {
    const state = startSession('seed-1');
    expect(state.phase).toBe('stimulus');
    expect(state.profile?.level).toBe('normal');
    expect(state.trials).toHaveLength(15);
    expect(state.trialIndex).toBe(0);
    expect(state.currentRule).toBe('ink');
    expect(state.stats).toEqual({
      score: 0,
      trialsPlayed: 0,
      correctTrials: 0,
      bestStreak: 0,
      streak: 0,
      postFlipCorrect: 0,
      correctResponseSamples: 0,
      totalResponseTimeMs: 0,
      fastestResponseMs: Number.POSITIVE_INFINITY,
      totalTrialSpeedBonus: 0,
      congruentResponseSamples: 0,
      congruentTotalResponseMs: 0,
      incongruentResponseSamples: 0,
      incongruentTotalResponseMs: 0,
    });
    expect(state.sessionId).toBe('s1');
    expect(state.startedAtMs).toBe(100);
  });

  it('generates the same trials for the same seed (determinism)', () => {
    const a = startSession('det');
    const b = startSession('det');
    expect(a.trials).toEqual(b.trials);
    expect(a.trials).toEqual(
      generateTrials({
        rng: createRng('det'),
        params: COLOR_STROOP_DIFFICULTY_PARAMS.normal,
      }),
    );
  });

  it('uses the selected difficulty params', () => {
    const expert = startSession('e', 'expert');
    expect(expert.trials).toHaveLength(25);
    expect(expert.profile?.parameters.trials).toBe(25);
    const adaptive = startSession('a', 'adaptive');
    expect(adaptive.trials).toHaveLength(15);
  });
});

describe('submit-answer', () => {
  it('validates answers and updates stats', () => {
    let state = startSession('answer-test');
    const trial = state.trials[0];
    const correctAnswer = trial.correctAnswer;

    // Submit correct answer.
    state = colorStroopGameReducer(state, { stamp: inputStamp(state), type: 'submit-answer', answer: correctAnswer, nowMs: state.roundStartedAtMs + 500 });
    expect(state.phase).toBe('feedback');
    expect(state.currentCorrect).toBe(true);
    expect(state.stats.correctTrials).toBe(1);
    expect(state.stats.score).toBeGreaterThan(0);
  });

  it('fails on wrong answer', () => {
    let state = startSession('wrong-answer');
    const trial = state.trials[0];
    const wrongAnswer = trial.correctAnswer === 'red' ? 'blue' : 'red';

    state = colorStroopGameReducer(state, { stamp: inputStamp(state), type: 'submit-answer', answer: wrongAnswer, nowMs: state.roundStartedAtMs + 500 });
    expect(state.phase).toBe('feedback');
    expect(state.currentCorrect).toBe(false);
    expect(state.stats.correctTrials).toBe(0);
    expect(state.stats.streak).toBe(0);
  });

  it('is ignored during feedback / results / intro phases', () => {
    // In feedback phase (after answering).
    let state = startSession('x');
    const trial = state.trials[0];
    state = colorStroopGameReducer(state, { stamp: inputStamp(state), type: 'submit-answer', answer: trial.correctAnswer, nowMs: state.roundStartedAtMs + 500 });
    expect(state.phase).toBe('feedback');
    state = colorStroopGameReducer(state, { stamp: inputStamp(state), type: 'submit-answer', answer: 'red', nowMs: state.roundStartedAtMs + 500 });
    expect(state.phase).toBe('feedback'); // Still in feedback, no double counting.

    // In intro phase.
    state = colorStroopGameReducer(createInitialColorStroopState(), { stamp: inputStamp(createInitialColorStroopState()), type: 'submit-answer', answer: 'red', nowMs: createInitialColorStroopState().roundStartedAtMs + 500 });
    expect(state.phase).toBe('intro');
  });
});

describe('next-trial', () => {
  it('advances to the next trial', () => {
    let state = startSession('advance');
    const trial = state.trials[0];

    // Answer correctly.
    state = colorStroopGameReducer(state, { stamp: inputStamp(state), type: 'submit-answer', answer: trial.correctAnswer, nowMs: state.roundStartedAtMs + 500 });
    expect(state.phase).toBe('feedback');

    // Move to next trial.
    state = colorStroopGameReducer(state, { stamp: inputStamp(state), nowMs: state.roundStartedAtMs + (state.currentResponseTimeMs ?? 0), type: 'next-trial' });
    expect(state.phase).toBe('stimulus');
    expect(state.trialIndex).toBe(1);
  });

  it('moves to results after the final trial', () => {
    let state = startSession('final', 'easy'); // 10 trials
    for (let i = 0; i < 10; i += 1) {
      // If we're in flipCue phase (from a rule flip), dismiss it first.
      if (state.phase === 'flipCue') {
        state = colorStroopGameReducer(state, { stamp: inputStamp(state), nowMs: state.deadlineMs, type: 'dismiss-flip-cue' });
      }
      expect(state.phase).toBe('stimulus');
      const trial = state.trials[state.trialIndex];
      state = colorStroopGameReducer(state, { stamp: inputStamp(state), type: 'submit-answer', answer: trial.correctAnswer, nowMs: state.roundStartedAtMs + 500 });
      expect(state.phase).toBe('feedback');
      state = colorStroopGameReducer(state, { stamp: inputStamp(state), nowMs: state.roundStartedAtMs + (state.currentResponseTimeMs ?? 0), type: 'next-trial' });
    }
    expect(state.phase).toBe('results');
    expect(state.stats.trialsPlayed).toBe(10);
    expect(state.stats.correctTrials).toBe(10);
  });
});

describe('rule flips (live flow)', () => {
  it('flips the rule through feedback → next-trial → flipCue → dismiss', () => {
    let state = startSession('flip-flow', 'easy');
    let lastStimulusRule = state.currentRule;
    let flips = 0;
    for (let i = 0; i < 10; i += 1) {
      // The rule change is owned by `next-trial` + the cue dismissal; the old
      // `show-flip-cue` action was removed in Campaign 027 because nothing
      // dispatched it and it lacked a phase guard.
      if (state.phase === 'flipCue') {
        expect(state.showingFlipCue).toBe(true);
        expect(state.currentRule).not.toBe(lastStimulusRule);
        flips += 1;
        state = colorStroopGameReducer(state, { stamp: inputStamp(state), nowMs: state.deadlineMs, type: 'dismiss-flip-cue' });
        expect(state.phase).toBe('stimulus');
        lastStimulusRule = state.currentRule;
      }
      expect(state.phase).toBe('stimulus');
      const trial = state.trials[state.trialIndex];
      state = colorStroopGameReducer(state, {
        stamp: inputStamp(state),
        type: 'submit-answer',
        answer: trial.correctAnswer,
        nowMs: state.roundStartedAtMs + 500,
      });
      state = colorStroopGameReducer(state, { stamp: inputStamp(state), nowMs: state.roundStartedAtMs + (state.currentResponseTimeMs ?? 0), type: 'next-trial' });
    }
    expect(flips).toBeGreaterThan(0);
  });

  it('dismiss-flip-cue is a no-op outside the flipCue phase', () => {
    const state = startSession('dismiss-guard');
    expect(state.phase).toBe('stimulus');
    const after = colorStroopGameReducer(state, { stamp: inputStamp(state), nowMs: state.deadlineMs, type: 'dismiss-flip-cue' });
    expect(after).toBe(state);
  });
});

describe('trial-timeout', () => {
  it('scores the unanswered trial as wrong and continues the session', () => {
    let state = startSession('timeout-test');
    state = colorStroopGameReducer(state, { stamp: inputStamp(state), type: 'trial-timeout', nowMs: state.roundStartedAtMs + 1500 });
    expect(state.phase).toBe('feedback');
    expect(state.currentCorrect).toBe(false);
    expect(state.currentAnswer).toBeNull();
    expect(state.stats.trialsPlayed).toBe(1);
    expect(state.stats.correctTrials).toBe(0);
    expect(state.stats.streak).toBe(0);
    expect(state.stats.totalResponseTimeMs).toBe(0);
    expect(state.stats.correctResponseSamples).toBe(0);

    // The session must continue after a slow trial.
    state = colorStroopGameReducer(state, { stamp: inputStamp(state), nowMs: state.roundStartedAtMs + (state.currentResponseTimeMs ?? 0), type: 'next-trial' });
    expect(state.phase).toBe('stimulus');
    expect(state.trialIndex).toBe(1);
  });

  it('is ignored while paused or outside the stimulus phase', () => {
    let state = colorStroopGameReducer(startSession('timeout-guard'), { nowMs: startSession('timeout-guard').roundStartedAtMs, type: 'pause' });
    const before = state.stats;
    state = colorStroopGameReducer(state, { stamp: inputStamp(state), type: 'trial-timeout', nowMs: state.roundStartedAtMs + 1500 });
    expect(state.stats).toBe(before);
    expect(state.phase).toBe('stimulus');

    const intro = colorStroopGameReducer(createInitialColorStroopState(), {
      stamp: inputStamp(createInitialColorStroopState()),
      type: 'trial-timeout',
      nowMs: createInitialColorStroopState().roundStartedAtMs + 1500,
    });
    expect(intro.phase).toBe('intro');
  });

  it('a full session of timeouts still reaches results with zero correct', () => {
    let state = startSession('all-timeout', 'easy'); // 10 trials
    for (let i = 0; i < 10; i += 1) {
      if (state.phase === 'flipCue') {
        state = colorStroopGameReducer(state, { stamp: inputStamp(state), nowMs: state.deadlineMs, type: 'dismiss-flip-cue' });
      }
      state = colorStroopGameReducer(state, { stamp: inputStamp(state), type: 'trial-timeout', nowMs: state.roundStartedAtMs + 2000 });
      expect(state.phase).toBe('feedback');
      state = colorStroopGameReducer(state, { stamp: inputStamp(state), nowMs: state.roundStartedAtMs + (state.currentResponseTimeMs ?? 0), type: 'next-trial' });
    }
    expect(state.phase).toBe('results');
    expect(state.stats.trialsPlayed).toBe(10);
    expect(state.stats.correctTrials).toBe(0);
  });
});

describe('pause / resume', () => {
  it('pauses only during a session and resumes from paused', () => {
    const inIntro = colorStroopGameReducer(createInitialColorStroopState(), { nowMs: createInitialColorStroopState().roundStartedAtMs, type: 'pause' });
    expect(inIntro.paused).toBe(false);
    let state = colorStroopGameReducer(startSession('p'), { nowMs: startSession('p').roundStartedAtMs, type: 'pause' });
    expect(state.paused).toBe(true);
    state = colorStroopGameReducer(state, { nowMs: state.roundStartedAtMs, type: 'resume' });
    expect(state.paused).toBe(false);
    expect(colorStroopGameReducer(state, { nowMs: state.roundStartedAtMs, type: 'resume' }).paused).toBe(false);
  });

  it('cannot pause while paused or on results', () => {
    let state = colorStroopGameReducer(startSession('p'), { nowMs: startSession('p').roundStartedAtMs, type: 'pause' });
    state = colorStroopGameReducer(state, { nowMs: state.roundStartedAtMs, type: 'pause' });
    expect(state.paused).toBe(true);
  });
});

describe('tutorial actions', () => {
  it('opens and closes the tutorial', () => {
    const opened = colorStroopGameReducer(createInitialColorStroopState(), { type: 'tutorial-open' });
    expect(opened.tutorialOpen).toBe(true);
    expect(colorStroopGameReducer(opened, { type: 'tutorial-close' }).tutorialOpen).toBe(false);
  });
});

describe('session finalization + persistence states', () => {
  it('stores the finalization payload', () => {
    const state = colorStroopGameReducer(createInitialColorStroopState(), {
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
    let state = colorStroopGameReducer(createInitialColorStroopState(), { type: 'persistence-started' });
    expect(state.persistState).toBe('started');
    state = colorStroopGameReducer(state, { type: 'persistence-failed', message: 'boom' });
    expect(state.persistState).toBe('failed');
    expect(state.lastError).toBe('boom');
    expect(
      colorStroopGameReducer(state, { type: 'persistence-succeeded' }).persistState,
    ).toBe('succeeded');
  });
});

describe('QA force hooks (state shaping)', () => {
  it('force-win ends the session as a perfect run', () => {
    const started = startSession('qa-win');
    const state = colorStroopGameReducer(started, { type: 'qa/force-win' });
    expect(state.phase).toBe('results');
    expect(state.forced).toBe(true);
    expect(state.stats.trialsPlayed).toBe(15);
    expect(state.stats.correctTrials).toBe(15);
    // The forced score must equal the exact perfect score for the generated
    // sequence (not a rough estimate).
    const totalFlips = started.trials.filter((t) => t.isFlipPoint).length;
    expect(state.stats.score).toBe(
      perfectSessionScore(COLOR_STROOP_DIFFICULTY_PARAMS.normal, totalFlips),
    );
    expect(state.stats.postFlipCorrect).toBe(totalFlips);
  });

  it('force-lose ends the session with the current trial failed', () => {
    const midSession = startSession('qa-lose');
    const state = colorStroopGameReducer(midSession, { type: 'qa/force-lose' });
    expect(state.phase).toBe('results');
    expect(state.forced).toBe(true);
    expect(state.stats.trialsPlayed).toBe(1);
    expect(state.stats.correctTrials).toBe(0);
  });

  it('force actions are no-ops in intro/results', () => {
    const intro = colorStroopGameReducer(createInitialColorStroopState(), { type: 'qa/force-win' });
    expect(intro.phase).toBe('intro');
    const results = colorStroopGameReducer(startSession('q'), { type: 'qa/force-win' });
    const after = colorStroopGameReducer(results, { type: 'qa/force-lose' });
    expect(after.phase).toBe('results');
    expect(after.forced).toBe(true);
  });

  it('force-state seeds and sets the difficulty for the next session (intro only)', () => {
    let state = colorStroopGameReducer(createInitialColorStroopState(), {
      type: 'qa/force-state',
      patch: { seed: 'qa-seed-7', difficulty: 'expert' },
    });
    expect(state.seedOverride).toBe('qa-seed-7');
    expect(state.difficulty).toBe('expert');
    // numeric seeds normalize to strings
    state = colorStroopGameReducer(createInitialColorStroopState(), {
      type: 'qa/force-state',
      patch: { seed: 42 },
    });
    expect(state.seedOverride).toBe('42');
    // invalid difficulty is ignored
    state = colorStroopGameReducer(createInitialColorStroopState(), {
      type: 'qa/force-state',
      patch: { difficulty: 'insane' as DifficultyLevel },
    });
    expect(state.difficulty).toBe('normal');
    // ignored mid-session
    const mid = colorStroopGameReducer(startSession('x'), {
      type: 'qa/force-state',
      patch: { seed: 'nope' },
    });
    expect(mid.seedOverride).toBeNull();
  });
});
describe('QA force-loss from the flip cue', () => {
  it('counts no in-flight trial: the cue answers nothing', () => {
    // easy: 10 trials, a flip every 5; completing five trials lands in flipCue.
    let state = startSession('qa-flip-cue', 'easy');
    for (let i = 0; i < 5; i += 1) {
      const trial = state.trials[state.trialIndex];
      state = colorStroopGameReducer(state, {
        stamp: inputStamp(state),
        type: 'submit-answer',
        answer: trial.correctAnswer,
        nowMs: state.roundStartedAtMs + 100,
      });
      state = colorStroopGameReducer(state, { stamp: inputStamp(state), nowMs: state.roundStartedAtMs + (state.currentResponseTimeMs ?? 0), type: 'next-trial' });
    }
    expect(state.phase).toBe('flipCue');
    const before = state.stats;

    const forced = colorStroopGameReducer(state, { type: 'qa/force-lose' });
    expect(forced.phase).toBe('results');
    expect(forced.forced).toBe(true);
    expect(forced.stats.trialsPlayed).toBe(before.trialsPlayed);
    expect(forced.stats.correctTrials).toBe(before.correctTrials);
    expect(forced.stats.streak).toBe(before.streak);
  });
});

describe('QA force-win timing', () => {
  it('records a wholly instant run with no leftover response times', () => {
    const started = startSession('qa-win-rt');
    const answered = colorStroopGameReducer(started, {
      stamp: inputStamp(started),
      type: 'submit-answer',
      answer: started.trials[0].correctAnswer,
      nowMs: started.roundStartedAtMs + 900,
    });
    expect(answered.stats.totalResponseTimeMs).toBe(900);

    const forced = colorStroopGameReducer(answered, { type: 'qa/force-win' });
    expect(forced.stats.trialsPlayed).toBe(15);
    expect(forced.stats.totalResponseTimeMs).toBe(0);
    expect(forced.stats.fastestResponseMs).toBe(0);
  });
});

describe('restart resets the previous session outcome', () => {
  it('clears the authoritative completion outcome when a new session starts', () => {
    let state = startSession('stale-outcome-1');
    state = colorStroopGameReducer(state, {
      type: 'completion-outcome-received',
      xp: 40,
      currency: 7,
      deltas: [{ domain: 'flexibility', delta: 0.1, ratingAfter: 0.6 }],
    });
    expect(state.authoritativeXp).toBe(40);

    state = colorStroopGameReducer(state, {
      nowMs: 200,
      type: 'start-session',
      seed: 'stale-outcome-2',
      sessionId: 's2',
      startedAtMs: 200,
    });
    expect(state.authoritativeXp).toBeNull();
    expect(state.authoritativeCurrency).toBeNull();
    expect(state.authoritativeDeltas).toEqual([]);
  });
});

describe('live adaptive difficulty scaling (PR-13)', () => {
  it('steps incongruent ratio up and response window down on a correct streak', () => {
    let state = startSession('adaptive-up', 'adaptive');
    const initialRatio = state.currentIncongruentRatio;
    const initialWindow = state.currentStimulusMs;
    for (let i = 0; i < 3; i += 1) {
      const trial = state.trials[state.trialIndex];
      state = colorStroopGameReducer(state, {
        type: 'submit-answer',
        answer: trial.correctAnswer,
        nowMs: state.roundStartedAtMs + 200,
        stamp: inputStamp(state),
      });
      state = colorStroopGameReducer(state, {
        type: 'next-trial',
        nowMs: state.roundStartedAtMs + 200,
        stamp: inputStamp(state),
      });
    }
    expect(state.currentIncongruentRatio).toBeGreaterThan(initialRatio);
    expect(state.currentStimulusMs).toBeLessThan(initialWindow);
  });

  it('steps incongruent ratio down and response window up on consecutive misses', () => {
    let state = startSession('adaptive-down', 'adaptive');
    const initialRatio = state.currentIncongruentRatio;
    const initialWindow = state.currentStimulusMs;
    for (let i = 0; i < 3; i += 1) {
      const trial = state.trials[state.trialIndex];
      const wrong = trial.correctAnswer === 'red' ? 'blue' : 'red';
      state = colorStroopGameReducer(state, {
        type: 'submit-answer',
        answer: wrong,
        nowMs: state.roundStartedAtMs + 200,
        stamp: inputStamp(state),
      });
      state = colorStroopGameReducer(state, {
        type: 'next-trial',
        nowMs: state.roundStartedAtMs + 200,
        stamp: inputStamp(state),
      });
    }
    expect(state.currentIncongruentRatio).toBeLessThan(initialRatio);
    expect(state.currentStimulusMs).toBeGreaterThan(initialWindow);
  });
});
