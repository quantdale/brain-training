import { describe, expect, it } from '@jest/globals';

import {
  GAME_ID,
  GAME_VERSION,
  GENERATOR_VERSION,
  RELAY_ADAPTIVE_LEVELS,
  RELAY_ADAPTIVE_START_LEVEL,
  SCORING_VERSION,
  buildBalancedTargetSchedule,
  computeRelayAdaptiveChallengeRating,
  computeSessionSummary,
  createInitialRelayForgeState,
  createInitialRelayStaircase,
  difficultyConfigFor,
  evaluateCircuit,
  evaluateCircuitTrace,
  evaluateGate,
  generateAdaptiveCircuitRound,
  generateCircuitRound,
  generateCircuitSession,
  relayForgeReducer,
  stepRelayStaircase,
  type CircuitDefinition,
} from '../engine';
import { versionToNumber } from '../versions';

describe('Relay Forge engine & Boolean circuit evaluator', () => {
  it('exports canonical versions and packs version integers', () => {
    expect(GAME_ID).toBe('logic-circuit-switch');
    expect(GAME_VERSION).toBe('1.0.0');
    expect(GENERATOR_VERSION).toBe('1.0.0');
    expect(SCORING_VERSION).toBe('1.0.0');
    expect(versionToNumber('1.0.0')).toBeGreaterThan(0);
  });

  it('configures all five difficulties with expected round counts and valid challenge ratings', () => {
    expect(difficultyConfigFor('easy').rounds).toBe(10);
    expect(difficultyConfigFor('normal').rounds).toBe(12);
    expect(difficultyConfigFor('hard').rounds).toBe(14);
    expect(difficultyConfigFor('expert').rounds).toBe(16);
    expect(difficultyConfigFor('adaptive').rounds).toBe(12);

    for (const level of ['easy', 'normal', 'hard', 'expert', 'adaptive'] as const) {
      const cfg = difficultyConfigFor(level);
      expect(cfg.challengeRating).toBeGreaterThanOrEqual(0);
      expect(cfg.challengeRating).toBeLessThanOrEqual(1);
    }
  });

  it('evaluates full truth tables for AND, OR, XOR, NAND, and NOT gates exactly', () => {
    // AND
    expect(evaluateGate('AND', [false, false])).toBe(false);
    expect(evaluateGate('AND', [false, true])).toBe(false);
    expect(evaluateGate('AND', [true, false])).toBe(false);
    expect(evaluateGate('AND', [true, true])).toBe(true);

    // OR
    expect(evaluateGate('OR', [false, false])).toBe(false);
    expect(evaluateGate('OR', [false, true])).toBe(true);
    expect(evaluateGate('OR', [true, false])).toBe(true);
    expect(evaluateGate('OR', [true, true])).toBe(true);

    // XOR
    expect(evaluateGate('XOR', [false, false])).toBe(false);
    expect(evaluateGate('XOR', [false, true])).toBe(true);
    expect(evaluateGate('XOR', [true, false])).toBe(true);
    expect(evaluateGate('XOR', [true, true])).toBe(false);

    // NAND
    expect(evaluateGate('NAND', [false, false])).toBe(true);
    expect(evaluateGate('NAND', [false, true])).toBe(true);
    expect(evaluateGate('NAND', [true, false])).toBe(true);
    expect(evaluateGate('NAND', [true, true])).toBe(false);

    // NOT
    expect(evaluateGate('NOT', [false])).toBe(true);
    expect(evaluateGate('NOT', [true])).toBe(false);

    // Invalid arity throws cleanly
    expect(() => evaluateGate('NOT', [true, false])).toThrow();
    expect(() => evaluateGate('AND', [true])).toThrow();
  });

  it('evaluates multi-layer circuits and diamond fan-out topologies accurately in evaluateCircuit', () => {
    // (1 OR 0) AND 1 = 1
    const twoLayerTree: CircuitDefinition = {
      inputs: [
        { id: 'A', value: true },
        { id: 'B', value: false },
        { id: 'C', value: true },
      ],
      gates: [
        { id: 'G1', type: 'OR', layer: 1, slot: 0, inputs: ['A', 'B'] },
        { id: 'G2', type: 'AND', layer: 2, slot: 0, inputs: ['G1', 'C'] },
      ],
      outputNodeId: 'G2',
    };
    expect(evaluateCircuit(twoLayerTree)).toBe(true);
    expect(evaluateCircuitTrace(twoLayerTree)).toEqual({
      A: true,
      B: false,
      C: true,
      G1: true,
      G2: true,
    });

    // Diamond: G1 = XOR(A=1, B=1) -> 0; G2 = NAND(B=1, C=0) -> 1; G3 = XOR(G1=0, G2=1) -> 1
    const diamond: CircuitDefinition = {
      inputs: [
        { id: 'A', value: true },
        { id: 'B', value: true },
        { id: 'C', value: false },
      ],
      gates: [
        { id: 'G1', type: 'XOR', layer: 1, slot: 0, inputs: ['A', 'B'] },
        { id: 'G2', type: 'NAND', layer: 1, slot: 1, inputs: ['B', 'C'] },
        { id: 'G3', type: 'XOR', layer: 2, slot: 0, inputs: ['G1', 'G2'] },
      ],
      outputNodeId: 'G3',
    };
    expect(evaluateCircuit(diamond)).toBe(true);
    expect(evaluateCircuitTrace(diamond)).toEqual({
      A: true,
      B: true,
      C: false,
      G1: false,
      G2: true,
      G3: true,
    });

    // Inverter branch: G1 = AND(1, 1) -> 1; G2 = NOT(0) -> 1; G3 = NAND(1, 1) -> 0
    const invertedNand: CircuitDefinition = {
      inputs: [
        { id: 'A', value: true },
        { id: 'B', value: true },
        { id: 'C', value: false },
      ],
      gates: [
        { id: 'G1', type: 'AND', layer: 1, slot: 0, inputs: ['A', 'B'] },
        { id: 'G2', type: 'NOT', layer: 1, slot: 1, inputs: ['C'] },
        { id: 'G3', type: 'NAND', layer: 2, slot: 0, inputs: ['G1', 'G2'] },
      ],
      outputNodeId: 'G3',
    };
    expect(evaluateCircuit(invertedNand)).toBe(false);
  });

  it('verifies generated circuits across all 7 tiers and 20 seeds match evaluateCircuit and tier constraints', () => {
    for (let tier = 0; tier < RELAY_ADAPTIVE_LEVELS.length; tier += 1) {
      const cfg = RELAY_ADAPTIVE_LEVELS[tier];
      for (let s = 0; s < 20; s += 1) {
        const desired = s % 2 === 0;
        const round = generateCircuitRound(`seed-${s}`, s, tier, 'verify', desired);

        expect(evaluateCircuit(round.circuit)).toBe(round.expectedOutput);
        expect(round.expectedOutput).toBe(desired);
        expect(round.circuit.inputs).toHaveLength(cfg.inputCount);
        expect(round.timeLimitMs).toBe(cfg.roundTimeMs);

        if (tier === 0) {
          expect(round.circuit.gates).toHaveLength(1);
          expect(['AND', 'OR']).toContain(round.circuit.gates[0].type);
        } else if (tier === 1) {
          for (const g of round.circuit.gates) {
            expect(['AND', 'OR', 'XOR', 'NOT']).toContain(g.type);
          }
        } else if (tier === 2) {
          expect(round.circuit.gates).toHaveLength(2);
          for (const g of round.circuit.gates) {
            expect(['AND', 'OR']).toContain(g.type);
          }
        } else if (tier >= 4) {
          expect(round.circuit.gates).toHaveLength(3);
          if (tier === 5) {
            expect(round.circuit.gates.some((g) => g.type === 'NAND')).toBe(true);
          }
        }
      }
    }
  });

  it('maintains balanced ~50% ON / ~50% OFF outcomes with zero 3-in-a-row runs across sessions and seeds', () => {
    for (let s = 0; s < 30; s += 1) {
      for (const level of ['easy', 'normal', 'hard', 'expert'] as const) {
        const { rounds } = generateCircuitSession(`balance-${s}`, level);
        const onCount = rounds.filter((r) => r.expectedOutput).length;
        const offCount = rounds.length - onCount;
        expect(Math.abs(onCount - offCount)).toBeLessThanOrEqual(1);

        for (let i = 2; i < rounds.length; i += 1) {
          const allSame =
            rounds[i].expectedOutput === rounds[i - 1].expectedOutput &&
            rounds[i - 1].expectedOutput === rounds[i - 2].expectedOutput;
          expect(allSame).toBe(false);
        }
      }

      // Also verify adaptive target schedule balance directly.
      const sched = buildBalancedTargetSchedule(`adapt-bal-${s}`, 12, 'adaptive-balance');
      expect(sched.filter(Boolean)).toHaveLength(6);
      for (let i = 2; i < sched.length; i += 1) {
        expect(sched[i] === sched[i - 1] && sched[i - 1] === sched[i - 2]).toBe(false);
      }
    }
  });

  it('is strictly deterministic for identical seeds and difficulties', () => {
    const first = generateCircuitSession('same-seed', 'hard');
    const second = generateCircuitSession('same-seed', 'hard');
    expect(first).toEqual(second);

    const a1 = generateAdaptiveCircuitRound('adapt-seed', 5, 4);
    const a2 = generateAdaptiveCircuitRound('adapt-seed', 5, 4);
    expect(a1).toEqual(a2);
  });

  it('runs a 2-up / 1-down discrete staircase across levels 0..6 via @/sdk/adaptive', () => {
    let sc = createInitialRelayStaircase(RELAY_ADAPTIVE_START_LEVEL);
    expect(sc.level).toBe(2);

    // 1 correct does not yet step up
    sc = stepRelayStaircase(sc, true);
    expect(sc.level).toBe(2);

    // 2 consecutive correct steps up to 3
    sc = stepRelayStaircase(sc, true);
    expect(sc.level).toBe(3);

    // 1 miss steps down immediately to 2
    sc = stepRelayStaircase(sc, false);
    expect(sc.level).toBe(2);

    // Repeated misses floor cleanly at 0
    for (let i = 0; i < 6; i += 1) {
      sc = stepRelayStaircase(sc, false);
    }
    expect(sc.level).toBe(0);

    // Repeated passes cap cleanly at 6
    for (let i = 0; i < 20; i += 1) {
      sc = stepRelayStaircase(sc, true);
    }
    expect(sc.level).toBe(6);

    const highRating = computeRelayAdaptiveChallengeRating(6, [2, 2, 3, 3, 4, 4, 5, 5, 6, 6]);
    const lowRating = computeRelayAdaptiveChallengeRating(0, [2, 1, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(highRating).toBeGreaterThan(0.85);
    expect(lowRating).toBeLessThan(0.25);
  });

  it('preserves remaining round time across pause and resume and handles timeout cleanly', () => {
    let state = createInitialRelayForgeState();
    state = relayForgeReducer(state, { type: 'select-difficulty', level: 'easy' });
    state = relayForgeReducer(state, {
      type: 'start-session',
      sessionId: 'sess-1',
      startedAtMs: 1000,
      nowMs: 1000,
      seed: 'pause-seed',
    });

    const initialLimit = state.rounds[0].timeLimitMs;
    state = relayForgeReducer(state, { type: 'tick', nowMs: 4000 });
    expect(state.roundRemainingMs).toBe(initialLimit - 3000);

    state = relayForgeReducer(state, { type: 'pause', nowMs: 4500 });
    expect(state.paused).toBe(true);
    expect(state.roundRemainingMs).toBe(initialLimit - 3500);

    // Ticks while paused do not consume time
    state = relayForgeReducer(state, { type: 'tick', nowMs: 99999 });
    expect(state.roundRemainingMs).toBe(initialLimit - 3500);

    // Resume shifts deadline relative to new wall time
    state = relayForgeReducer(state, { type: 'resume', nowMs: 20000 });
    expect(state.paused).toBe(false);
    expect(state.roundDeadlineMs).toBe(20000 + (initialLimit - 3500));

    // Timeout transitions to feedback and records timeoutCount
    state = relayForgeReducer(state, {
      type: 'round-timeout',
      nowMs: state.roundDeadlineMs + 10,
    });
    expect(state.phase).toBe('feedback');
    expect(state.stats.timeoutCount).toBe(1);
    expect(state.lastFeedback?.kind).toBe('timeout');

    const summary = computeSessionSummary(state.stats, state.config);
    expect(summary.accuracy).toBe(0);
    expect(summary.normalizedResult).toBeGreaterThanOrEqual(0);
    expect(summary.normalizedResult).toBeLessThanOrEqual(1);
  });
});
