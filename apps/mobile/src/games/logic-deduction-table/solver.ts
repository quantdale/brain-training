/**
 * Independent solver + uniqueness prover for the Deduction Table game.
 *
 * Supports both single-attribute clues (equality, exclusion, inequality) and
 * cross-attribute Einstein clues (cross-match, cross-exclude) via MRV
 * backtracking over per-attribute bijective permutations.
 *
 * The generator calls `isUniquelySolvable` and `requiresCrossAttributeDeduction`
 * to PROVE every shipped round has a unique answer and genuine deduction depth >= 2.
 */
import type {
  AttributeDef,
  Clue,
  LogicDeductionRound,
  Question,
} from "./types";

/** Index of an entity label within the round's entity list. */
function entityIndex(
  round: { entities: readonly string[] },
  entity: string,
): number {
  const i = round.entities.indexOf(entity);
  if (i < 0) {
    throw new Error(`solver: unknown entity "${entity}"`);
  }
  return i;
}

function attributeById(round: LogicDeductionRound, id: string): AttributeDef {
  const attr = round.attributes.find((a) => a.id === id);
  if (attr === undefined) {
    throw new Error(`solver: unknown attribute "${id}"`);
  }
  return attr;
}

/** True when a clue links two different attributes (Einstein-style). */
export function isCrossAttributeClue(clue: Clue): boolean {
  return clue.kind === "cross-match" || clue.kind === "cross-exclude";
}

/** All permutations of `values` (Heap's algorithm). `n!` elements, n <= 5. */
function permutations(values: readonly string[]): string[][] {
  const result: string[][] = [];
  const a = values.slice();
  const n = a.length;
  const c = new Array<number>(n).fill(0);
  result.push(a.slice());
  let i = 0;
  while (i < n) {
    if (c[i] < i) {
      const j = i % 2 === 0 ? 0 : c[i];
      const tmp = a[i];
      a[i] = a[j];
      a[j] = tmp;
      result.push(a.slice());
      c[i] += 1;
      i = 0;
    } else {
      c[i] = 0;
      i += 1;
    }
  }
  return result;
}

/** Ordering index of a value within an ordered attribute (lower = smaller). */
function orderIndex(attr: AttributeDef, value: string): number {
  if (attr.order !== undefined) {
    const i = attr.order.indexOf(value);
    return i < 0 ? Number.POSITIVE_INFINITY : i;
  }
  return attr.values.indexOf(value);
}

/** True when permutation `perm` (entity i → value) satisfies a single-attribute `clue`. */
function clueHolds(
  clue: Clue,
  perm: readonly string[],
  attr: AttributeDef,
  entities: readonly string[],
): boolean {
  const ei = entityIndex({ entities }, clue.entity);
  const ev = perm[ei];
  switch (clue.kind) {
    case "equality":
      return ev === clue.value;
    case "exclusion":
      return ev !== clue.value;
    case "inequality": {
      if (clue.value === undefined || clue.relation === undefined) {
        return true;
      }
      const oi = entityIndex({ entities }, clue.value);
      const ov = perm[oi];
      const evIdx = orderIndex(attr, ev);
      const ovIdx = orderIndex(attr, ov);
      return clue.relation === ">" ? evIdx > ovIdx : evIdx < ovIdx;
    }
    default:
      return true;
  }
}

/** True when two attribute permutations satisfy a cross-attribute clue. */
function crossClueHolds(
  clue: Clue,
  permA: readonly string[],
  permB: readonly string[],
  entityCount: number,
): boolean {
  if (clue.value === undefined || clue.otherValue === undefined) {
    return true;
  }
  for (let ei = 0; ei < entityCount; ei += 1) {
    if (permA[ei] === clue.value) {
      return clue.kind === "cross-match"
        ? permB[ei] === clue.otherValue
        : permB[ei] !== clue.otherValue;
    }
  }
  // If `clue.value` is not assigned to any entity, cross-match fails and cross-exclude holds.
  return clue.kind === "cross-exclude";
}

/**
 * Enumerate every bijective assignment of `attr.values` to `entities` that is
 * consistent with the single-attribute clues belonging to `attr`, capped at `cap`.
 */
export function solveAttribute(
  round: LogicDeductionRound,
  attr: AttributeDef,
  cap = 2,
): string[][] {
  const cluesForAttr = round.clues.filter(
    (c) => !isCrossAttributeClue(c) && c.attribute === attr.id,
  );
  const perms = permutations(attr.values);
  const consistent: string[][] = [];
  for (const perm of perms) {
    if (cluesForAttr.every((c) => clueHolds(c, perm, attr, round.entities))) {
      consistent.push(perm);
      if (consistent.length >= cap) {
        break;
      }
    }
  }
  return consistent;
}

/**
 * Compute connected components of attributes linked by cross-attribute clues.
 * Attributes in different components are mathematically independent, so solving
 * per-component avoids exponential blowup on unrelated attributes.
 */
function attributeComponents(round: LogicDeductionRound): AttributeDef[][] {
  const adj = new Map<string, Set<string>>();
  for (const attr of round.attributes) {
    adj.set(attr.id, new Set());
  }
  for (const clue of round.clues) {
    if (!isCrossAttributeClue(clue) || clue.otherAttribute === undefined) {
      continue;
    }
    const setA = adj.get(clue.attribute);
    const setB = adj.get(clue.otherAttribute);
    if (setA === undefined || setB === undefined) {
      throw new Error(
        `solver: unknown cross-attribute reference "${clue.attribute}" / "${clue.otherAttribute}"`,
      );
    }
    setA.add(clue.otherAttribute);
    setB.add(clue.attribute);
  }

  const attrById = new Map(round.attributes.map((a) => [a.id, a]));
  const visited = new Set<string>();
  const components: AttributeDef[][] = [];

  for (const attr of round.attributes) {
    if (visited.has(attr.id)) continue;
    const comp: AttributeDef[] = [];
    const queue = [attr.id];
    visited.add(attr.id);
    while (queue.length > 0) {
      const id = queue.shift()!;
      comp.push(attrById.get(id)!);
      for (const nextId of adj.get(id)!) {
        if (!visited.has(nextId)) {
          visited.add(nextId);
          queue.push(nextId);
        }
      }
    }
    components.push(comp);
  }
  return components;
}

