/**
 * Relay Forge — deterministic Visual Boolean Logic-Gate Circuit Evaluation engine.
 *
 * Generates 1-layer and 2-layer Astrolabe Foundry logic circuits (AND, OR, XOR,
 * NOT, NAND) across a 7-level adaptive staircase (2-up / 1-down via `@/sdk/adaptive`),
 * verifies every circuit with the pure `evaluateCircuit` evaluator, balances ~50% ON
 * and ~50% OFF outcomes with zero 3-in-a-row runs, and manages pause-safe timing,
 * scoring, and session statistics.
 */
import { assertExhaustive, createRng, type DifficultyLevel } from '@/sdk';
import {
  createStaircaseState,
  stepStaircase,
  type StaircaseConfig,
  type StaircaseState,
} from '@/sdk/adaptive';
import { challengeRatingForDifficulty, clamp01 } from '@/components/game-host/studio-persist';

type CircuitRng = ReturnType<typeof createRng>;

export const GAME_ID = 'logic-circuit-switch';
export const GAME_VERSION = '1.0.0';
export const GENERATOR_VERSION = '1.0.0';
export { SCORING_VERSION } from './versions';

export type InputId = 'A' | 'B' | 'C';
export type GateType = 'AND' | 'OR' | 'XOR' | 'NOT' | 'NAND';

export interface CircuitInputNode {
  readonly id: InputId;
  readonly value: boolean;
}

export interface CircuitGateNode {
  readonly id: string;
  readonly type: GateType;
  /** Column index in the circuit board (1 = first gate column, 2 = output gate column). */
  readonly layer: 1 | 2;
  /** Vertical slot hint inside the column (0 = top/center, 1 = bottom). */
  readonly slot: 0 | 1;
  /** Upstream node IDs ('A'|'B'|'C' or earlier gate IDs); length 1 for NOT, 2 for binary gates. */
  readonly inputs: readonly string[];
}

export interface CircuitDefinition {
  readonly inputs: readonly CircuitInputNode[];
  readonly gates: readonly CircuitGateNode[];
  readonly outputNodeId: string;
}

export interface CircuitRound {
  readonly index: number;
  readonly tierLevel: number;
  readonly circuit: CircuitDefinition;
  readonly expectedOutput: boolean;
  readonly trace: Readonly<Record<string, boolean>>;
  readonly gateCount: number;
  readonly layerCount: 1 | 2;
  readonly hasInverterOrNand: boolean;
  readonly timeLimitMs: number;
}

export interface RelayAdaptiveLevelConfig {
  readonly level: number;
  readonly inputCount: 2 | 3;
  readonly layerCount: 1 | 2;
  readonly roundTimeMs: number;
  readonly challengeRating: number;
}

export const RELAY_ADAPTIVE_START_LEVEL = 2;

export const RELAY_STAIRCASE_CONFIG: StaircaseConfig = {
  rule: '2-up-1-down',
  maxTier: 6,
};

/**
 * 7-step 2-up / 1-down adaptive staircase for Relay Forge.
 * Progresses from single AND/OR gates through XOR, NOT, 2-layer trees,
 * 3-gate diamonds, and brisk NAND + NOT full boolean mixes.
 */
export const RELAY_ADAPTIVE_LEVELS: readonly RelayAdaptiveLevelConfig[] = Object.freeze([
  {
    level: 0,
    inputCount: 2,
    layerCount: 1,
    roundTimeMs: 10000,
    challengeRating: 0.16,
  },
  {
    level: 1,
    inputCount: 2,
    layerCount: 1,
    roundTimeMs: 9500,
    challengeRating: 0.30,
  },
  {
    level: 2,
    inputCount: 3,
    layerCount: 2,
    roundTimeMs: 11000,
    challengeRating: 0.46,
  },
  {
    level: 3,
    inputCount: 3,
    layerCount: 2,
    roundTimeMs: 10500,
    challengeRating: 0.62,
  },
  {
    level: 4,
    inputCount: 3,
    layerCount: 2,
    roundTimeMs: 11000,
    challengeRating: 0.76,
  },
  {
    level: 5,
    inputCount: 3,
    layerCount: 2,
    roundTimeMs: 10000,
    challengeRating: 0.88,
  },
  {
    level: 6,
    inputCount: 3,
    layerCount: 2,
    roundTimeMs: 9000,
    challengeRating: 1.0,
  },
]);

export function getRelayAdaptiveLevel(level: number): RelayAdaptiveLevelConfig {
  const clamped = Math.max(
    0,
    Math.min(RELAY_ADAPTIVE_LEVELS.length - 1, Math.round(level)),
  );
  return RELAY_ADAPTIVE_LEVELS[clamped];
}

export function createInitialRelayStaircase(
  startLevel = RELAY_ADAPTIVE_START_LEVEL,
): StaircaseState {
  return createStaircaseState(startLevel, RELAY_STAIRCASE_CONFIG);
}

export function stepRelayStaircase(
  staircase: StaircaseState,
  isCorrect: boolean,
): StaircaseState {
  return stepStaircase(staircase, isCorrect);
}

export function computeRelayAdaptiveChallengeRating(
  settledLevel: number,
  levelsHistory: readonly number[] = [],
): number {
  const settled = getRelayAdaptiveLevel(settledLevel).challengeRating;
  if (levelsHistory.length === 0) return clamp01(settled);
  const avg =
    levelsHistory.reduce(
      (sum, lvl) => sum + getRelayAdaptiveLevel(lvl).challengeRating,
      0,
    ) / levelsHistory.length;
  return clamp01(Math.round((settled * 0.65 + avg * 0.35) * 1000) / 1000);
}

export interface DifficultyConfig {
  readonly level: DifficultyLevel;
  readonly rounds: number;
  readonly roundTimeMs: number;
  readonly tierSchedule: readonly number[];
  readonly challengeRating: number;
}

