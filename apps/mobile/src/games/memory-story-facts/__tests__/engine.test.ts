import { describe, expect, it } from '@jest/globals';

import {
  CHRONICLE_ADAPTIVE_LEVELS,
  CHRONICLE_ADAPTIVE_START_LEVEL,
  CHRONICLE_CITIES,
  CHRONICLE_DAYS_SEASONS,
  CHRONICLE_ITEMS,
  CHRONICLE_TRAVELERS,
  CHRONICLE_VESSELS,
  CONTENT_VERSION,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  TUTORIAL_STEPS,
  chronicleRecallReducer,
  computeSessionSummary,
  createChronicleStaircase,
  createInitialChronicleRecallState,
  difficultyConfigFor,
  generateAdaptiveChronicleRound,
  generateChronicleSession,
  getChronicleAdaptiveLevel,
  stepChronicleAdaptiveStaircase,
} from '../engine';
import { versionToNumber } from '../versions';

function assertUniqueNonEmptyPool(pool: readonly string[], expectedCount: number) {
  expect(pool).toHaveLength(expectedCount);
  const seen = new Set<string>();
  for (const item of pool) {
    const trimmed = item.trim();
    expect(trimmed.length).toBeGreaterThan(0);
    const normalized = trimmed.toLowerCase();
    expect(seen.has(normalized)).toBe(false);
    seen.add(normalized);
  }
}

describe('Chronicle Recall curated pools & tutorial specs', () => {
  it('ships complete, strictly unique traveler, city, item, day/season, and vessel pools', () => {
    assertUniqueNonEmptyPool(CHRONICLE_TRAVELERS, 18);
    assertUniqueNonEmptyPool(CHRONICLE_CITIES, 18);
    assertUniqueNonEmptyPool(CHRONICLE_ITEMS, 18);
    assertUniqueNonEmptyPool(CHRONICLE_DAYS_SEASONS, 12);
    assertUniqueNonEmptyPool(CHRONICLE_VESSELS, 12);
  });

  it('ships a 2-step tutorial covering single-traveler recall and 2-traveler source binding', () => {
    expect(TUTORIAL_STEPS).toHaveLength(2);

    const step0 = TUTORIAL_STEPS[0];
    expect(step0.entries).toHaveLength(1);
    expect(step0.entries[0]).toMatchObject({
      traveler: 'Elena',
      city: 'Kyoto',
      item: 'Brass Compass',
    });
    expect(step0.choices).toHaveLength(4);
    expect(step0.choices.filter((c) => c.isCorrect)).toHaveLength(1);
    expect(step0.choices.find((c) => c.isCorrect)?.label).toBe('Brass Compass');

    const step1 = TUTORIAL_STEPS[1];
    expect(step1.entries).toHaveLength(2);
    expect(step1.choices).toHaveLength(4);
    expect(step1.choices.filter((c) => c.isCorrect)).toHaveLength(1);
    expect(step1.choices.filter((c) => c.isSourceLure)).toHaveLength(1);
  });
});

describe('Chronicle Recall versions & difficulty configs', () => {
  it('exports canonical version constants and packed SQLite version numbers', () => {
    expect(GAME_ID).toBe('memory-story-facts');
    expect(GAME_VERSION).toBe('1.0.0');
    expect(GENERATOR_VERSION).toBe('1.0.0');
    expect(CONTENT_VERSION).toBe('1.0.0');
    expect(SCORING_VERSION).toBe('1.0.0');
    expect(versionToNumber(SCORING_VERSION)).toBeGreaterThan(0);
  });

  it('maps all five DifficultyLevels with exact planned round counts and scaling', () => {
    expect(difficultyConfigFor('easy')).toMatchObject({
      rounds: 6,
      travelerCount: 1,
      attributesPerTraveler: 3,
    });
    expect(difficultyConfigFor('normal')).toMatchObject({
      rounds: 8,
      travelerCount: 1,
      attributesPerTraveler: 4,
    });
    expect(difficultyConfigFor('hard')).toMatchObject({
      rounds: 10,
      travelerCount: 2,
      attributesPerTraveler: 3,
    });
    expect(difficultyConfigFor('expert')).toMatchObject({
      rounds: 12,
      travelerCount: 2,
      attributesPerTraveler: 4,
    });
    expect(difficultyConfigFor('adaptive')).toMatchObject({
      rounds: 8,
      travelerCount: 1,
      attributesPerTraveler: 4,
    });
  });
});

