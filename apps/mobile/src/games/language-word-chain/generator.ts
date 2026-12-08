/**
 * Deterministic round (chain puzzle) generation for Word Chain.
 *
 * A session's seed is recorded with its result, so the session is reproducible
 * from `(RNG_ALGORITHM_VERSION, gameVersion, seed, difficulty, per-chain
 * outcomes)` per the SDK generator rule. Every random draw comes from a
 * per-round RNG fork (chain pick, blank selection, and option arrangement use
 * separate salts, so changing one never reshuffles the others).
 *
 * Uniqueness guarantee: the curated chain already satisfies the lexical rule
 * (each next word starts with the previous last letter). For every blank we
 * offer exactly one word that starts with the required letter — the chain's
 * own word — plus distractors drawn only from words that do NOT start with
 * that letter. Therefore exactly one option is a valid link and there is no
 * ambiguous "also-correct" distractor (see `validateGeneratedRound`).
 *
 * Near-duplicate avoidance: consecutive chains that share the same chain id
 * are confusable, so a candidate is re-drawn with an incremented attempt salt
 * until it passes (or the bounded budget is exhausted).
 */
import type { Rng } from "@/sdk";

import type { ChainItem, Tier } from "./content-validation";
import type {
  ChainStep,
  WordChainDifficultyParams,
  WordChainRound,
} from "./types";

/** Upper bound on re-draw attempts before the last candidate is accepted. */
export const MAX_GENERATION_ATTEMPTS = 12;

function lastLetter(word: string): string {
  return word[word.length - 1];
}

/** Filter a pack's chains down to the given tiers (stable pack order). */
export function filterByTiers(
  chains: readonly ChainItem[],
  tiers: readonly Tier[],
): ChainItem[] {
  const allowed = new Set(tiers);
  return chains.filter((chain) => allowed.has(chain.tier));
}

/** Filter a pack's chains to those whose length is within [min, max]. */
export function filterByLength(
  chains: readonly ChainItem[],
  min: number,
  max: number,
): ChainItem[] {
  return chains.filter(
    (chain) => chain.words.length >= min && chain.words.length <= max,
  );
}

/** True when round `a` is confusable with round `b` (same chain id). */
export function isNearDuplicateRound(
  a: WordChainRound,
  b: WordChainRound | null,
): boolean {
  if (b === null) {
    return false;
  }
  return a.chainId === b.chainId;
}

export interface GenerateRoundInput {
  readonly rng: Rng;
  /** 0-based round index; part of the fork salts. */
  readonly roundIndex: number;
  /** Eligible chains for this round (difficulty tier + length selection). */
  readonly pool: readonly ChainItem[];
  /** Words used only as distractors (disjoint from every chain word). */
  readonly decoyPool: readonly string[];
  /** Optional extra distractor vocabulary (e.g. all pack chain words) for same-initial bridge distractors. */
  readonly extraDistractorPool?: readonly string[];
  /** Resolved difficulty tuning (blank count + options per step). */
  readonly params: WordChainDifficultyParams;
  /** Chain ids already used this session (never reused). */
  readonly usedChainIds: ReadonlySet<string>;
  /** Previous round's selection, or null for round 0. */
  readonly previousRound: WordChainRound | null;
}

/**
 * Enumerate all ascending non-adjacent subsets of `{1..length-2}` of size `k`.
 * Every position `p` in such a subset has revealed neighbors `p - 1` and
 * `p + 1`, guaranteeing a real bidirectional bridge constraint.
 */
function nonAdjacentInteriorSubsets(length: number, k: number): number[][] {
  const results: number[][] = [];
  const maxPos = length - 2;
  const current: number[] = [];
  const dfs = (start: number) => {
    if (current.length === k) {
      results.push([...current]);
      return;
    }
    for (let p = start; p <= maxPos; p += 1) {
      current.push(p);
      dfs(p + 2);
      current.pop();
    }
  };
  dfs(1);
  return results;
}