export function difficultyConfigFor(level: DifficultyLevel): DifficultyConfig {
  switch (level) {
    case 'easy':
      return {
        level: 'easy',
        rounds: 10,
        roundTimeMs: 10000,
        tierSchedule: [0, 0, 0, 0, 1, 1, 1, 1, 2, 2],
        challengeRating: challengeRatingForDifficulty('easy'),
      };
    case 'normal':
      return {
        level: 'normal',
        rounds: 12,
        roundTimeMs: 10500,
        tierSchedule: [0, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4],
        challengeRating: challengeRatingForDifficulty('normal'),
      };
    case 'hard':
      return {
        level: 'hard',
        rounds: 14,
        roundTimeMs: 10000,
        tierSchedule: [2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6],
        challengeRating: challengeRatingForDifficulty('hard'),
      };
    case 'expert':
      return {
        level: 'expert',
        rounds: 16,
        roundTimeMs: 9500,
        tierSchedule: [3, 4, 4, 4, 5, 5, 5, 5, 5, 6, 6, 6, 6, 6, 6, 6],
        challengeRating: challengeRatingForDifficulty('expert'),
      };
    case 'adaptive':
      return {
        level: 'adaptive',
        rounds: 12,
        roundTimeMs: getRelayAdaptiveLevel(RELAY_ADAPTIVE_START_LEVEL).roundTimeMs,
        tierSchedule: [RELAY_ADAPTIVE_START_LEVEL],
        challengeRating: challengeRatingForDifficulty('adaptive'),
      };
    default:
      return assertExhaustive(level, `${GAME_ID}:difficultyConfigFor`);
  }
}

/**
 * Pure boolean gate evaluation with strict arity checking.
 */
export function evaluateGate(type: GateType, inputValues: readonly boolean[]): boolean {
  switch (type) {
    case 'NOT':
      if (inputValues.length !== 1) {
        throw new Error(`${GAME_ID}: NOT gate expects 1 input, got ${inputValues.length}`);
      }
      return !inputValues[0];
    case 'AND':
      if (inputValues.length !== 2) {
        throw new Error(`${GAME_ID}: AND gate expects 2 inputs, got ${inputValues.length}`);
      }
      return inputValues[0] && inputValues[1];
    case 'OR':
      if (inputValues.length !== 2) {
        throw new Error(`${GAME_ID}: OR gate expects 2 inputs, got ${inputValues.length}`);
      }
      return inputValues[0] || inputValues[1];
    case 'XOR':
      if (inputValues.length !== 2) {
        throw new Error(`${GAME_ID}: XOR gate expects 2 inputs, got ${inputValues.length}`);
      }
      return inputValues[0] !== inputValues[1];
    case 'NAND':
      if (inputValues.length !== 2) {
        throw new Error(`${GAME_ID}: NAND gate expects 2 inputs, got ${inputValues.length}`);
      }
      return !(inputValues[0] && inputValues[1]);
    default:
      return assertExhaustive(type, `${GAME_ID}:evaluateGate`);
  }
}

/**
 * Evaluates every input and gate in topological order and returns the full
 * signal trace (`nodeId -> boolean`). Throws on unknown inputs, duplicate IDs,
 * cyclic dependencies, or invalid gate arity.
 */
export function evaluateCircuitTrace(
  circuit: CircuitDefinition,
): Readonly<Record<string, boolean>> {
  const values: Record<string, boolean> = {};

  for (const input of circuit.inputs) {
    if (Object.prototype.hasOwnProperty.call(values, input.id)) {
      throw new Error(`${GAME_ID}: duplicate input node "${input.id}"`);
    }
    values[input.id] = input.value;
  }

  for (const gate of circuit.gates) {
    if (Object.prototype.hasOwnProperty.call(values, gate.id)) {
      throw new Error(`${GAME_ID}: duplicate gate node "${gate.id}"`);
    }
    const resolvedInputs = gate.inputs.map((upstreamId) => {
      if (!Object.prototype.hasOwnProperty.call(values, upstreamId)) {
        throw new Error(
          `${GAME_ID}: gate "${gate.id}" references unresolved upstream node "${upstreamId}"`,
        );
      }
      return values[upstreamId];
    });
    values[gate.id] = evaluateGate(gate.type, resolvedInputs);
  }

  if (!Object.prototype.hasOwnProperty.call(values, circuit.outputNodeId)) {
    throw new Error(`${GAME_ID}: unknown output node "${circuit.outputNodeId}"`);
  }

  return values;
}

/**
 * Pure Boolean circuit evaluator returning whether the final Forge Lamp lights ON.
 */
export function evaluateCircuit(circuit: CircuitDefinition): boolean {
  const trace = evaluateCircuitTrace(circuit);
  return trace[circuit.outputNodeId];
}

function canFinishBalancedWithoutTriple(
  remTrue: number,
  remFalse: number,
  lastVal: boolean | null,
  runLen: number,
): boolean {
  if (remTrue < 0 || remFalse < 0) return false;
  if (runLen >= 3) return false;
  const maxTrueCapacity =
    lastVal === true ? (2 - runLen) + 2 * remFalse : 2 * (remFalse + 1);
  const maxFalseCapacity =
    lastVal === false ? (2 - runLen) + 2 * remTrue : 2 * (remTrue + 1);
  return remTrue <= maxTrueCapacity && remFalse <= maxFalseCapacity;
}

/**
 * Builds a deterministic ~50% ON / ~50% OFF target schedule with zero runs of
 * 3 or more identical answers in a row.
 */
export function buildBalancedTargetSchedule(
  seed: string,
  count: number,
  namespace: string = 'schedule',
): readonly boolean[] {
  if (count <= 0) return [];
  const rng = createRng(`${GAME_ID}::${GENERATOR_VERSION}::${namespace}::${seed}::n${count}`);

  const baseHalf = Math.floor(count / 2);
  let remTrue = baseHalf + (count % 2 === 1 && rng.next() < 0.5 ? 1 : 0);
  let remFalse = count - remTrue;

  const schedule: boolean[] = [];
  let lastVal: boolean | null = null;
  let runLen = 0;

  for (let i = 0; i < count; i += 1) {
    const nextRunTrue = lastVal === true ? runLen + 1 : 1;
    const nextRunFalse = lastVal === false ? runLen + 1 : 1;

    const allowTrue =
      remTrue > 0 &&
      canFinishBalancedWithoutTriple(remTrue - 1, remFalse, true, nextRunTrue);
    const allowFalse =
      remFalse > 0 &&
      canFinishBalancedWithoutTriple(remTrue, remFalse - 1, false, nextRunFalse);

    let chosen: boolean;
    if (allowTrue && !allowFalse) {
      chosen = true;
    } else if (allowFalse && !allowTrue) {
      chosen = false;
    } else {
      const pTrue = remTrue / (remTrue + remFalse);
      chosen = rng.next() < pTrue;
    }

    schedule.push(chosen);
    if (chosen) {
      remTrue -= 1;
    } else {
      remFalse -= 1;
    }
    runLen = lastVal === chosen ? runLen + 1 : 1;
    lastVal = chosen;
  }

  return schedule;
}