describe('Chronicle Recall deterministic generation & source-binding invariants', () => {
  it('generates identical sessions for identical seed and difficulty', () => {
    const a = generateChronicleSession('chronicle-seed-1', 'expert');
    const b = generateChronicleSession('chronicle-seed-1', 'expert');

    expect(a.rounds).toHaveLength(12);
    expect(a.rounds).toEqual(b.rounds);
  });

  it('guarantees zero duplicate values across travelers and 4 strictly unique choices with a source lure on every 2-traveler round', () => {
    const { rounds } = generateChronicleSession('binding-check-seed', 'expert');
    expect(rounds).toHaveLength(12);

    for (const round of rounds) {
      expect(round.travelerCount).toBe(2);
      expect(round.attributesPerTraveler).toBe(4);
      expect(round.entries).toHaveLength(2);

      const [first, second] = round.entries;
      expect(first.traveler).not.toBe(second.traveler);
      expect(first.city).not.toBe(second.city);
      expect(first.item).not.toBe(second.item);
      expect(first.when).not.toBe(second.when);
      expect(first.vessel).toBeDefined();
      expect(second.vessel).toBeDefined();
      expect(first.vessel).not.toBe(second.vessel);
      expect(first.facts).toHaveLength(4);
      expect(second.facts).toHaveLength(4);

      expect(round.choices).toHaveLength(4);
      const uniqueLabels = new Set(round.choices.map((c) => c.label));
      expect(uniqueLabels.size).toBe(4);

      const correctChoices = round.choices.filter((c) => c.isCorrect);
      const lureChoices = round.choices.filter((c) => c.isSourceLure);
      expect(correctChoices).toHaveLength(1);
      expect(lureChoices).toHaveLength(1);
      expect(round.sourceLureIndex).toBe(lureChoices[0].index);
      expect(round.correctIndex).toBe(correctChoices[0].index);
      expect(round.sourceLureIndex).not.toBe(round.correctIndex);

      const otherEntry = round.entries[1 - round.targetTravelerIndex];
      expect(lureChoices[0].lureOwner).toBe(otherEntry.traveler);
      const otherValue =
        round.targetAttribute === 'city'
          ? otherEntry.city
          : round.targetAttribute === 'item'
            ? otherEntry.item
            : round.targetAttribute === 'when'
              ? otherEntry.when
              : otherEntry.vessel;
      expect(lureChoices[0].label).toBe(otherValue);
    }
  });

  it('produces 4 strictly unique choices and no source lure on 1-traveler rounds', () => {
    const { rounds } = generateChronicleSession('single-traveler-seed', 'easy');
    expect(rounds).toHaveLength(6);

    for (const round of rounds) {
      expect(round.travelerCount).toBe(1);
      expect(round.attributesPerTraveler).toBe(3);
      expect(round.entries).toHaveLength(1);
      expect(round.entries[0].facts).toHaveLength(3);
      expect(round.sourceLureIndex).toBeNull();
      expect(round.choices).toHaveLength(4);
      expect(new Set(round.choices.map((c) => c.label)).size).toBe(4);
      expect(round.choices.filter((c) => c.isSourceLure)).toHaveLength(0);
    }
  });
});

