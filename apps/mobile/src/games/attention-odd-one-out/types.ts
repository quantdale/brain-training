/**
 * Odd One Out game — shared types.
 *
 * Mechanic: a grid of similar items where exactly ONE differs from the
 * majority (shape/orientation/color — the deviation is defined only by the
 * majority, there is NO specified target, unlike Visual Search). The player
 * taps the odd item before the display window expires. Wrong taps deduct
 * points; a passed round awards a base plus a first-try bonus. Rounds
 * escalate within a session (subtler deviation, shorter window) via a step
 * index (see difficulty.ts).
 *
 * The game is a pure state machine over `OddOneOutGameState` (see reducer.ts);
 * this module owns the vocabulary the reducer, the UI, and the persistence
 * layer all consume.
 */
import type {
  DiagnosticMetadata,
  DifficultyLevel,
  DifficultyProfile,
  GameRawResult,
  GeneratorInfo,
} from '@/sdk';

/** Stable game id (must match game.json). Never rename once shipped. */
export const GAME_ID = 'attention-odd-one-out';

/**
 * Game-defined difficulty tuning; recorded in the resolved difficulty profile.
 * Escalation is linear in a `step` index: subtlety rises and the window
 * shrinks by a fixed amount per step, both clamped to the declared bounds.
 */
export interface OddOneOutDifficultyParams {
  /** Total items in the grid (9 → 3×3, 16 → 4×4). Constant per session. */
  readonly gridSize: number;
  /** Number of rounds in a session. */
  readonly rounds: number;
  /** Subtlety of the step-0 deviation (0 = easiest … 3 = hardest). */
  readonly minSubtlety: number;
  /** Highest subtlety the session may reach. */
  readonly maxSubtlety: number;
  /** Shortest allowed display window in ms. */
  readonly minWindowMs: number;
  /** Window of the step-0 round in ms. */
  readonly maxWindowMs: number;
  /** Window shrink per escalation step in ms. */
  readonly windowStepMs: number;
}

export type OddOneOutPhase = 'intro' | 'playing' | 'roundResult' | 'results';

/**
 * Supported geometric outer shapes for procedural SVG anomaly tiles.
 */
export type AnomalyShape =
  | 'circle'
  | 'square'
  | 'triangle'
  | 'diamond'
  | 'hexagon'
  | 'pentagon'
  | 'shield'
  | 'arrow';

/**
 * Fill pattern / hatching modes rendered with crisp SVG geometry.
 */
export type AnomalyFillStyle =
  | 'solid'
  | 'outline'
  | 'striped-h'
  | 'striped-d'
  | 'half-left'
  | 'checkered';

/**
 * Inner geometric feature rendered inside the tile's primary shape.
 */
export type AnomalyInnerGeometry = 'none' | 'dot' | 'ring' | 'cross' | 'bar' | 'star-dot';

/**
 * Directional notch/cutout on one side of the primary shape.
 */
export type AnomalyNotchSide = 'none' | 'top' | 'right' | 'bottom' | 'left';

/**
 * CVD-safe Atelier palette identifiers (never red-green, never color-only).
 * `'ink'` resolves to the active theme's primary ink color.
 */
export type AnomalyPalette = 'ink' | 'cobalt' | 'amber' | 'plum' | 'teal';

/**
 * Complete procedural SVG specification for one rendered tile.
 */
export interface AnomalyGlyphSpec {
  readonly shape: AnomalyShape;
  readonly fillStyle: AnomalyFillStyle;
  readonly innerGeometry: AnomalyInnerGeometry;
  readonly dotCount: 0 | 1 | 2 | 3;
  readonly notchSide: AnomalyNotchSide;
  readonly rotation: number;
  readonly palette: AnomalyPalette;
}

/** Structural anomaly category (never color-only). */
export type DeviationKind = 'shape' | 'fill' | 'inner' | 'dots' | 'notch' | 'orientation';

/**
 * One board's deviation: a procedural SVG description for the majority items
 * plus the single odd item. Majority and odd ALWAYS share the same CVD-safe
 * palette and differ on exactly one structural geometric dimension.
 */
export interface DeviationSpec {
  /** Structural anomaly category; recorded for diagnostics. */
  readonly kind: DeviationKind;
  /** Stable variant id (e.g. `shape-circle-square-solid`); near-duplicate key. */
  readonly key: string;
  /** Majority item's procedural SVG spec. */
  readonly majority: AnomalyGlyphSpec;
  /** Odd item's procedural SVG spec. */
  readonly odd: AnomalyGlyphSpec;
}

/** A generated board: exactly one odd item at `oddIndex`, everything else identical. */
export interface OddOneOutBoard {
  readonly oddIndex: number;
  readonly deviation: DeviationSpec;
}