function pickFrom<T>(rng: CircuitRng, items: readonly T[]): T {
  const idx = Math.floor(rng.next() * items.length);
  return items[Math.min(items.length - 1, Math.max(0, idx))];
}

interface CircuitTopologyTemplate {
  readonly inputIds: readonly InputId[];
  readonly gates: readonly CircuitGateNode[];
  readonly outputNodeId: string;
  readonly layerCount: 1 | 2;
}

function buildTopologyForTier(rng: CircuitRng, tierLevel: number): CircuitTopologyTemplate {
  switch (tierLevel) {
    case 0: {
      // 1 gate (AND / OR), 2 inputs.
      const g1Type = pickFrom<GateType>(rng, ['AND', 'OR']);
      return {
        inputIds: ['A', 'B'],
        gates: [{ id: 'G1', type: g1Type, layer: 1, slot: 0, inputs: ['A', 'B'] }],
        outputNodeId: 'G1',
        layerCount: 1,
      };
    }

    case 1: {
      // 1 gate (AND / OR / XOR) + optional NOT, 2 inputs.
      const variant = rng.next();
      if (variant < 0.45) {
        const g1Type = pickFrom<GateType>(rng, ['XOR', 'XOR', 'AND', 'OR']);
        return {
          inputIds: ['A', 'B'],
          gates: [{ id: 'G1', type: g1Type, layer: 1, slot: 0, inputs: ['A', 'B'] }],
          outputNodeId: 'G1',
          layerCount: 1,
        };
      }
      if (variant < 0.78) {
        // Inline NOT on input A or B feeding an AND/OR/XOR gate.
        const invertTop = rng.next() < 0.5;
        const mainType = pickFrom<GateType>(rng, ['AND', 'OR', 'XOR']);
        if (invertTop) {
          return {
            inputIds: ['A', 'B'],
            gates: [
              { id: 'G1', type: 'NOT', layer: 1, slot: 0, inputs: ['A'] },
              { id: 'G2', type: mainType, layer: 2, slot: 0, inputs: ['G1', 'B'] },
            ],
            outputNodeId: 'G2',
            layerCount: 2,
          };
        }
        return {
          inputIds: ['A', 'B'],
          gates: [
            { id: 'G1', type: 'NOT', layer: 1, slot: 1, inputs: ['B'] },
            { id: 'G2', type: mainType, layer: 2, slot: 0, inputs: ['A', 'G1'] },
          ],
          outputNodeId: 'G2',
          layerCount: 2,
        };
      }
      // Output NOT inverting AND/OR/XOR.
      const baseType = pickFrom<GateType>(rng, ['AND', 'OR', 'XOR']);
      return {
        inputIds: ['A', 'B'],
        gates: [
          { id: 'G1', type: baseType, layer: 1, slot: 0, inputs: ['A', 'B'] },
          { id: 'G2', type: 'NOT', layer: 2, slot: 0, inputs: ['G1'] },
        ],
        outputNodeId: 'G2',
        layerCount: 2,
      };
    }

    case 2: {
      // 2-layer tree (2 gates: AND/OR feeding AND/OR), 3 inputs.
      const g1Type = pickFrom<GateType>(rng, ['AND', 'OR']);
      const g2Type = g1Type === 'AND' ? pickFrom<GateType>(rng, ['OR', 'OR', 'AND']) : pickFrom<GateType>(rng, ['AND', 'AND', 'OR']);
      const topBranch = rng.next() < 0.5;
      if (topBranch) {
        return {
          inputIds: ['A', 'B', 'C'],
          gates: [
            { id: 'G1', type: g1Type, layer: 1, slot: 0, inputs: ['A', 'B'] },
            { id: 'G2', type: g2Type, layer: 2, slot: 0, inputs: ['G1', 'C'] },
          ],
          outputNodeId: 'G2',
          layerCount: 2,
        };
      }
      return {
        inputIds: ['A', 'B', 'C'],
        gates: [
          { id: 'G1', type: g1Type, layer: 1, slot: 1, inputs: ['B', 'C'] },
          { id: 'G2', type: g2Type, layer: 2, slot: 0, inputs: ['A', 'G1'] },
        ],
        outputNodeId: 'G2',
        layerCount: 2,
      };
    }

    case 3: {
      // 2-layer tree with XOR & NOT, 3 inputs.
      const useInverterBranch = rng.next() < 0.5;
      const topPrimary = rng.next() < 0.5;
      if (useInverterBranch) {
        const g1Type = pickFrom<GateType>(rng, ['AND', 'OR', 'XOR']);
        const g3Type = pickFrom<GateType>(rng, ['AND', 'OR', 'XOR']);
        if (topPrimary) {
          return {
            inputIds: ['A', 'B', 'C'],
            gates: [
              { id: 'G1', type: g1Type, layer: 1, slot: 0, inputs: ['A', 'B'] },
              { id: 'G2', type: 'NOT', layer: 1, slot: 1, inputs: ['C'] },
              { id: 'G3', type: g3Type, layer: 2, slot: 0, inputs: ['G1', 'G2'] },
            ],
            outputNodeId: 'G3',
            layerCount: 2,
          };
        }
        return {
          inputIds: ['A', 'B', 'C'],
          gates: [
            { id: 'G1', type: 'NOT', layer: 1, slot: 0, inputs: ['A'] },
            { id: 'G2', type: g1Type, layer: 1, slot: 1, inputs: ['B', 'C'] },
            { id: 'G3', type: g3Type, layer: 2, slot: 0, inputs: ['G1', 'G2'] },
          ],
          outputNodeId: 'G3',
          layerCount: 2,
        };
      }

      // 2-gate tree guaranteeing at least one XOR.
      const xorInLayer1 = rng.next() < 0.5;
      const g1Type = xorInLayer1 ? 'XOR' : pickFrom<GateType>(rng, ['AND', 'OR']);
      const g2Type = xorInLayer1 ? pickFrom<GateType>(rng, ['AND', 'OR', 'XOR']) : 'XOR';
      if (topPrimary) {
        return {
          inputIds: ['A', 'B', 'C'],
          gates: [
            { id: 'G1', type: g1Type, layer: 1, slot: 0, inputs: ['A', 'B'] },
            { id: 'G2', type: g2Type, layer: 2, slot: 0, inputs: ['G1', 'C'] },
          ],
          outputNodeId: 'G2',
          layerCount: 2,
        };
      }
      return {
        inputIds: ['A', 'B', 'C'],
        gates: [
          { id: 'G1', type: g1Type, layer: 1, slot: 1, inputs: ['B', 'C'] },
          { id: 'G2', type: g2Type, layer: 2, slot: 0, inputs: ['A', 'G1'] },
        ],
        outputNodeId: 'G2',
        layerCount: 2,
      };
    }

    case 4: {
      // 3-gate diamond / 2-layer circuit (AND, OR, XOR, NOT), 3 inputs.
      const useDiamond = rng.next() < 0.72;
      if (useDiamond) {
        const g1Type = pickFrom<GateType>(rng, ['AND', 'OR', 'XOR']);
        const g2Type = pickFrom<GateType>(rng, ['AND', 'OR', 'XOR']);
        const g3Type = pickFrom<GateType>(rng, ['AND', 'OR', 'XOR']);
        return {
          inputIds: ['A', 'B', 'C'],
          gates: [
            { id: 'G1', type: g1Type, layer: 1, slot: 0, inputs: ['A', 'B'] },
            { id: 'G2', type: g2Type, layer: 1, slot: 1, inputs: ['B', 'C'] },
            { id: 'G3', type: g3Type, layer: 2, slot: 0, inputs: ['G1', 'G2'] },
          ],
          outputNodeId: 'G3',
          layerCount: 2,
        };
      }
      const topBranch = rng.next() < 0.5;
      const g1Type = pickFrom<GateType>(rng, ['XOR', 'AND', 'OR']);
      const g3Type = pickFrom<GateType>(rng, ['XOR', 'AND', 'OR']);
      return topBranch
        ? {
            inputIds: ['A', 'B', 'C'],
            gates: [
              { id: 'G1', type: g1Type, layer: 1, slot: 0, inputs: ['A', 'B'] },
              { id: 'G2', type: 'NOT', layer: 1, slot: 1, inputs: ['C'] },
              { id: 'G3', type: g3Type, layer: 2, slot: 0, inputs: ['G1', 'G2'] },
            ],
            outputNodeId: 'G3',
            layerCount: 2,
          }
        : {
            inputIds: ['A', 'B', 'C'],
            gates: [
              { id: 'G1', type: 'NOT', layer: 1, slot: 0, inputs: ['A'] },
              { id: 'G2', type: g1Type, layer: 1, slot: 1, inputs: ['B', 'C'] },
              { id: 'G3', type: g3Type, layer: 2, slot: 0, inputs: ['G1', 'G2'] },
            ],
            outputNodeId: 'G3',
            layerCount: 2,
          };
    }

    case 5: {
      // 3-gate circuit adding NAND + NOT, 3 inputs.
      const useDiamond = rng.next() < 0.65;
      if (useDiamond) {
        const nandPosition = Math.floor(rng.next() * 3);
        const pool: readonly GateType[] = ['AND', 'OR', 'XOR', 'NAND'];
        const g1Type = nandPosition === 0 ? 'NAND' : pickFrom(rng, pool);
        const g2Type = nandPosition === 1 ? 'NAND' : pickFrom(rng, pool);
        const g3Type = nandPosition === 2 ? 'NAND' : pickFrom(rng, pool);
        return {
          inputIds: ['A', 'B', 'C'],
          gates: [
            { id: 'G1', type: g1Type, layer: 1, slot: 0, inputs: ['A', 'B'] },
            { id: 'G2', type: g2Type, layer: 1, slot: 1, inputs: ['B', 'C'] },
            { id: 'G3', type: g3Type, layer: 2, slot: 0, inputs: ['G1', 'G2'] },
          ],
          outputNodeId: 'G3',
          layerCount: 2,
        };
      }
      const nandOutput = rng.next() < 0.5;
      const topBranch = rng.next() < 0.5;
      const primaryType: GateType = nandOutput ? pickFrom(rng, ['AND', 'OR', 'XOR']) : 'NAND';
      const finalType: GateType = nandOutput ? 'NAND' : pickFrom(rng, ['AND', 'OR', 'XOR']);
      return topBranch
        ? {
            inputIds: ['A', 'B', 'C'],
            gates: [
              { id: 'G1', type: primaryType, layer: 1, slot: 0, inputs: ['A', 'B'] },
              { id: 'G2', type: 'NOT', layer: 1, slot: 1, inputs: ['C'] },
              { id: 'G3', type: finalType, layer: 2, slot: 0, inputs: ['G1', 'G2'] },
            ],
            outputNodeId: 'G3',
            layerCount: 2,
          }
        : {
            inputIds: ['A', 'B', 'C'],
            gates: [
              { id: 'G1', type: 'NOT', layer: 1, slot: 0, inputs: ['A'] },
              { id: 'G2', type: primaryType, layer: 1, slot: 1, inputs: ['B', 'C'] },
              { id: 'G3', type: finalType, layer: 2, slot: 0, inputs: ['G1', 'G2'] },
            ],
            outputNodeId: 'G3',
            layerCount: 2,
          };
    }

    default: {
      // Level 6: 3-gate full boolean mix (AND, OR, XOR, NAND, NOT), brisk 9000ms.
      const useDiamond = rng.next() < 0.65;
      const richPool: readonly GateType[] = ['XOR', 'NAND', 'AND', 'OR'];
      if (useDiamond) {
        const g1Type = pickFrom<GateType>(rng, ['XOR', 'NAND', 'AND', 'OR']);
        const g2Type = pickFrom<GateType>(rng, ['NAND', 'XOR', 'OR', 'AND']);
        const g3Type =
          g1Type !== 'XOR' && g1Type !== 'NAND' && g2Type !== 'XOR' && g2Type !== 'NAND'
            ? pickFrom<GateType>(rng, ['XOR', 'NAND'])
            : pickFrom(rng, richPool);
        return {
          inputIds: ['A', 'B', 'C'],
          gates: [
            { id: 'G1', type: g1Type, layer: 1, slot: 0, inputs: ['A', 'B'] },
            { id: 'G2', type: g2Type, layer: 1, slot: 1, inputs: ['B', 'C'] },
            { id: 'G3', type: g3Type, layer: 2, slot: 0, inputs: ['G1', 'G2'] },
          ],
          outputNodeId: 'G3',
          layerCount: 2,
        };
      }
      const topBranch = rng.next() < 0.5;
      const branchType = pickFrom<GateType>(rng, ['XOR', 'NAND', 'AND', 'OR']);
      const finalType = pickFrom<GateType>(rng, ['NAND', 'XOR']);
      return topBranch
        ? {
            inputIds: ['A', 'B', 'C'],
            gates: [
              { id: 'G1', type: branchType, layer: 1, slot: 0, inputs: ['A', 'B'] },
              { id: 'G2', type: 'NOT', layer: 1, slot: 1, inputs: ['C'] },
              { id: 'G3', type: finalType, layer: 2, slot: 0, inputs: ['G1', 'G2'] },
            ],
            outputNodeId: 'G3',
            layerCount: 2,
          }
        : {
            inputIds: ['A', 'B', 'C'],
            gates: [
              { id: 'G1', type: 'NOT', layer: 1, slot: 0, inputs: ['A'] },
              { id: 'G2', type: branchType, layer: 1, slot: 1, inputs: ['B', 'C'] },
              { id: 'G3', type: finalType, layer: 2, slot: 0, inputs: ['G1', 'G2'] },
            ],
            outputNodeId: 'G3',
            layerCount: 2,
          };
    }
  }
}