/**
 * Build the answer options for one interior bridge blank (AT-02 fix):
 * distractors ALSO start with `requiredFirstLetter` but FAIL the outgoing
 * chain bridge (`lastLetter(d) !== requiredLastLetter`), so scanning first
 * letters can never solve the round.
 */
function buildOptions(
  fork: Rng,
  correctWord: string,
  requiredFirstLetter: string,
  requiredLastLetter: string,
  chainWords: ReadonlySet<string>,
  candidatePool: readonly string[],
  optionsPerStep: number,
): { options: string[]; correctIndex: number } {
  const needed = Math.max(0, optionsPerStep - 1);
  const shuffled = fork.shuffle(candidatePool);

  // Primary: same requiredFirstLetter, fails outgoing bridge (wrong last letter).
  const sameInitial: string[] = [];
  const seen = new Set<string>([correctWord]);
  for (const word of shuffled) {
    if (
      word.length > 0 &&
      !seen.has(word) &&
      !chainWords.has(word) &&
      word[0] === requiredFirstLetter &&
      lastLetter(word) !== requiredLastLetter
    ) {
      seen.add(word);
      sameInitial.push(word);
      if (sameInitial.length >= needed) break;
    }
  }

  // Fallback only for tiny synthetic test fixtures lacking enough same-initial words:
  // pick words failing the outgoing bridge (never valid bridge answers).
  if (sameInitial.length < needed) {
    for (const word of shuffled) {
      if (
        word.length > 0 &&
        !seen.has(word) &&
        !chainWords.has(word) &&
        !(word[0] === requiredFirstLetter && lastLetter(word) === requiredLastLetter)
      ) {
        seen.add(word);
        sameInitial.push(word);
        if (sameInitial.length >= needed) break;
      }
    }
  }

  const options = fork.shuffle([correctWord, ...sameInitial]);
  return { options, correctIndex: options.indexOf(correctWord) };
}

function drawCandidate(
  rng: Rng,
  roundIndex: number,
  attempt: number,
  pool: readonly ChainItem[],
  decoyPool: readonly string[],
  extraDistractorPool: readonly string[] | undefined,
  params: WordChainDifficultyParams,
  usedChainIds: ReadonlySet<string>,
  previousRound: WordChainRound | null,
  allowNearDuplicate = false,
): WordChainRound {
  const fork = rng.fork(`round:${roundIndex}:attempt:${attempt}`);
  const eligible = pool.filter((chain) => !usedChainIds.has(chain.id));
  // Pool exhaustion fallback: deterministic reuse rather than a stuck round.
  const source = eligible.length > 0 ? eligible : pool;
  const chain = fork.pick(source);

  if (
    !allowNearDuplicate &&
    previousRound !== null &&
    previousRound.chainId === chain.id
  ) {
    // Near-duplicate: signal the caller to re-draw with the next attempt.
    throw new NearDuplicateError();
  }

  const length = chain.words.length;
  // Non-adjacent interior blanks: max count is floor((length - 1) / 2),
  // e.g. 1 for length 4, 2 for length 5 or 6. Every blank has a revealed
  // word immediately before and immediately after it.
  const maxInteriorBlanks = Math.max(1, Math.floor((length - 1) / 2));
  const maxBlanks = Math.max(1, Math.min(params.maxBlanks, maxInteriorBlanks));
  const minBlanks = Math.min(params.minBlanks, maxBlanks);
  const blankCount = fork.nextIntRange(minBlanks, maxBlanks + 1);

  const subsets = nonAdjacentInteriorSubsets(length, blankCount);
  const blankPositions = fork.pick(subsets);
  const blankSet = new Set(blankPositions);

  const fixed: boolean[] = chain.words.map((_, i) => !blankSet.has(i));
  const chainWordSet = new Set(chain.words);
  const poolWords = extraDistractorPool ?? pool.flatMap((c) => c.words);
  const candidatePool = [...decoyPool, ...poolWords];

  const steps: ChainStep[] = blankPositions.map((position) => {
    const requiredFirstLetter = lastLetter(chain.words[position - 1]);
    const requiredLastLetter = chain.words[position + 1][0];
    const correctWord = chain.words[position];
    const { options, correctIndex } = buildOptions(
      fork.fork(`step:${position}`),
      correctWord,
      requiredFirstLetter,
      requiredLastLetter,
      chainWordSet,
      candidatePool,
      params.optionsPerStep,
    );
    return {
      position,
      requiredFirstLetter,
      requiredLastLetter,
      options,
      correctIndex,
      correctWord,
    };
  });

  return {
    chainId: chain.id,
    tier: chain.tier,
    words: chain.words,
    fixed: Object.freeze(fixed),
    blankCount,
    steps: Object.freeze(steps),
  };
}