/**
 * Backtracking joint search over a single connected component of attributes,
 * enforcing cross-attribute clues as soon as both participating attributes are assigned.
 */
function searchComponentSolutions(
  round: LogicDeductionRound,
  component: readonly AttributeDef[],
  onSolution: (assigned: Record<string, readonly string[]>) => boolean,
): void {
  const entityCount = round.entities.length;
  const compIds = new Set(component.map((a) => a.id));
  const crossClues = round.clues.filter(
    (c) =>
      isCrossAttributeClue(c) &&
      compIds.has(c.attribute) &&
      c.otherAttribute !== undefined &&
      compIds.has(c.otherAttribute),
  );

  const domains = component.map((attr) => ({
    attr,
    perms: solveAttribute(round, attr, Number.POSITIVE_INFINITY),
  }));
  if (domains.some((d) => d.perms.length === 0)) {
    return;
  }
  domains.sort((a, b) => a.perms.length - b.perms.length);

  const orderPos = new Map<string, number>();
  domains.forEach((d, idx) => orderPos.set(d.attr.id, idx));

  const checksAtDepth: Clue[][] = domains.map(() => []);
  for (const clue of crossClues) {
    const pA = orderPos.get(clue.attribute)!;
    const pB = orderPos.get(clue.otherAttribute!)!;
    checksAtDepth[Math.max(pA, pB)].push(clue);
  }

  const assigned: Record<string, readonly string[]> = {};
  let stopped = false;

  const backtrack = (depth: number): void => {
    if (stopped) return;
    if (depth === domains.length) {
      if (onSolution(assigned)) {
        stopped = true;
      }
      return;
    }
    const { attr, perms } = domains[depth];
    const activeChecks = checksAtDepth[depth];
    for (const perm of perms) {
      assigned[attr.id] = perm;
      let ok = true;
      for (const clue of activeChecks) {
        const permA = assigned[clue.attribute];
        const permB = assigned[clue.otherAttribute!];
        if (!crossClueHolds(clue, permA, permB, entityCount)) {
          ok = false;
          break;
        }
      }
      if (ok) {
        backtrack(depth + 1);
        if (stopped) return;
      }
    }
    delete assigned[attr.id];
  };

  backtrack(0);
}

/**
 * Number of fully-consistent assignments for the whole round, capped at `cap + 1`.
 */
export function countSolutions(round: LogicDeductionRound, cap = 2): number {
  let total = 1;
  for (const comp of attributeComponents(round)) {
    let compCount = 0;
    if (comp.length === 1) {
      compCount = solveAttribute(round, comp[0], cap + 1).length;
    } else {
      searchComponentSolutions(round, comp, () => {
        compCount += 1;
        return compCount > cap;
      });
    }
    if (compCount === 0) {
      return 0;
    }
    total *= compCount;
    if (total > cap) {
      return cap + 1;
    }
  }
  return total;
}

/**
 * The set of distinct answers to `question` across ALL consistent joint
 * assignments, with sound early exit once >1 distinct answers are observed.
 */
export function answerSet(
  round: LogicDeductionRound,
  question: Question,
): Set<string> {
  const attr = attributeById(round, question.attribute);
  const ei = entityIndex(round, question.entity);
  const set = new Set<string>();

  const comp = attributeComponents(round).find((c) =>
    c.some((a) => a.id === attr.id),
  )!;

  if (comp.length === 1) {
    for (const perm of solveAttribute(round, attr, Number.POSITIVE_INFINITY)) {
      set.add(perm[ei]);
      if (set.size > 1) {
        break;
      }
    }
    return set;
  }

  searchComponentSolutions(round, comp, (assigned) => {
    set.add(assigned[attr.id][ei]);
    return set.size > 1;
  });
  return set;
}

/** True when the round has at least one consistent assignment and a unique answer to `question`. */
export function isUniquelySolvable(round: LogicDeductionRound): boolean {
  if (countSolutions(round, 1) === 0) {
    return false;
  }
  return answerSet(round, round.question).size === 1;
}

/**
 * Proves deduction depth >= 2 via cross-attribute reasoning:
 * 1. The round is uniquely solvable with all clues.
 * 2. At least one cross-attribute clue is present.
 * 3. Removing all cross-attribute clues makes the question ambiguous (>1 answers).
 * 4. No single clue alone determines the asked cell.
 */
export function requiresCrossAttributeDeduction(
  round: LogicDeductionRound,
): boolean {
  const crossClues = round.clues.filter(isCrossAttributeClue);
  if (crossClues.length === 0) {
    return false;
  }
  if (!isUniquelySolvable(round)) {
    return false;
  }
  const singleAttrOnly: LogicDeductionRound = {
    ...round,
    clues: round.clues.filter((c) => !isCrossAttributeClue(c)),
  };
  if (answerSet(singleAttrOnly, round.question).size <= 1) {
    return false;
  }
  for (const clue of round.clues) {
    if (answerSet({ ...round, clues: [clue] }, round.question).size <= 1) {
      return false;
    }
  }
  return true;
}