/** Accumulated session statistics (all player-facing raw numbers). */
export interface OddOneOutStats {
  readonly score: number;
  /** Boards presented (passed + timed out). */
  readonly roundsPlayed: number;
  /** Boards solved within the window. */
  readonly roundsPassed: number;
  /** Passed rounds that were solved on the first tap (no wrong tap). */
  readonly firstTryCorrect: number;
  readonly wrongTaps: number;
  readonly timeouts: number;
  readonly bestStreak: number;
  readonly streak: number;
  /**
   * Sum over passed rounds of `solveMs / windowMs` (each clamped to [0, 1]).
   * Average-ratio form stays meaningful when the window varies per round
   * (adaptive mode); see scoring.ts.
   */
  readonly solveRatioSum: number;
}

export const INITIAL_STATS: Readonly<OddOneOutStats> = Object.freeze({
  score: 0,
  roundsPlayed: 0,
  roundsPassed: 0,
  firstTryCorrect: 0,
  wrongTaps: 0,
  timeouts: 0,
  bestStreak: 0,
  streak: 0,
  solveRatioSum: 0,
});

/**
 * Raw result persisted with every completed session. Everything needed to
 * reconstruct the exact session is present: seed, versions, difficulty, and
 * generator details (see `generatorInfo` / `diagnosticMetadata`).
 */
export interface OddOneOutRawResult extends GameRawResult {
  readonly score: number;
  readonly totalRounds: number;
  readonly roundsPlayed: number;
  readonly roundsPassed: number;
  readonly firstTryCorrect: number;
  readonly wrongTaps: number;
  readonly timeouts: number;
  /** roundsPassed / roundsPlayed (0 when nothing played). */
  readonly accuracy: number;
  /** firstTryCorrect / roundsPlayed. */
  readonly firstTryRate: number;
  /** Mean solve-ratio over passed rounds (0 when none passed). */
  readonly avgSolveRatio: number;
  readonly bestStreak: number;
  /** Effective params of the final round (full progression is replayable). */
  readonly gridSize: number;
  readonly subtlety: number;
  readonly windowMs: number;
  readonly challengeRating: number;
  readonly difficulty: DifficultyLevel;
  readonly seed: string;
  readonly gameVersion: string;
  /** Null only for non-procedural games; Odd One Out always ships a generator. */
  readonly generatorVersion: string | null;
  readonly scoringVersion: string;
  /** True when the session was ended by a dev-only QA force hook. */
  readonly forced: boolean;
  readonly generatorInfo: GeneratorInfo;
  readonly diagnosticMetadata: DiagnosticMetadata;
}

/**
 * QA force-state patch keys supported by the Odd One Out game. Applied only
 * in the `intro` phase; unknown keys are ignored. Dev-only (see hooks.ts).
 */
export interface QaForceStatePatch extends Readonly<Record<string, unknown>> {
  /** Seed for the next session (QA reproducibility). */
  readonly seed?: string | number;
  /** Difficulty for the next session. */
  readonly difficulty?: DifficultyLevel;
}

/** Identity of the displayed board/phase; queued callbacks keep their original stamp. */
export interface OddOneOutInputStamp {
  readonly sessionId: string | null;
  readonly roundIndex: number;
  readonly inputEpoch: number;
  readonly phase: OddOneOutPhase;
}

export type OddOneOutAction =
  | { type: 'select-difficulty'; level: DifficultyLevel }
  | {
      type: 'start-session';
      seed: string;
      sessionId: string;
      /** Wall-clock session start (ms epoch) — recorded for diagnostics. */
      startedAtMs: number;
      /** Monotonic clock value; the round deadline is derived from it. */
      nowMs: number;
    }
  /** Countdown display refresh against the round's absolute deadline. */
  | { type: 'tick'; nowMs: number; stamp: OddOneOutInputStamp }
  /** A tile was tapped; `nowMs` (monotonic) sizes the solve ratio. */
  | { type: 'tap-tile'; index: number; nowMs: number; stamp: OddOneOutInputStamp }
  /** The display window expired for the current round. */
  | { type: 'round-timeout'; nowMs: number; stamp: OddOneOutInputStamp }
  /** Advance after a round result; `nowMs` seeds the next round's deadline. */
  | { type: 'next-round'; nowMs: number; stamp: OddOneOutInputStamp }
  /** Pause freezes the precise remainder at the monotonic action time. */
  | { type: 'pause'; nowMs: number }
  /** Resume restarts the window from `nowMs` + stored remaining. */
  | { type: 'resume'; nowMs: number }
  | { type: 'tutorial-open' }
  | { type: 'tutorial-close' }
  | {
      type: 'session-finalized';
      xp: number;
      normalized: number;
      activeDurationMs: number;
      pausedDurationMs: number;
      completedAtMs: number;
    }
  | { type: 'persistence-started' }
  | { type: 'persistence-succeeded' }
  | { type: 'persistence-failed'; message: string }
  | {
      type: 'completion-outcome-received';
      xp: number;
      currency: number;
      deltas: readonly { domain: string; delta: number; ratingAfter: number }[];
    }
  | { type: 'qa/force-win' }
  | { type: 'qa/force-lose' }
  | { type: 'qa/force-state'; patch: QaForceStatePatch };