function enumerateInputAssignments(inputIds: readonly InputId[]): CircuitInputNode[][] {
  const count = inputIds.length;
  const total = 1 << count;
  const assignments: CircuitInputNode[][] = [];
  for (let mask = 0; mask < total; mask += 1) {
    const row: CircuitInputNode[] = [];
    for (let i = 0; i < count; i += 1) {
      row.push({
        id: inputIds[i],
        value: Boolean((mask >> (count - 1 - i)) & 1),
      });
    }
    assignments.push(row);
  }
  return assignments;
}

/**
 * Generates a single deterministic, verified Relay Forge circuit round at the
 * requested tier level (0..6). When `desiredOutput` is provided, picks a valid
 * non-degenerate input assignment whose evaluated output equals `desiredOutput`.
 */
export function generateCircuitRound(
  seed: string,
  roundIndex: number,
  tierLevel: number,
  namespace: string = 'fixed',
  desiredOutput?: boolean,
): CircuitRound {
  const stepCfg = getRelayAdaptiveLevel(tierLevel);
  const rng = createRng(
    `${GAME_ID}::${GENERATOR_VERSION}::${namespace}::${seed}::r${roundIndex}-lvl${stepCfg.level}`,
  );

  const targetOutput = desiredOutput ?? rng.next() < 0.5;

  for (let attempt = 0; attempt < 16; attempt += 1) {
    const topology = buildTopologyForTier(rng, stepCfg.level);
    const allAssignments = enumerateInputAssignments(topology.inputIds);

    const matching: {
      circuit: CircuitDefinition;
      trace: Readonly<Record<string, boolean>>;
      mixed: boolean;
    }[] = [];
    let hasOpposite = false;

    for (const inputs of allAssignments) {
      const circuit: CircuitDefinition = {
        inputs,
        gates: topology.gates,
        outputNodeId: topology.outputNodeId,
      };
      const trace = evaluateCircuitTrace(circuit);
      const output = trace[circuit.outputNodeId];
      if (output === targetOutput) {
        const trueCount = inputs.filter((n) => n.value).length;
        const mixed = trueCount > 0 && trueCount < inputs.length;
        matching.push({ circuit, trace, mixed });
      } else {
        hasOpposite = true;
      }
    }

    // Require non-constant circuits so the answer always depends on the inputs.
    if (matching.length > 0 && hasOpposite) {
      const preferred = matching.filter((item) => item.mixed);
      const pool = preferred.length > 0 && rng.next() < 0.8 ? preferred : matching;
      const picked = pickFrom(rng, pool);
      const expectedOutput = evaluateCircuit(picked.circuit);
      const hasInverterOrNand = picked.circuit.gates.some(
        (g) => g.type === 'NOT' || g.type === 'NAND',
      );

      return {
        index: roundIndex,
        tierLevel: stepCfg.level,
        circuit: picked.circuit,
        expectedOutput,
        trace: picked.trace,
        gateCount: picked.circuit.gates.length,
        layerCount: topology.layerCount,
        hasInverterOrNand,
        timeLimitMs: stepCfg.roundTimeMs,
      };
    }
  }

  // Deterministic fallback guaranteed to satisfy desiredOutput.
  const fallbackInputs: CircuitInputNode[] = [
    { id: 'A', value: targetOutput },
    { id: 'B', value: true },
  ];
  const fallbackCircuit: CircuitDefinition = {
    inputs: fallbackInputs,
    gates: [{ id: 'G1', type: 'AND', layer: 1, slot: 0, inputs: ['A', 'B'] }],
    outputNodeId: 'G1',
  };
  const trace = evaluateCircuitTrace(fallbackCircuit);
  return {
    index: roundIndex,
    tierLevel: stepCfg.level,
    circuit: fallbackCircuit,
    expectedOutput: trace.G1,
    trace,
    gateCount: 1,
    layerCount: 1,
    hasInverterOrNand: false,
    timeLimitMs: stepCfg.roundTimeMs,
  };
}

