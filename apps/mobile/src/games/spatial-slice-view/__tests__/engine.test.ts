import { describe, expect, it } from '@jest/globals';
import type { DifficultyLevel } from '@/sdk';

import {
  ALL_SHAPES,
  ALL_SOLIDS,
  CROSS_SECTION_ADAPTIVE_LEVELS,
  CROSS_SECTION_ADAPTIVE_START_LEVEL,
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  SCORING_VERSION,
  SLICE_SCENARIOS,
  computeCrossSectionAdaptiveChallengeRating,
  computePlanePolyhedronIntersection,
  computePointsForCorrectRound,
  computeSessionSummary,
  createCrossSectionStaircase,
  createInitialCrossSectionState,
  crossSectionReducer,
  difficultyConfigFor,
  generateAdaptiveCrossSectionRound,
  generateCrossSectionSession,
  getCrossSectionAdaptiveLevel,
  isPolyhedralSolid,
  projectPolyhedronScene,
  shapeDisplayLabel,
  solidDisplayLabel,
  stepCrossSectionAdaptiveStaircase,
  type CrossSectionRound,
  type CrossSectionShape,
} from '../engine';
import { gameDefinition } from '../index';
import { versionToNumber } from '../versions';

const EXPECTED_POLYGON_VERTICES: Partial<Record<CrossSectionShape, number>> = {
  triangle: 3,
  square: 4,
  rectangle: 4,
  trapezoid: 4,
  pentagon: 5,
  hexagon: 6,
};

