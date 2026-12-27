import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialFlexibilityState,
  flexibilityGameReducer,
} from '@/games/flexibility-card-sort/reducer';
import { normalizeFlexibilityResult } from '@/games/flexibility-card-sort/scoring';
import { matchesUnder } from '@/games/flexibility-card-sort/types';
import {
  beaconDriftReducer,
  computeSessionSummary,
  createInitialBeaconDriftState,
  generateFlankerSession,
} from '@/games/attention-flanker-arrows/engine';
import { registry } from '@/registry/registry.generated';
import { RETIRED_GAME_METADATA } from '@/registry/retired';
import {
  createDiagnosticMetadata,
  defineGame,
  isGameCategory,
} from '@/sdk';
import { packVersion } from '@/sdk/version-pack';

describe('Classic game canary: flexibility-card-sort', () => {
  it('runs a deterministic rule-switching session and produces bounded normalized score', () => {
    const startAction = {
      type: 'start-session' as const,
      seed: 'canary-flex-42',
      sessionId: 'sess-flex-1',
      startedAtMs: 1_750_000_000_000,
    };

    let stateA = flexibilityGameReducer(createInitialFlexibilityState(), {
      type: 'select-difficulty',
      level: 'normal',
    });
    stateA = flexibilityGameReducer(stateA, startAction);

    let stateB = flexibilityGameReducer(createInitialFlexibilityState(), {
      type: 'select-difficulty',
      level: 'normal',
    });
    stateB = flexibilityGameReducer(stateB, startAction);

    // Same seed produces identical opening rule and target card
    assert.equal(stateA.phase, 'roundActive');
    assert.equal(stateA.rule, stateB.rule);
    assert.deepEqual(stateA.round, stateB.round);

    // Verify generated round always has a matching candidate under the active rule
    const round = stateA.round;
    assert.ok(round);
    const matchingIdx = round.candidates.findIndex((card) =>
      matchesUnder(stateA.rule, card, round.target),
    );
    assert.equal(matchingIdx, round.correctIndex);

    // Pause freezes interaction; resume restores
    const paused = flexibilityGameReducer(stateA, { type: 'pause' });
    assert.equal(paused.paused, true);
    const resumed = flexibilityGameReducer(paused, { type: 'resume' });
    assert.equal(resumed.paused, false);

    // Pick the correct card and verify transition to roundResult with increased score
    const afterPick = flexibilityGameReducer(resumed, {
      type: 'pick-card',
      index: matchingIdx,
      responseMs: 650,
    });
    assert.equal(afterPick.phase, 'roundResult');
    assert.equal(afterPick.stats.correctPicks, 1);
    assert.ok(afterPick.stats.score >= 100);

    const profile = stateA.profile;
    assert.ok(profile);
    const normalized = normalizeFlexibilityResult(
      {
        gameId: 'flexibility-card-sort',
        score: 1500,
        totalRounds: 10,
        roundsPlayed: 10,
        correctPicks: 10,
        mistakes: 0,
        accuracy: 1,
        bestStreak: 10,
        totalResponseMs: 5000,
        scoredPicks: 10,
        speedScore: 0.8,
        postSwitchPlayed: 3,
        postSwitchCorrect: 3,
        switchAccuracy: 1,
        discoveryPlayed: 0,
        discoveryCorrect: 0,
        discoveryAccuracy: 0,
        numShapes: 3,
        numColors: 3,
        switchEvery: 3,
        discoveryRate: 0,
        noticeMs: 1200,
        speedTargetMs: 2500,
        challengeRating: profile.challengeRating,
        difficulty: profile.level,
        seed: 'canary-flex-42',
        gameVersion: '1.0.0',
        generatorVersion: '1.0.0',
        scoringVersion: '1.0.0',
        forced: false,
        generatorInfo: {
          version: '1.0.0',
          seed: 'canary-flex-42',
          level: profile.level,
        },
        diagnosticMetadata: createDiagnosticMetadata({
          gameId: 'flexibility-card-sort',
          gameVersion: '1.0.0',
          generatorVersion: '1.0.0',
          seed: 'canary-flex-42',
          difficulty: profile.level,
          startedAtMs: 1_750_000_000_000,
          activeDurationMs: 12_000,
          pausedDurationMs: 0,
        }),
      },
      { gameId: 'flexibility-card-sort', difficulty: profile.level, durationMs: 12_000 },
    );
    assert.ok(normalized.value >= 0 && normalized.value <= 1);
  });
});

describe('Studio game canary: attention-flanker-arrows', () => {
  it('generates deterministic rounds, handles pause-safe deadlines, and bounds summary score', () => {
    const sessionA = generateFlankerSession('canary-flanker-99', 'normal');
    const sessionB = generateFlankerSession('canary-flanker-99', 'normal');
    assert.deepEqual(sessionA.rounds, sessionB.rounds);
    assert.ok(sessionA.rounds.length > 0);
    for (const round of sessionA.rounds) {
      assert.equal(round.gliders.length, 5);
      assert.equal(round.gliders.filter((g) => g.isLeader).length, 1);
    }

    let state = beaconDriftReducer(createInitialBeaconDriftState(), {
      type: 'select-difficulty',
      level: 'normal',
    });
    state = beaconDriftReducer(state, {
      type: 'start-session',
      sessionId: 'sess-flank-1',
      startedAtMs: 1_000,
      nowMs: 1_000,
      seed: 'canary-flanker-99',
    });
    assert.equal(state.phase, 'playing');
    const initialDeadline = state.roundDeadlineMs;

    // Pause at t=1400, resume 5000ms later: remaining time must be preserved
    state = beaconDriftReducer(state, { type: 'pause', nowMs: 1_400 });
    assert.equal(state.paused, true);
    const savedRemaining = state.roundRemainingMs;
    state = beaconDriftReducer(state, { type: 'resume', nowMs: 6_400 });
    assert.equal(state.paused, false);
    assert.equal(state.roundDeadlineMs, 6_400 + savedRemaining);
    assert.equal(state.roundDeadlineMs - initialDeadline, 5_000);

    // Answer expected direction -> correctCount increments
    const currentRound = state.rounds[state.roundIndex];
    state = beaconDriftReducer(state, {
      type: 'answer',
      direction: currentRound.expectedDirection,
      nowMs: 6_600,
    });
    assert.equal(state.stats.correctCount, 1);
    assert.ok(state.stats.score > 0);

    const summary = computeSessionSummary(state.stats, state.config, null);
    assert.ok(summary.normalizedResult >= 0 && summary.normalizedResult <= 1);
  });
});

describe('Generated active catalog & retired tombstone invariants', () => {
  it('validates every active GameDefinition, unique ids, packable versions, and zero tombstone collision', () => {
    assert.ok(registry.length > 0);
    const ids = new Set<string>();
    const retiredIds = new Set(Object.keys(RETIRED_GAME_METADATA));

    for (const entry of registry) {
      assert.equal(ids.has(entry.id), false, `duplicate active game id: ${entry.id}`);
      assert.equal(retiredIds.has(entry.id), false, `active id collides with retired tombstone: ${entry.id}`);
      ids.add(entry.id);

      const validated = defineGame(entry);
      assert.equal(isGameCategory(validated.primaryCategory), true);
      assert.ok(packVersion(validated.gameVersion) > 0);
      assert.ok(packVersion(validated.generatorVersion) >= 0);
    }
  });
});