/** Internal signal used to retry on a near-duplicate chain pick. */
class NearDuplicateError extends Error {}

/** Deterministically select one round; same seed → same round. */
export function generateRound(input: GenerateRoundInput): WordChainRound {
  const {
    rng,
    roundIndex,
    pool,
    decoyPool,
    extraDistractorPool,
    params,
    usedChainIds,
    previousRound,
  } = input;
  for (let attempt = 0; attempt < MAX_GENERATION_ATTEMPTS; attempt += 1) {
    try {
      return drawCandidate(
        rng,
        roundIndex,
        attempt,
        pool,
        decoyPool,
        extraDistractorPool,
        params,
        usedChainIds,
        previousRound,
      );
    } catch (error) {
      if (error instanceof NearDuplicateError) {
        continue;
      }
      throw error;
    }
  }
  // Extremely unlikely fallback: deterministically accept a near-duplicate
  // (same fork salt as the last failed attempt, but the duplicate check is
  // suppressed so a degenerate single-chain pool can never crash generation).
  return drawCandidate(
    rng,
    roundIndex,
    MAX_GENERATION_ATTEMPTS - 1,
    pool,
    decoyPool,
    extraDistractorPool,
    params,
    usedChainIds,
    previousRound,
    true,
  );
}

/**
 * Validate a generated round: every step is a non-adjacent interior bridge
 * position (`1 <= position <= words.length - 2` with revealed right neighbor),
 * exactly one option satisfies BOTH `requiredFirstLetter` and
 * `requiredLastLetter`, and the fixed mask matches the step positions.
 */
export function validateGeneratedRound(round: WordChainRound): boolean {
  if (round.steps.length === 0 || round.blankCount !== round.steps.length) {
    return false;
  }
  const blankSet = new Set(round.steps.map((step) => step.position));
  for (let i = 0; i < round.words.length; i += 1) {
    if (round.fixed[i] === blankSet.has(i)) {
      return false;
    }
  }
  for (const step of round.steps) {
    if (step.position < 1 || step.position >= round.words.length - 1) {
      return false;
    }
    if (!round.fixed[step.position + 1]) {
      return false;
    }
    if (
      lastLetter(round.words[step.position - 1]) !== step.requiredFirstLetter
    ) {
      return false;
    }
    if (round.words[step.position + 1][0] !== step.requiredLastLetter) {
      return false;
    }
    if (step.correctWord !== round.words[step.position]) {
      return false;
    }
    if (!step.options.includes(step.correctWord)) {
      return false;
    }
    let validCount = 0;
    for (const option of step.options) {
      if (
        option[0] === step.requiredFirstLetter &&
        lastLetter(option) === step.requiredLastLetter
      ) {
        validCount += 1;
      }
    }
    // Exactly one valid bidirectional bridge link → unambiguous unique solution.
    if (validCount !== 1) {
      return false;
    }
    if (step.options[step.correctIndex] !== step.correctWord) {
      return false;
    }
  }
  return true;
}
