/**
 * Deterministic round generation for the Deduction Table game.
 *
 * Generates genuine Einstein-style cross-attribute deduction puzzles with
 * proven deduction depth >= 2:
 *   1. Pick `entityCount` entities and `attributeCount` attributes, slicing
 *      each attribute's domain to `entityCount` active values (true bijection).
 *   2. Pick a target question (entity + targetAttr) and a distinct bridge
 *      attribute (when attributeCount >= 2).
 *   3. Seed a cross-attribute bridge clue linking `bridgeAttr` to `targetAttr`
 *      for the target entity ("The one with <bridge> has <target>").
 *   4. Prove the bridge attribute's assignment for the target entity using
 *      non-giveaway single-attribute or cross-attribute clues, NEVER bypassing
 *      the cross-attribute bridge on `targetAttr`.
 *   5. Verify via the independent solver (`isUniquelySolvable` and
 *      `requiresCrossAttributeDeduction`) that the puzzle has a unique answer,
 *      no lone-giveaway clue, and strictly requires cross-attribute deduction.
 */
import type { Rng } from "@/sdk";

import {
  answerSet,
  isCrossAttributeClue,
  isUniquelySolvable,
  requiresCrossAttributeDeduction,
} from "./solver";
import type {
  AttributeDef,
  Clue,
  LogicDeductionDifficultyParams,
  LogicDeductionRound,
  Question,
} from "./types";

/** Upper bound on outer re-draw attempts before accepting the last candidate. */
export const MAX_GENERATION_ATTEMPTS = 200;

/** Attribute value pools (each has >= 5 distinct values so entityCount <= 5 works). */
const ATTRIBUTE_POOL: readonly AttributeDef[] = [
  {
    id: "color",
    label: "color",
    ordered: false,
    values: ["red", "blue", "green", "yellow", "purple"],
  },
  {
    id: "shape",
    label: "shape",
    ordered: false,
    values: ["circle", "square", "triangle", "star", "heart"],
  },
  {
    id: "drink",
    label: "drink",
    ordered: false,
    values: ["tea", "juice", "water", "coffee", "milk"],
  },
  {
    id: "size",
    label: "size",
    ordered: true,
    order: ["tiny", "small", "medium", "large", "huge"],
    values: ["tiny", "small", "medium", "large", "huge"],
  },
  {
    id: "speed",
    label: "speed",
    ordered: true,
    order: ["slow", "steady", "quick", "fast", "swift"],
    values: ["slow", "steady", "quick", "fast", "swift"],
  },
];

export interface GenerateRoundInput {
  readonly rng: Rng;
  /** 0-based round index; part of the fork salts. */
  readonly roundIndex: number;
  readonly params: LogicDeductionDifficultyParams;
  /** Previous round, or null for round 0. */
  readonly prevRound: LogicDeductionRound | null;
}

function entityLabel(i: number): string {
  return String.fromCharCode(65 + i); // A, B, C, ...
}

function orderIndex(attr: AttributeDef, value: string): number {
  if (attr.order !== undefined) {
    const i = attr.order.indexOf(value);
    return i < 0 ? Number.POSITIVE_INFINITY : i;
  }
  return attr.values.indexOf(value);
}

function sliceActiveAttributes(
  rng: Rng,
  entityCount: number,
  attributeCount: number,
): AttributeDef[] {
  const picked = rng.shuffle(ATTRIBUTE_POOL.slice()).slice(0, attributeCount);
  return picked.map((attr) => {
    if (attr.ordered && attr.order !== undefined) {
      const selectedSet = new Set(
        rng.shuffle(attr.values.slice()).slice(0, entityCount),
      );
      const activeOrder = attr.order.filter((v) => selectedSet.has(v));
      return {
        ...attr,
        values: activeOrder,
        order: activeOrder,
      };
    }
    const activeValues = rng.shuffle(attr.values.slice()).slice(0, entityCount);
    return {
      ...attr,
      values: activeValues,
    };
  });
}