/**
 * Generate a single deterministic adaptive round at the live staircase level,
 * aligned with the session's balanced ON/OFF target schedule.
 */
export function generateAdaptiveCircuitRound(
  seed: string,
  roundIndex: number,
  adaptiveLevel: number,
): CircuitRound {
  const totalAdaptiveRounds = difficultyConfigFor('adaptive').rounds;
  const schedule = buildBalancedTargetSchedule(
    seed,
    Math.max(totalAdaptiveRounds, roundIndex + 1),
    'adaptive-balance',
  );
  return generateCircuitRound(
    seed,
    roundIndex,
    adaptiveLevel,
    'adaptive',
    schedule[roundIndex],
  );
}

/**
 * Deterministic seeded generator for a full non-adaptive Relay Forge session
 * with exact ~50% ON / ~50% OFF balance and zero 3-in-a-row runs.
 */
export function generateCircuitSession(
  seed: string,
  level: DifficultyLevel,
): { readonly config: DifficultyConfig; readonly rounds: readonly CircuitRound[] } {
  const config = difficultyConfigFor(level);
  const targetSchedule = buildBalancedTargetSchedule(seed, config.rounds, `${level}-balance`);
  const rounds: CircuitRound[] = [];
  for (let i = 0; i < config.rounds; i += 1) {
    const tier =
      config.tierSchedule[Math.min(i, config.tierSchedule.length - 1)] ??
      RELAY_ADAPTIVE_START_LEVEL;
    rounds.push(generateCircuitRound(seed, i, tier, level, targetSchedule[i]));
  }
  return { config, rounds };
}