describe('Chronicle Recall 7-level adaptive staircase & reducer lifecycle', () => {
  it('defines all 7 adaptive tiers (0..6) with monotonic studyMs and challengeRating', () => {
    expect(CHRONICLE_ADAPTIVE_LEVELS).toHaveLength(7);
    expect(CHRONICLE_ADAPTIVE_START_LEVEL).toBe(2);

    expect(getChronicleAdaptiveLevel(0)).toMatchObject({
      travelerCount: 1,
      attributesPerTraveler: 3,
      studyMs: 4_600,
      challengeRating: 0.22,
    });
    expect(getChronicleAdaptiveLevel(6)).toMatchObject({
      travelerCount: 2,
      attributesPerTraveler: 4,
      studyMs: 2_600,
      challengeRating: 0.94,
    });

    for (let lvl = 0; lvl <= 3; lvl += 1) {
      expect(getChronicleAdaptiveLevel(lvl).travelerCount).toBe(1);
      const round = generateAdaptiveChronicleRound('tier-check', lvl, lvl);
      expect(round.travelerCount).toBe(1);
      expect(round.sourceLureIndex).toBeNull();
    }
    for (let lvl = 4; lvl <= 6; lvl += 1) {
      expect(getChronicleAdaptiveLevel(lvl).travelerCount).toBe(2);
      const round = generateAdaptiveChronicleRound('tier-check', lvl, lvl);
      expect(round.travelerCount).toBe(2);
      expect(round.sourceLureIndex).not.toBeNull();
    }

    for (let i = 1; i < CHRONICLE_ADAPTIVE_LEVELS.length; i += 1) {
      expect(CHRONICLE_ADAPTIVE_LEVELS[i].challengeRating).toBeGreaterThan(
        CHRONICLE_ADAPTIVE_LEVELS[i - 1].challengeRating,
      );
      expect(CHRONICLE_ADAPTIVE_LEVELS[i].studyMs).toBeLessThanOrEqual(
        CHRONICLE_ADAPTIVE_LEVELS[i - 1].studyMs,
      );
    }
  });

  it('climbs +1 on 2 consecutive passes and drops -1 immediately on a miss', () => {
    let sc = createChronicleStaircase(2);
    expect(sc.level).toBe(2);

    sc = stepChronicleAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(2);
    sc = stepChronicleAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(3);

    sc = stepChronicleAdaptiveStaircase(sc, true);
    sc = stepChronicleAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(4);

    sc = stepChronicleAdaptiveStaircase(sc, true);
    sc = stepChronicleAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(5);

    sc = stepChronicleAdaptiveStaircase(sc, true);
    sc = stepChronicleAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(6);

    // Clamped at 6.
    sc = stepChronicleAdaptiveStaircase(sc, true);
    sc = stepChronicleAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(6);

    // 1 miss drops immediately.
    sc = stepChronicleAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(5);

    let floor = createChronicleStaircase(1);
    floor = stepChronicleAdaptiveStaircase(floor, false);
    expect(floor.level).toBe(0);
    floor = stepChronicleAdaptiveStaircase(floor, false);
    expect(floor.level).toBe(0);
  });

  it('tracks sourceLureErrors, perfectBindings, and normalized [0, 1] accuracy across a full adaptive run', () => {
    let state = createInitialChronicleRecallState();
    state = chronicleRecallReducer(state, { type: 'select-difficulty', level: 'adaptive' });
    state = chronicleRecallReducer(state, {
      type: 'start-session',
      sessionId: 'sess-chronicle-adaptive',
      startedAtMs: 1_000,
      nowMs: 0,
      seed: 'chronicle-run',
    });

    expect(state.phase).toBe('study');
    expect(state.staircase.level).toBe(2);

    let nowMs = 0;
    for (let r = 0; r < state.config.rounds; r += 1) {
      expect(state.phase).toBe('study');
      nowMs += 1_200;
      state = chronicleRecallReducer(state, { type: 'study-complete', nowMs });
      expect(state.phase).toBe('recall');

      const round = state.rounds[state.roundIndex];
      expect(round).toBeDefined();

      // Intentionally fall for the source lure on round 5 (which is 2-traveler at level 4) to verify tracking.
      nowMs += 850;
      const pickIndex =
        r === 5 && round.sourceLureIndex !== null ? round.sourceLureIndex : round.correctIndex;
      state = chronicleRecallReducer(state, {
        type: 'select-choice',
        choiceIndex: pickIndex,
        nowMs,
      });

      expect(state.phase).toBe('feedback');
      if (r === 5 && round.sourceLureIndex !== null) {
        expect(state.lastFeedback?.hitSourceLure).toBe(true);
      } else {
        expect(state.lastFeedback?.correct).toBe(true);
      }

      nowMs += 700;
      state = chronicleRecallReducer(state, { type: 'advance-round', nowMs });
    }

    expect(state.phase).toBe('results');
    expect(state.stats.roundsPlayed).toBe(8);
    expect(state.stats.correctCount).toBe(7);
    expect(state.stats.sourceLureErrors).toBe(1);
    expect(state.stats.sourceBindingRounds).toBeGreaterThanOrEqual(2);
    expect(state.stats.perfectBindings).toBe(state.stats.sourceBindingRounds - 1);

    const summary = computeSessionSummary(state.stats);
    expect(summary.accuracy).toBeCloseTo(7 / 8, 5);
    expect(summary.accuracy).toBeGreaterThanOrEqual(0);
    expect(summary.accuracy).toBeLessThanOrEqual(1);
    expect(summary.normalizedResult).toBeGreaterThan(0.75);
    expect(summary.normalizedResult).toBeLessThanOrEqual(1);
  });

  it('freezes study countdown and recall reaction clock cleanly across pause and resume', () => {
    let state = createInitialChronicleRecallState();
    state = chronicleRecallReducer(state, {
      type: 'start-session',
      sessionId: 'sess-pause',
      startedAtMs: 1_000,
      nowMs: 100,
      seed: 'pause-seed',
    });

    const initialStudyMs = state.rounds[0].studyMs;
    state = chronicleRecallReducer(state, { type: 'tick', nowMs: 1_100 });
    expect(state.studyRemainingMs).toBe(initialStudyMs - 1_000);

    state = chronicleRecallReducer(state, { type: 'pause', nowMs: 1_600 });
    expect(state.paused).toBe(true);
    expect(state.studyRemainingMs).toBe(initialStudyMs - 1_500);
    expect(chronicleRecallReducer(state, { type: 'tick', nowMs: 9_999 })).toBe(state);

    state = chronicleRecallReducer(state, { type: 'resume', nowMs: 10_000 });
    expect(state.paused).toBe(false);
    expect(state.studyDeadlineMs).toBe(10_000 + (initialStudyMs - 1_500));

    state = chronicleRecallReducer(state, { type: 'study-complete', nowMs: 10_500 });
    state = chronicleRecallReducer(state, { type: 'pause', nowMs: 11_000 });
    state = chronicleRecallReducer(state, { type: 'resume', nowMs: 25_000 });
    state = chronicleRecallReducer(state, {
      type: 'select-choice',
      choiceIndex: state.rounds[0].correctIndex,
      nowMs: 25_400,
    });
    expect(state.lastFeedback?.reactionMs).toBe(900);
  });

  it('supports force-complete win/lose and persist lifecycle transitions', () => {
    let state = createInitialChronicleRecallState();
    state = chronicleRecallReducer(state, {
      type: 'start-session',
      sessionId: 'sess-force',
      startedAtMs: 1_000,
      nowMs: 0,
      seed: 'force-seed',
    });

    const won = chronicleRecallReducer(state, { type: 'force-complete', outcome: 'win' });
    expect(won.phase).toBe('results');
    expect(won.forced).toBe(true);
    expect(won.forcedNormalized).toBe(0.96);

    const started = chronicleRecallReducer(won, { type: 'persist-started' });
    expect(started.persistState).toBe('started');
    const saved = chronicleRecallReducer(started, {
      type: 'persist-succeeded',
      xp: 48,
      coins: 12,
    });
    expect(saved.persistState).toBe('succeeded');
    expect(saved.persistedXp).toBe(48);
    expect(saved.persistedCoins).toBe(12);

    const failed = chronicleRecallReducer(started, {
      type: 'persist-failed',
      xp: 48,
      error: 'disk busy',
    });
    expect(failed.persistState).toBe('failed');
    expect(failed.lastError).toBe('disk busy');

    const lost = chronicleRecallReducer(state, { type: 'force-complete', outcome: 'lose' });
    expect(lost.forcedNormalized).toBe(0.16);
  });
});