describe('spatial-slice-view engine', () => {
  it('exports valid provenance, game definition, and packed versions', () => {
    expect(GAME_ID).toBe('spatial-slice-view');
    expect(GAME_VERSION).toBe('1.0.0');
    expect(GENERATOR_VERSION).toBe('1.0.0');
    expect(SCORING_VERSION).toBe('1.0.0');
    expect(gameDefinition.id).toBe('spatial-slice-view');
    expect(gameDefinition.name).toBe('Cross Section');
    expect(gameDefinition.primaryCategory).toBe('Spatial');
    expect(gameDefinition.secondaryDomains).toEqual(['Logic & Problem Solving']);
    expect(gameDefinition.hasTutorial).toBe(true);
    expect(versionToNumber('1.0.0')).toBeGreaterThan(0);
    expect(versionToNumber(null)).toBe(0);
  });

  it('maintains a mathematically verified catalog of >= 24 unique scenarios across all 4 tiers, 8 solids, and 8 shapes', () => {
    expect(SLICE_SCENARIOS.length).toBeGreaterThanOrEqual(24);

    // Unique scenario IDs
    const ids = SLICE_SCENARIOS.map((s) => s.id);
    expect(new Set(ids).size).toBe(SLICE_SCENARIOS.length);

    // All 4 difficulty tiers are well-populated
    for (const tier of [1, 2, 3, 4] as const) {
      const count = SLICE_SCENARIOS.filter((s) => s.tier === tier).length;
      expect(count).toBeGreaterThanOrEqual(6);
    }

    // Every canonical solid and every canonical 2D shape is covered as a correct answer
    const coveredSolids = new Set(SLICE_SCENARIOS.map((s) => s.solid));
    for (const solid of ALL_SOLIDS) {
      expect(coveredSolids.has(solid)).toBe(true);
      expect(solidDisplayLabel(solid).length).toBeGreaterThan(0);
    }

    const coveredShapes = new Set(SLICE_SCENARIOS.map((s) => s.answer));
    for (const shape of ALL_SHAPES) {
      expect(coveredShapes.has(shape)).toBe(true);
      expect(shapeDisplayLabel(shape).length).toBeGreaterThan(0);
    }

    // Every scenario has 4 pairwise-distinct options and mathematically verified 3D polyhedral intersections
    for (const scenario of SLICE_SCENARIOS) {
      expect(scenario.lures).toHaveLength(3);
      const optionSet = new Set([scenario.answer, ...scenario.lures]);
      expect(optionSet.size).toBe(4);
      expect(scenario.cutBadge.trim().length).toBeGreaterThan(0);
      expect(scenario.explanation.trim().length).toBeGreaterThan(10);

      if (isPolyhedralSolid(scenario.solid)) {
        const polygon = computePlanePolyhedronIntersection(scenario.solid, scenario.plane);
        const expectedVertexCount = EXPECTED_POLYGON_VERTICES[scenario.answer];
        expect(expectedVertexCount).toBeDefined();
        expect(polygon.length).toBe(expectedVertexCount);

        const projected = projectPolyhedronScene(scenario.solid, scenario.plane);
        expect(projected.sheetPoints.length).toBeGreaterThan(0);
        expect(projected.farFaces.length + projected.nearFaces.length).toBeGreaterThan(0);
        expect(projected.visibleCutSegments.length).toBeGreaterThan(0);
      }
    }
  });

  it('generates deterministic sessions across all 5 difficulties with strictly 4 unique options per round', () => {
    const levels: DifficultyLevel[] = ['easy', 'normal', 'hard', 'expert', 'adaptive'];
    const expectedRounds: Record<DifficultyLevel, number> = {
      easy: 8,
      normal: 10,
      hard: 12,
      expert: 12,
      adaptive: 10,
    };

    for (const level of levels) {
      const cfg = difficultyConfigFor(level);
      expect(cfg.rounds).toBe(expectedRounds[level]);
      expect(cfg.roundLimitMs).toBeGreaterThanOrEqual(9500);
      expect(cfg.roundLimitMs).toBeLessThanOrEqual(16000);
      expect(cfg.challengeRating).toBeGreaterThan(0);
      expect(cfg.challengeRating).toBeLessThanOrEqual(1);

      const s1 = generateCrossSectionSession('seed-slice-citadel-42', level);
      const s2 = generateCrossSectionSession('seed-slice-citadel-42', level);
      expect(s1.rounds).toEqual(s2.rounds);
      expect(s1.rounds).toHaveLength(cfg.rounds);

      for (const round of s1.rounds) {
        expect(cfg.allowedTiers).toContain(round.scenario.tier);
        expect(round.options).toHaveLength(4);
        expect(new Set(round.options).size).toBe(4);
        expect(round.correctIndex).toBeGreaterThanOrEqual(0);
        expect(round.correctIndex).toBeLessThan(4);
        expect(round.options[round.correctIndex]).toBe(round.scenario.answer);
        expect(round.roundLimitMs).toBe(cfg.roundLimitMs);
      }
    }
  });

  it('satisfies all 7 adaptive staircase levels (0..6) with shrinking round limits and monotonic challenge ratings', () => {
    expect(CROSS_SECTION_ADAPTIVE_LEVELS).toHaveLength(7);
    expect(CROSS_SECTION_ADAPTIVE_START_LEVEL).toBe(2);

    expect(getCrossSectionAdaptiveLevel(0).roundLimitMs).toBe(16000);
    expect(getCrossSectionAdaptiveLevel(0).challengeRating).toBe(0.22);
    expect(getCrossSectionAdaptiveLevel(6).roundLimitMs).toBe(9500);
    expect(getCrossSectionAdaptiveLevel(6).challengeRating).toBe(0.94);

    for (let lvl = 1; lvl < CROSS_SECTION_ADAPTIVE_LEVELS.length; lvl += 1) {
      const prev = getCrossSectionAdaptiveLevel(lvl - 1);
      const curr = getCrossSectionAdaptiveLevel(lvl);
      expect(curr.roundLimitMs).toBeLessThan(prev.roundLimitMs);
      expect(curr.challengeRating).toBeGreaterThan(prev.challengeRating);
    }

    for (let lvl = 0; lvl < CROSS_SECTION_ADAPTIVE_LEVELS.length; lvl += 1) {
      const cfg = getCrossSectionAdaptiveLevel(lvl);
      const history: CrossSectionRound[] = [];
      for (let r = 0; r < 6; r += 1) {
        const round = generateAdaptiveCrossSectionRound(`tier-seed-${lvl}`, r, lvl, history);
        expect(cfg.allowedTiers).toContain(round.scenario.tier);
        expect(round.roundLimitMs).toBe(cfg.roundLimitMs);
        expect(round.adaptiveLevel).toBe(lvl);
        expect(round.options).toHaveLength(4);
        expect(new Set(round.options).size).toBe(4);
        expect(round.options[round.correctIndex]).toBe(round.scenario.answer);
        history.push(round);
      }
    }
  });

  it('steps the 2-up/1-down adaptive staircase and blends live challengeRating monotonically', () => {
    let sc = createCrossSectionStaircase(CROSS_SECTION_ADAPTIVE_START_LEVEL);
    expect(sc.level).toBe(2);

    // 1st pass holds at 2
    sc = stepCrossSectionAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(2);
    expect(sc.consecutivePasses).toBe(1);

    // 2nd consecutive pass steps up to 3
    sc = stepCrossSectionAdaptiveStaircase(sc, true);
    expect(sc.level).toBe(3);
    expect(sc.consecutivePasses).toBe(0);

    // Miss steps down immediately to 2
    sc = stepCrossSectionAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(2);

    // Repeated misses clamp at 0
    sc = stepCrossSectionAdaptiveStaircase(sc, false);
    sc = stepCrossSectionAdaptiveStaircase(sc, false);
    sc = stepCrossSectionAdaptiveStaircase(sc, false);
    expect(sc.level).toBe(0);

    const lowRating = computeCrossSectionAdaptiveChallengeRating(0, [2, 1, 0, 0, 0]);
    const highRating = computeCrossSectionAdaptiveChallengeRating(
      6,
      [2, 2, 3, 3, 4, 4, 5, 5, 6, 6],
    );
    expect(lowRating).toBeGreaterThanOrEqual(0.22);
    expect(lowRating).toBeLessThan(0.35);
    expect(highRating).toBeGreaterThan(0.8);
    expect(highRating).toBeLessThanOrEqual(0.95);
  });

  it('runs crossSectionReducer lifecycle across pause/resume, answers, timeout, adaptive progression, and results', () => {
    let state = createInitialCrossSectionState();
    state = crossSectionReducer(state, { type: 'select-difficulty', level: 'adaptive' });
    state = crossSectionReducer(state, {
      type: 'start-session',
      sessionId: 'sess-slice-1',
      startedAtMs: 1000,
      nowMs: 1000,
      seed: 'reducer-slice-seed',
    });

    expect(state.phase).toBe('playing');
    expect(state.rounds).toHaveLength(1);
    const r0 = state.rounds[0];

    // Pause freezes remaining time; resume shifts deadline forward
    state = crossSectionReducer(state, { type: 'tick', nowMs: 3500 });
    expect(state.roundRemainingMs).toBe(r0.roundLimitMs - 2500);
    state = crossSectionReducer(state, { type: 'pause', nowMs: 3500 });
    expect(state.paused).toBe(true);
    state = crossSectionReducer(state, { type: 'resume', nowMs: 9500 });
    expect(state.paused).toBe(false);
    expect(state.roundDeadlineMs).toBe(9500 + (r0.roundLimitMs - 2500));

    // Correct answer updates score, maxStreak, and meanCorrectRtMs
    const pts = computePointsForCorrectRound(r0, 3000, 1);
    expect(pts).toBeGreaterThan(100);
    state = crossSectionReducer(state, {
      type: 'answer',
      choiceIndex: r0.correctIndex,
      nowMs: 10000,
    });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.kind).toBe('correct');
    expect(state.lastFeedback?.explanation).toBe(r0.scenario.explanation);
    expect(state.stats.correctCount).toBe(1);
    expect(state.stats.maxStreak).toBe(1);
    expect(state.stats.meanCorrectRtMs).toBe(3000);

    // Advance generates next adaptive round
    state = crossSectionReducer(state, { type: 'advance-round', nowMs: 10700 });
    expect(state.phase).toBe('playing');
    expect(state.roundIndex).toBe(1);
    expect(state.rounds).toHaveLength(2);

    // Timeout resets streak and steps adaptive staircase down
    state = crossSectionReducer(state, { type: 'round-timeout', nowMs: 26000 });
    expect(state.phase).toBe('feedback');
    expect(state.lastFeedback?.kind).toBe('timeout');
    expect(state.stats.timeoutCount).toBe(1);
    expect(state.stats.streak).toBe(0);
    expect(state.staircase.level).toBe(1);

    const summary = computeSessionSummary(state.stats, state.config);
    expect(summary.accuracy).toBeCloseTo(0.5);
    expect(summary.normalizedResult).toBeGreaterThan(0);
    expect(summary.normalizedResult).toBeLessThanOrEqual(1);
    expect(summary.meanCorrectRtMs).toBe(3000);

    // Persist lifecycle transitions
    state = crossSectionReducer(state, { type: 'force-complete', outcome: 'win' });
    expect(state.phase).toBe('results');
    expect(state.forced).toBe(true);
    state = crossSectionReducer(state, { type: 'persist-started' });
    expect(state.persistState).toBe('started');
    state = crossSectionReducer(state, { type: 'persist-succeeded', xp: 45, coins: 12 });
    expect(state.persistState).toBe('succeeded');
    expect(state.persistedXp).toBe(45);
    expect(state.persistedCoins).toBe(12);
  });
});