export type RoundFeedbackKind = 'correct' | 'wrong' | 'timeout';

export interface LastRoundFeedback {
  readonly kind: RoundFeedbackKind;
  readonly chosenAnswer: boolean | null;
  readonly expectedAnswer: boolean;
  readonly pointsEarned: number;
  readonly solveTimeMs: number | null;
}

export interface CircuitSessionStats {
  readonly score: number;
  readonly roundsPlayed: number;
  readonly correctCount: number;
  readonly wrongCount: number;
  readonly timeoutCount: number;
  readonly multiLayerCorrect: number;
  readonly multiLayerTotal: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly solveTimesMs: readonly number[];
}

export type RelayForgePhase = 'intro' | 'playing' | 'feedback' | 'results';
export type PersistLifecycleState = 'idle' | 'started' | 'succeeded' | 'failed';

export interface RelayForgeState {
  readonly phase: RelayForgePhase;
  readonly difficulty: DifficultyLevel;
  readonly paused: boolean;
  readonly tutorialOpen: boolean;
  readonly sessionId: string | null;
  readonly startedAtMs: number | null;
  readonly seed: string;
  readonly config: DifficultyConfig;
  readonly rounds: readonly CircuitRound[];
  readonly roundIndex: number;
  readonly roundStartedAtMs: number;
  readonly roundDeadlineMs: number;
  readonly roundRemainingMs: number;
  readonly lastFeedback: LastRoundFeedback | null;
  readonly stats: CircuitSessionStats;
  readonly staircase: StaircaseState;
  readonly adaptiveLevelsHistory: readonly number[];
  readonly forced: boolean;
  readonly forcedNormalized: number | null;
  readonly persistState: PersistLifecycleState;
  readonly persistedXp: number;
  readonly persistedCoins: number;
  readonly lastError: string | null;
}

export type RelayForgeAction =
  | { readonly type: 'select-difficulty'; readonly level: DifficultyLevel }
  | { readonly type: 'tutorial-open' }
  | { readonly type: 'tutorial-close' }
  | {
      readonly type: 'start-session';
      readonly sessionId: string;
      readonly startedAtMs: number;
      readonly nowMs: number;
      readonly seed: string;
    }
  | { readonly type: 'answer'; readonly choice: boolean; readonly nowMs: number }
  | { readonly type: 'tick'; readonly nowMs: number }
  | { readonly type: 'round-timeout'; readonly nowMs: number }
  | { readonly type: 'advance-round'; readonly nowMs: number }
  | { readonly type: 'pause'; readonly nowMs: number }
  | { readonly type: 'resume'; readonly nowMs: number }
  | { readonly type: 'force-complete'; readonly outcome: 'win' | 'lose' }
  | { readonly type: 'persist-started' }
  | { readonly type: 'persist-succeeded'; readonly xp: number; readonly coins: number }
  | { readonly type: 'persist-failed'; readonly xp: number; readonly error: string };

export function createEmptyStats(): CircuitSessionStats {
  return {
    score: 0,
    roundsPlayed: 0,
    correctCount: 0,
    wrongCount: 0,
    timeoutCount: 0,
    multiLayerCorrect: 0,
    multiLayerTotal: 0,
    streak: 0,
    bestStreak: 0,
    solveTimesMs: [],
  };
}

export function meanOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  let sum = 0;
  for (let i = 0; i < values.length; i += 1) {
    sum += values[i];
  }
  return Math.round(sum / values.length);
}

export function computePointsForCorrectRound(
  round: CircuitRound,
  solveTimeMs: number,
  nextStreak: number,
): number {
  const remainingRatio = clamp01(1 - solveTimeMs / Math.max(1, round.timeLimitMs));
  const base = 100;
  const tierBonus = round.tierLevel * 20;
  const speedBonus = Math.round(remainingRatio * 60);
  const streakBonus = Math.min(nextStreak, 8) * 15;
  return base + tierBonus + speedBonus + streakBonus;
}

export interface RelaySessionSummary {
  readonly accuracy: number;
  readonly multiLayerAccuracy: number | null;
  readonly meanSolveMs: number | null;
  readonly normalizedResult: number;
}