function buildAssignment(
  rng: Rng,
  entities: readonly string[],
  attributes: readonly AttributeDef[],
): Record<string, Record<string, string>> {
  const assignment: Record<string, Record<string, string>> = {};
  for (const e of entities) {
    assignment[e] = {};
  }
  for (const attr of attributes) {
    const perm = rng.shuffle(attr.values.slice());
    entities.forEach((e, i) => {
      assignment[e][attr.id] = perm[i];
    });
  }
  return assignment;
}

function deriveCandidates(
  rng: Rng,
  entities: readonly string[],
  attributes: readonly AttributeDef[],
  assignment: Record<string, Record<string, string>>,
): Clue[] {
  const clues: Clue[] = [];
  for (const attr of attributes) {
    for (const e of entities) {
      const v = assignment[e][attr.id];
      clues.push({
        text: `${e}'s ${attr.label} is ${v}`,
        kind: "equality",
        entity: e,
        attribute: attr.id,
        value: v,
      });
      for (const other of attr.values) {
        if (other !== v) {
          clues.push({
            text: `${e}'s ${attr.label} is not ${other}`,
            kind: "exclusion",
            entity: e,
            attribute: attr.id,
            value: other,
          });
        }
      }
      if (attr.ordered) {
        for (const e2 of entities) {
          if (e2 === e) continue;
          const v2 = assignment[e2][attr.id];
          if (orderIndex(attr, v) > orderIndex(attr, v2)) {
            clues.push({
              text: `${e}'s ${attr.label} is greater than ${e2}'s ${attr.label}`,
              kind: "inequality",
              entity: e,
              attribute: attr.id,
              value: e2,
              relation: ">",
            });
          } else if (orderIndex(attr, v) < orderIndex(attr, v2)) {
            clues.push({
              text: `${e}'s ${attr.label} is less than ${e2}'s ${attr.label}`,
              kind: "inequality",
              entity: e,
              attribute: attr.id,
              value: e2,
              relation: "<",
            });
          }
        }
      }
    }
  }

  // Cross-attribute Einstein clues linking pairs of distinct attributes.
  for (let i = 0; i < attributes.length; i += 1) {
    for (let j = i + 1; j < attributes.length; j += 1) {
      const a1 = attributes[i];
      const a2 = attributes[j];
      for (const e of entities) {
        const v1 = assignment[e][a1.id];
        const v2 = assignment[e][a2.id];
        clues.push({
          text: `The one with ${a1.label} ${v1} has ${a2.label} ${v2}`,
          kind: "cross-match",
          entity: "",
          attribute: a1.id,
          value: v1,
          otherAttribute: a2.id,
          otherValue: v2,
        });
        for (const otherV2 of a2.values) {
          if (otherV2 !== v2) {
            clues.push({
              text: `The one with ${a1.label} ${v1} does not have ${a2.label} ${otherV2}`,
              kind: "cross-exclude",
              entity: "",
              attribute: a1.id,
              value: v1,
              otherAttribute: a2.id,
              otherValue: otherV2,
            });
          }
        }
      }
    }
  }

  return rng.shuffle(clues);
}

function roundWith(
  entities: readonly string[],
  attributes: readonly AttributeDef[],
  clues: Clue[],
  question: Question,
  answer: string,
): LogicDeductionRound {
  return {
    entities,
    attributes,
    clues,
    question,
    answer,
    options: [],
    correctIndex: -1,
    entityCount: entities.length,
    clueCount: clues.length,
  };
}

function isNearDuplicate(
  a: LogicDeductionRound,
  b: LogicDeductionRound | null,
): boolean {
  if (b === null) return false;
  if (a.entities.join(",") !== b.entities.join(",")) return false;
  return (
    a.question.entity === b.question.entity &&
    a.question.attribute === b.question.attribute
  );
}