/** Complete game state; the screen renders this and dispatches actions. */
export interface OddOneOutGameState {
  phase: OddOneOutPhase;
  /** Changes at a new session or pause, invalidating previously rendered input. */
  inputEpoch: number;
  /** True while the SDK lifecycle is paused (window frozen, board obscured). */
  paused: boolean;
  /** Selected difficulty (preselected 'normal' in the intro). */
  difficulty: DifficultyLevel | null;
  /** Resolved difficulty profile for the active session. */
  profile: DifficultyProfile | null;
  /** QA-injected seed for the next session; null = random per session. */
  seedOverride: string | null;
  /** Canonical seed of the active session. */
  seed: string;
  sessionId: string | null;
  startedAtMs: number | null;
  completedAtMs: number | null;
  activeDurationMs: number;
  pausedDurationMs: number;
  /** 0-based index of the current round. */
  roundIndex: number;
  /** Current round's board; null before the first session start. */
  board: OddOneOutBoard | null;
  /** Previous round's board (near-duplicate avoidance + diagnostics). */
  prevBoard: OddOneOutBoard | null;
  /** Escalation step of the current round (see difficulty.ts). */
  step: number;
  /** Effective params of the current round (mirrored for the UI). */
  gridSize: number;
  subtlety: number;
  windowMs: number;
  /** Monotonic deadline of the current round (pause/resume-safe). */
  deadlineMs: number;
  /** Monotonic start of the current round (sizes the solve ratio). */
  roundStartedAtMs: number;
  /** Displayed countdown; also the pause/resume remainder. */
  remainingMs: number;
  /** Wrong taps in the current round (first-try bonus eligibility). */
  roundWrongTaps: number;
  /** Most recently wrong-tapped index, highlighted as an error; null when none. */
  lastWrongIndex: number | null;
  roundOutcome: 'passed' | 'timeout' | null;
  stats: OddOneOutStats;
  forced: boolean;
  xp: number;
  normalized: number | null;
  persistState: 'idle' | 'started' | 'succeeded' | 'failed';
  /** Persistence failure detail (shown on the results screen). */
  lastError: string | null;
  /** Authoritative XP from the rating pipeline (null until persistence succeeds). */
  authoritativeXp: number | null;
  /** Authoritative currency from the rating pipeline (null until persistence succeeds). */
  authoritativeCurrency: number | null;
  /** Authoritative rating deltas with resulting ratings (empty until persistence succeeds). */
  authoritativeDeltas: readonly { domain: string; delta: number; ratingAfter: number }[];
  tutorialOpen: boolean;
}

export function createInitialOddOneOutState(): OddOneOutGameState {
  return {
    phase: 'intro',
    inputEpoch: 0,
    paused: false,
    difficulty: 'normal',
    profile: null,
    seedOverride: null,
    seed: '',
    sessionId: null,
    startedAtMs: null,
    completedAtMs: null,
    activeDurationMs: 0,
    pausedDurationMs: 0,
    roundIndex: 0,
    board: null,
    prevBoard: null,
    step: 0,
    gridSize: 0,
    subtlety: 0,
    windowMs: 0,
    deadlineMs: 0,
    roundStartedAtMs: 0,
    remainingMs: 0,
    roundWrongTaps: 0,
    lastWrongIndex: null,
    roundOutcome: null,
    stats: { ...INITIAL_STATS },
    forced: false,
    xp: 0,
    normalized: null,
    persistState: 'idle',
    lastError: null,
    authoritativeXp: null,
    authoritativeCurrency: null,
    authoritativeDeltas: [],
    tutorialOpen: false,
  };
}

export function inputStamp(state: OddOneOutGameState): OddOneOutInputStamp {
  return {
    sessionId: state.sessionId,
    roundIndex: state.roundIndex,
    inputEpoch: state.inputEpoch,
    phase: state.phase,
  };
}

export function isCurrentInput(state: OddOneOutGameState, stamp: OddOneOutInputStamp): boolean {
  return stamp != null && stamp.sessionId === state.sessionId &&
    stamp.roundIndex === state.roundIndex &&
    stamp.inputEpoch === state.inputEpoch &&
    stamp.phase === state.phase;
}