export function computeSessionSummary(
  stats: CircuitSessionStats,
  config: DifficultyConfig,
  forcedNormalized: number | null = null,
): RelaySessionSummary {
  const accuracy = stats.roundsPlayed > 0 ? stats.correctCount / stats.roundsPlayed : 0;
  const multiLayerAccuracy =
    stats.multiLayerTotal > 0 ? stats.multiLayerCorrect / stats.multiLayerTotal : null;
  const meanSolveMs = meanOf(stats.solveTimesMs);

  if (forcedNormalized !== null) {
    return {
      accuracy,
      multiLayerAccuracy,
      meanSolveMs,
      normalizedResult: clamp01(forcedNormalized),
    };
  }

  const speedScore =
    meanSolveMs === null
      ? 0
      : clamp01(1 - (meanSolveMs - 1000) / Math.max(1500, config.roundTimeMs - 1000));
  const streakScore =
    config.rounds > 0 ? clamp01(stats.bestStreak / Math.min(8, config.rounds)) : 0;
  const normalizedResult = clamp01(accuracy * 0.75 + speedScore * 0.15 + streakScore * 0.1);

  return {
    accuracy,
    multiLayerAccuracy,
    meanSolveMs,
    normalizedResult,
  };
}

export function createInitialRelayForgeState(): RelayForgeState {
  const difficulty: DifficultyLevel = 'normal';
  return {
    phase: 'intro',
    difficulty,
    paused: false,
    tutorialOpen: false,
    sessionId: null,
    startedAtMs: null,
    seed: '0',
    config: difficultyConfigFor(difficulty),
    rounds: [],
    roundIndex: 0,
    roundStartedAtMs: 0,
    roundDeadlineMs: 0,
    roundRemainingMs: 0,
    lastFeedback: null,
    stats: createEmptyStats(),
    staircase: createInitialRelayStaircase(RELAY_ADAPTIVE_START_LEVEL),
    adaptiveLevelsHistory: [],
    forced: false,
    forcedNormalized: null,
    persistState: 'idle',
    persistedXp: 0,
    persistedCoins: 0,
    lastError: null,
  };
}

function recordRoundOutcome(
  stats: CircuitSessionStats,
  round: CircuitRound,
  correct: boolean,
  timedOut: boolean,
  solveTimeMs: number | null,
  pointsEarned: number,
): CircuitSessionStats {
  const nextStreak = correct ? stats.streak + 1 : 0;
  const nextBestStreak = Math.max(stats.bestStreak, nextStreak);
  const solveTimesMs =
    solveTimeMs !== null ? [...stats.solveTimesMs, solveTimeMs] : stats.solveTimesMs;
  const isMultiLayer = round.layerCount >= 2;

  return {
    score: stats.score + pointsEarned,
    roundsPlayed: stats.roundsPlayed + 1,
    correctCount: stats.correctCount + (correct ? 1 : 0),
    wrongCount: stats.wrongCount + (!correct && !timedOut ? 1 : 0),
    timeoutCount: stats.timeoutCount + (timedOut ? 1 : 0),
    multiLayerCorrect: stats.multiLayerCorrect + (isMultiLayer && correct ? 1 : 0),
    multiLayerTotal: stats.multiLayerTotal + (isMultiLayer ? 1 : 0),
    streak: nextStreak,
    bestStreak: nextBestStreak,
    solveTimesMs,
  };
}