function aloneDeterminesAskedCell(
  entities: readonly string[],
  attributes: readonly AttributeDef[],
  candidate: Clue,
  question: Question,
): boolean {
  const probe = roundWith(entities, attributes, [candidate], question, "");
  return answerSet(probe, question).size <= 1;
}

function buildRound(
  rng: Rng,
  _roundIndex: number,
  params: LogicDeductionDifficultyParams,
): LogicDeductionRound | null {
  const entities = Array.from({ length: params.entityCount }, (_, i) =>
    entityLabel(i),
  );
  const attributes = sliceActiveAttributes(
    rng,
    params.entityCount,
    params.attributeCount,
  );
  const assignment = buildAssignment(rng, entities, attributes);

  const targetEntity = rng.pick(entities);
  const targetAttr = rng.pick(attributes);
  const answer = assignment[targetEntity][targetAttr.id];
  const question: Question = {
    entity: targetEntity,
    attribute: targetAttr.id,
    text: `What is ${targetEntity}'s ${targetAttr.label}?`,
  };

  const candidates = deriveCandidates(rng, entities, attributes, assignment);
  const safeCandidates = candidates.filter(
    (cand) => !aloneDeterminesAskedCell(entities, attributes, cand, question),
  );
  const cap = Math.max(2, params.clueCount);

  const chosen: Clue[] = [];
  const used = new Set<Clue>();

  // When >= 2 attributes are present (all standard difficulties), seed a genuine
  // cross-attribute Einstein bridge linking a bridge attribute to targetAttr.
  const otherAttrs = attributes.filter((a) => a.id !== targetAttr.id);
  const needCross = otherAttrs.length > 0;

  if (needCross) {
    const bridgeAttr = rng.pick(otherAttrs);
    const bridgeVal = assignment[targetEntity][bridgeAttr.id];
    // Find the cross-match clue linking (bridgeAttr = bridgeVal) <-> (targetAttr = answer).
    const bridgeClue = safeCandidates.find(
      (c) =>
        c.kind === "cross-match" &&
        ((c.attribute === bridgeAttr.id &&
          c.value === bridgeVal &&
          c.otherAttribute === targetAttr.id &&
          c.otherValue === answer) ||
          (c.attribute === targetAttr.id &&
            c.value === answer &&
            c.otherAttribute === bridgeAttr.id &&
            c.otherValue === bridgeVal)),
    );
    if (bridgeClue === undefined) {
      return null;
    }
    chosen.push(bridgeClue);
    used.add(bridgeClue);

    // Determine targetEntity's bridgeAttr value using clues on bridgeAttr (never
    // bypassing via direct targetAttr clues).
    const bridgeQuestion: Question = {
      entity: targetEntity,
      attribute: bridgeAttr.id,
      text: "",
    };
    const bridgePool = safeCandidates.filter(
      (c) => !used.has(c) && !isCrossAttributeClue(c) && c.attribute === bridgeAttr.id,
    );

    // Prefer indirect bridge deductions (exclusions / inequalities / other-entity
    // equalities) before falling back to direct equality on bridgeAttr.
    const indirectBridge = bridgePool.filter(
      (c) => !(c.kind === "equality" && c.entity === targetEntity),
    );
    const directBridge = bridgePool.filter(
      (c) => c.kind === "equality" && c.entity === targetEntity,
    );

    let bridgeSize = answerSet(
      roundWith(entities, attributes, chosen, bridgeQuestion, bridgeVal),
      bridgeQuestion,
    ).size;

    const addFromPool = (pool: readonly Clue[]): void => {
      while (chosen.length < cap && bridgeSize > 1) {
        let best: Clue | null = null;
        let bestSize = bridgeSize;
        for (const cand of pool) {
          if (used.has(cand)) continue;
          const size = answerSet(
            roundWith(entities, attributes, [...chosen, cand], bridgeQuestion, bridgeVal),
            bridgeQuestion,
          ).size;
          if (size < bestSize) {
            best = cand;
            bestSize = size;
            if (size === 1) break;
          }
        }
        if (best === null) break;
        chosen.push(best);
        used.add(best);
        bridgeSize = bestSize;
      }
    };

    // First try indirect clues (depth >= 3 when combined with cross-match); if
    // budget is tight, allow direct bridge equality (depth === 2: entity -> bridge -> target).
    if (cap >= 4) {
      addFromPool(indirectBridge);
    }
    if (bridgeSize > 1) {
      addFromPool(directBridge);
    }
  } else {
    // Fallback for synthetic 1-attribute unit tests.
    let currentSize = Infinity;
    while (chosen.length < cap && currentSize > 1) {
      let best: Clue | null = null;
      let bestSize = currentSize;
      for (const cand of safeCandidates) {
        if (used.has(cand)) continue;
        const size = answerSet(
          roundWith(entities, attributes, [...chosen, cand], question, answer),
          question,
        ).size;
        if (size < bestSize) {
          best = cand;
          bestSize = size;
          if (size === 1) break;
        }
      }
      if (best === null) break;
      chosen.push(best);
      used.add(best);
      currentSize = bestSize;
    }
  }

  const baseProbe = roundWith(entities, attributes, chosen, question, answer);
  if (!isUniquelySolvable(baseProbe)) {
    return null;
  }
  if (needCross && !requiresCrossAttributeDeduction(baseProbe)) {
    return null;
  }

  // Pad toward `clueCount` with safe clues that do NOT bypass the cross-attribute bridge.
  for (const cand of safeCandidates) {
    if (chosen.length >= cap) {
      break;
    }
    if (used.has(cand)) continue;
    // Never add a single-attribute clue on targetAttr that collapses the non-cross proof.
    if (needCross && !isCrossAttributeClue(cand) && cand.attribute === targetAttr.id) {
      const nonCrossWithCand = roundWith(
        entities,
        attributes,
        [...chosen.filter((c) => !isCrossAttributeClue(c)), cand],
        question,
        answer,
      );
      if (answerSet(nonCrossWithCand, question).size <= 1) {
        continue;
      }
    }
    chosen.push(cand);
    used.add(cand);
  }

  const finalClues = rng.shuffle(chosen);
  const options = rng.shuffle(targetAttr.values.slice());
  const correctIndex = options.indexOf(answer);
  const round: LogicDeductionRound = {
    entities,
    attributes,
    clues: finalClues,
    question,
    answer,
    options,
    correctIndex,
    entityCount: entities.length,
    clueCount: finalClues.length,
  };

  if (needCross && !requiresCrossAttributeDeduction(round)) {
    return null;
  }
  return round;
}

/** Generate one validated, uniquely-solvable round (bounded retries). */
export function generateRound(input: GenerateRoundInput): LogicDeductionRound {
  const { rng, roundIndex, params, prevRound } = input;
  let last: LogicDeductionRound | null = null;
  for (let attempt = 0; attempt < MAX_GENERATION_ATTEMPTS; attempt += 1) {
    const fork = rng.fork(`round:${roundIndex}:attempt:${attempt}`);
    const round = buildRound(fork, roundIndex, params);
    if (round === null) {
      continue;
    }
    last = round;
    if (validateGeneratedRound(round) && !isNearDuplicate(round, prevRound)) {
      return round;
    }
  }
  if (last === null) {
    throw new Error(
      `logic-deduction-table: generation produced no round after ${MAX_GENERATION_ATTEMPTS} attempts`,
    );
  }
  return last;
}

/** Independent validation: the round is uniquely solvable per the solver. */
export function validateGeneratedRound(round: LogicDeductionRound): boolean {
  if (round.options.length === 0 || round.correctIndex < 0) {
    return false;
  }
  if (round.options[round.correctIndex] !== round.answer) {
    return false;
  }
  if (!round.options.includes(round.answer)) {
    return false;
  }
  return isUniquelySolvable(round);
}