export function relayForgeReducer(
  state: RelayForgeState,
  action: RelayForgeAction,
): RelayForgeState {
  switch (action.type) {
    case 'select-difficulty':
      if (state.phase !== 'intro') return state;
      return {
        ...state,
        difficulty: action.level,
        config: difficultyConfigFor(action.level),
      };

    case 'tutorial-open':
      return { ...state, tutorialOpen: true };

    case 'tutorial-close':
      return { ...state, tutorialOpen: false };

    case 'start-session': {
      const isAdaptive = state.difficulty === 'adaptive';
      const baseConfig = difficultyConfigFor(state.difficulty);
      const startStaircase = createInitialRelayStaircase(RELAY_ADAPTIVE_START_LEVEL);
      let config: DifficultyConfig;
      let rounds: readonly CircuitRound[];
      if (isAdaptive) {
        const startStep = getRelayAdaptiveLevel(startStaircase.level);
        config = {
          ...baseConfig,
          roundTimeMs: startStep.roundTimeMs,
          challengeRating: startStep.challengeRating,
        };
        rounds = [generateAdaptiveCircuitRound(action.seed, 0, startStaircase.level)];
      } else {
        const generated = generateCircuitSession(action.seed, state.difficulty);
        config = generated.config;
        rounds = generated.rounds;
      }
      const firstRound = rounds[0];
      const firstLimit = firstRound?.timeLimitMs ?? config.roundTimeMs;
      return {
        ...state,
        phase: 'playing',
        paused: false,
        tutorialOpen: false,
        sessionId: action.sessionId,
        startedAtMs: action.startedAtMs,
        seed: action.seed,
        config,
        rounds,
        roundIndex: 0,
        roundStartedAtMs: action.nowMs,
        roundDeadlineMs: action.nowMs + firstLimit,
        roundRemainingMs: firstLimit,
        lastFeedback: null,
        stats: createEmptyStats(),
        staircase: startStaircase,
        adaptiveLevelsHistory: isAdaptive ? [startStaircase.level] : [],
        forced: false,
        forcedNormalized: null,
        persistState: 'idle',
        persistedXp: 0,
        persistedCoins: 0,
        lastError: null,
      };
    }

    case 'tick': {
      if (state.phase !== 'playing' || state.paused) return state;
      const remaining = Math.max(0, state.roundDeadlineMs - action.nowMs);
      if (remaining === state.roundRemainingMs) return state;
      return {
        ...state,
        roundRemainingMs: remaining,
      };
    }

    case 'answer': {
      if (state.phase !== 'playing' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;
      if (action.nowMs >= state.roundDeadlineMs) {
        return state;
      }
      const solveTimeMs = Math.max(80, Math.round(action.nowMs - state.roundStartedAtMs));
      const isCorrect = action.choice === round.expectedOutput;
      const nextStreak = isCorrect ? state.stats.streak + 1 : 0;
      const pointsEarned = isCorrect
        ? computePointsForCorrectRound(round, solveTimeMs, nextStreak)
        : 0;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepRelayStaircase(state.staircase, isCorrect)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? (() => {
              const stepCfg = getRelayAdaptiveLevel(nextStaircase.level);
              return {
                ...state.config,
                roundTimeMs: stepCfg.roundTimeMs,
                challengeRating: computeRelayAdaptiveChallengeRating(
                  nextStaircase.level,
                  state.adaptiveLevelsHistory,
                ),
              };
            })()
          : state.config;

      return {
        ...state,
        phase: 'feedback',
        config: nextConfig,
        staircase: nextStaircase,
        roundRemainingMs: Math.max(0, state.roundDeadlineMs - action.nowMs),
        stats: recordRoundOutcome(
          state.stats,
          round,
          isCorrect,
          false,
          solveTimeMs,
          pointsEarned,
        ),
        lastFeedback: {
          kind: isCorrect ? 'correct' : 'wrong',
          chosenAnswer: action.choice,
          expectedAnswer: round.expectedOutput,
          pointsEarned,
          solveTimeMs,
        },
      };
    }

    case 'round-timeout': {
      if (state.phase !== 'playing' || state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (!round) return state;

      const nextStaircase =
        state.difficulty === 'adaptive'
          ? stepRelayStaircase(state.staircase, false)
          : state.staircase;
      const nextConfig =
        state.difficulty === 'adaptive'
          ? (() => {
              const stepCfg = getRelayAdaptiveLevel(nextStaircase.level);
              return {
                ...state.config,
                roundTimeMs: stepCfg.roundTimeMs,
                challengeRating: computeRelayAdaptiveChallengeRating(
                  nextStaircase.level,
                  state.adaptiveLevelsHistory,
                ),
              };
            })()
          : state.config;

      return {
        ...state,
        phase: 'feedback',
        config: nextConfig,
        staircase: nextStaircase,
        roundRemainingMs: 0,
        stats: recordRoundOutcome(state.stats, round, false, true, null, 0),
        lastFeedback: {
          kind: 'timeout',
          chosenAnswer: null,
          expectedAnswer: round.expectedOutput,
          pointsEarned: 0,
          solveTimeMs: null,
        },
      };
    }

    case 'advance-round': {
      if (state.phase !== 'feedback' || state.paused) return state;
      const nextIndex = state.roundIndex + 1;
      const totalPlanned = state.config.rounds;
      if (nextIndex >= totalPlanned) {
        return {
          ...state,
          phase: 'results',
          paused: false,
          lastFeedback: null,
        };
      }
      let nextRounds = state.rounds;
      let nextHistory = state.adaptiveLevelsHistory;
      if (state.difficulty === 'adaptive' && nextIndex >= state.rounds.length) {
        const nextAdaptiveRound = generateAdaptiveCircuitRound(
          state.seed,
          nextIndex,
          state.staircase.level,
        );
        nextRounds = [...state.rounds, nextAdaptiveRound];
        nextHistory = [...state.adaptiveLevelsHistory, state.staircase.level];
      }
      const nextRound = nextRounds[nextIndex];
      if (!nextRound) {
        return {
          ...state,
          phase: 'results',
          paused: false,
          lastFeedback: null,
        };
      }
      return {
        ...state,
        phase: 'playing',
        rounds: nextRounds,
        adaptiveLevelsHistory: nextHistory,
        roundIndex: nextIndex,
        roundStartedAtMs: action.nowMs,
        roundDeadlineMs: action.nowMs + nextRound.timeLimitMs,
        roundRemainingMs: nextRound.timeLimitMs,
        lastFeedback: null,
      };
    }

    case 'pause': {
      if ((state.phase !== 'playing' && state.phase !== 'feedback') || state.paused) {
        return state;
      }
      const frozenRemaining =
        state.phase === 'playing'
          ? Math.max(0, state.roundDeadlineMs - action.nowMs)
          : state.roundRemainingMs;
      return {
        ...state,
        paused: true,
        roundRemainingMs: frozenRemaining,
      };
    }

    case 'resume': {
      if (!state.paused) return state;
      const round = state.rounds[state.roundIndex];
      if (state.phase === 'playing' && round) {
        const elapsedBeforePause = Math.max(0, round.timeLimitMs - state.roundRemainingMs);
        return {
          ...state,
          paused: false,
          roundStartedAtMs: action.nowMs - elapsedBeforePause,
          roundDeadlineMs: action.nowMs + state.roundRemainingMs,
        };
      }
      return {
        ...state,
        paused: false,
      };
    }

    case 'force-complete': {
      const isWin = action.outcome === 'win';
      const total = state.config.rounds;
      const correct = isWin ? total : Math.max(1, Math.floor(total * 0.2));
      const syntheticStats: CircuitSessionStats = {
        ...createEmptyStats(),
        score: isWin ? total * 210 : correct * 110,
        roundsPlayed: total,
        correctCount: correct,
        wrongCount: total - correct,
        multiLayerCorrect: isWin ? Math.max(4, total - 2) : 1,
        multiLayerTotal: Math.max(4, total - 2),
        streak: isWin ? total : 0,
        bestStreak: isWin ? total : 1,
        solveTimesMs: isWin ? [2400, 2700, 2200] : [7600, 8400],
      };
      const forcedLevel = isWin ? RELAY_ADAPTIVE_LEVELS.length - 1 : 0;
      const forcedStep = getRelayAdaptiveLevel(forcedLevel);
      const forcedConfig =
        state.difficulty === 'adaptive'
          ? {
              ...state.config,
              roundTimeMs: forcedStep.roundTimeMs,
              challengeRating: forcedStep.challengeRating,
            }
          : state.config;
      return {
        ...state,
        phase: 'results',
        paused: false,
        tutorialOpen: false,
        config: forcedConfig,
        staircase:
          state.difficulty === 'adaptive'
            ? createInitialRelayStaircase(forcedLevel)
            : state.staircase,
        lastFeedback: null,
        stats: syntheticStats,
        forced: true,
        forcedNormalized: isWin ? 0.96 : 0.16,
      };
    }

    case 'persist-started':
      return {
        ...state,
        persistState: 'started',
        lastError: null,
      };

    case 'persist-succeeded':
      return {
        ...state,
        persistState: 'succeeded',
        persistedXp: action.xp,
        persistedCoins: action.coins,
        lastError: null,
      };

    case 'persist-failed':
      return {
        ...state,
        persistState: 'failed',
        persistedXp: action.xp,
        persistedCoins: 0,
        lastError: action.error,
      };

    default:
      return assertExhaustive(action, `${GAME_ID}:relayForgeReducer`);
  }
}
