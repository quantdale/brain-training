/**
 * Color Stroop game — shared types.
 *
 * The game is a pure state machine over `ColorStroopGameState` (see reducer.ts);
 * this module owns the vocabulary the reducer, the UI, and the persistence
 * layer all consume.
 */
import type {
  DiagnosticMetadata,
  DifficultyLevel,
  DifficultyProfile,
  GameRawResult,
  GeneratorInfo,
} from "@/sdk";

/** Stable game id (must match game.json). Never rename once shipped. */
export const GAME_ID = "flexibility-color-stroop";

/**
 * The four game colors. Tokens lack 4 distinct hues suitable for Stroop,
 * so these are defined here with a documented rationale.
 *
 * Design note: These are high-contrast, perceptually distinct hues that
 * work well for color-naming tasks. They avoid confusion between similar
 * shades (e.g., no light blue vs dark blue).
 */
export const STROOP_COLORS = ["red", "blue", "green", "yellow"] as const;
export type StroopColor = (typeof STROOP_COLORS)[number];

/** Color display values for rendering (hex codes). */
export const STROOP_COLOR_HEX: Readonly<Record<StroopColor, string>> = {
  red: "#E53935",
  blue: "#1E88E5",
  green: "#43A047",
  yellow: "#FDD835",
};

/**
 * Distinct geometric micro-symbols paired 1:1 with each Stroop color so
 * users with Red/Green color vision deficiency (CVD) can play 100% fairly.
 */
export const STROOP_COLOR_SYMBOL: Readonly<Record<StroopColor, string>> = {
  red: "●",
  blue: "▲",
  green: "■",
  yellow: "◆",
};

/** Non-color words used for neutral trials. */
export const NEUTRAL_WORDS = [
  "TABLE",
  "CHAIR",
  "BOOK",
  "PEN",
  "DOOR",
  "WALL",
] as const;

/** The current rule for answering. */
export type AnswerRule = "ink" | "word";

/** Game-defined difficulty tuning; recorded in the resolved difficulty profile. */
export interface ColorStroopDifficultyParams {
  /** Total number of trials in a session. */
  readonly trials: number;
  /** Fraction of trials that are incongruent (0..1). */
  readonly incongruentRatio: number;
  /**
   * Time budget for the entire session in ms.
   *
   * DEPRECATED (campaign 014): no runtime logic consumes this anymore —
   * trials pace off `stimulusMs` and session duration belongs to the shared
   * lifecycle. Kept ONLY because it is persisted in each raw result's
   * `generatorInfo`; do not build new mechanics on it.
   */
  readonly timeBudgetMs: number;
  /** Number of trials between rule flips. */
  readonly flipFrequency: number;
  /** Display duration for each trial stimulus in ms. */
  readonly stimulusMs: number;
  /** Adaptive-only: incongruent ratio lower bound. */
  readonly minIncongruentRatio?: number;
  /** Adaptive-only: incongruent ratio upper bound. */
  readonly maxIncongruentRatio?: number;
  /** Adaptive-only: stimulus window lower bound in ms (fastest/hardest). */
  readonly minStimulusMs?: number;
  /** Adaptive-only: stimulus window upper bound in ms (slowest/easiest). */
  readonly maxStimulusMs?: number;
}

export type ColorStroopPhase =
  | "intro"
  | "stimulus"
  | "feedback"
  | "flipCue"
  | "roundResult"
  | "results";

/** Accumulated session statistics. */
export interface ColorStroopStats {
  readonly score: number;
  readonly trialsPlayed: number;
  readonly correctTrials: number;
  readonly bestStreak: number;
  readonly streak: number;
  readonly postFlipCorrect: number;
  /** Sum/count of correct responses only; wrong taps and timeouts are not samples. */
  readonly correctResponseSamples: number;
  readonly totalResponseTimeMs: number;
  readonly fastestResponseMs: number;
  /** Sum of per-trial window-normalized speed bonus factors (0..1 per correct trial). */
  readonly totalTrialSpeedBonus: number;
  /** Correct congruent response samples + sum (for Stroop Interference ms). */
  readonly congruentResponseSamples: number;
  readonly congruentTotalResponseMs: number;
  /** Correct incongruent response samples + sum (for Stroop Interference ms). */
  readonly incongruentResponseSamples: number;
  readonly incongruentTotalResponseMs: number;
}

export const INITIAL_STATS: Readonly<ColorStroopStats> = Object.freeze({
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

/**
 * A single trial in the generated sequence.
 */
export interface StroopTrial {
  /** The color word displayed (e.g., "RED"). */
  readonly word: StroopColor | string;
  /** The actual ink color the word is rendered in. */
  readonly inkColor: StroopColor;
  /** The correct answer for this trial (depends on current rule). */
  readonly correctAnswer: StroopColor;
  /** The rule in effect for this trial. */
  readonly rule: AnswerRule;
  /** Whether this trial is a rule-flip cue point. */
  readonly isFlipPoint: boolean;
  /** The trial type for diagnostic purposes. */
  readonly trialType: "congruent" | "incongruent" | "neutral";
}

/**
 * Raw result persisted with every completed session.
 */
export interface ColorStroopRawResult extends GameRawResult {
  readonly score: number;
  readonly totalTrials: number;
  readonly trialsPlayed: number;
  readonly correctTrials: number;
  readonly accuracy: number;
  readonly bestStreak: number;
  readonly postFlipCorrect: number;
  /**
   * Number of rule-flip trials in the generated session (the postFlipCorrect
   * denominator for normalization). Optional for backward compatibility with
   * records persisted before it existed; the normalizer falls back to the
   * legacy `floor(totalTrials / 4)` estimate when absent.
   */
  readonly totalFlips?: number;
  /** Correct-response samples; absent on pre-1.6.0 all-trial metrics. */
  readonly correctResponseSamples?: number;
  /** Mean correct response time; null when no correct sample exists. */
  readonly avgResponseTimeMs: number | null;
  /** Fastest correct response; `null` when no finite sample existed. */
  readonly fastestResponseMs: number | null;
  /**
   * Mean per-trial window-relative speed bonus (0..1), graded against each
   * trial's own `stimulusMs` so Adaptive sessions are never retroactively
   * re-graded against the final window. Optional for legacy records.
   */
  readonly meanTrialSpeedBonus?: number | null;
  /** Stroop Interference (incongruentMeanMs - congruentMeanMs), or null if insufficient samples. */
  readonly stroopInterferenceMs?: number | null;
  readonly challengeRating: number;
  readonly difficulty: DifficultyLevel;
  readonly seed: string;
  readonly gameVersion: string;
  readonly generatorVersion: string | null;
  readonly scoringVersion: string;
  readonly forced: boolean;
  readonly generatorInfo: GeneratorInfo;
  readonly diagnosticMetadata: DiagnosticMetadata;
}

/**
 * QA force-state patch keys supported by the Color Stroop game.
 */
export interface QaForceStatePatch extends Readonly<Record<string, unknown>> {
  readonly seed?: string | number;
  readonly difficulty?: DifficultyLevel;
}

/** Identity of the displayed trial/phase; queued callbacks keep their original stamp. */
export interface ColorStroopInputStamp {
  readonly sessionId: string | null;
  readonly trialIndex: number;
  readonly inputEpoch: number;
  readonly phase: ColorStroopPhase;
}

/** Full active duration of the rule-change banner before the next stimulus. */
export const FLIP_CUE_MS = 1500;

export type ColorStroopAction =
  | { type: "select-difficulty"; level: DifficultyLevel }
  | {
      type: "start-session";
      seed: string;
      sessionId: string;
      startedAtMs: number;
      nowMs: number;
    }
  | { type: "submit-answer"; answer: StroopColor; nowMs: number; stamp: ColorStroopInputStamp }
  | { type: "dismiss-flip-cue"; nowMs: number; stamp: ColorStroopInputStamp }
  | { type: "next-trial"; nowMs: number; stamp: ColorStroopInputStamp }
  | {
      /** Per-trial stimulus timeout: the trial counts as wrong, the session continues. */
      type: "trial-timeout";
      nowMs: number;
      stamp: ColorStroopInputStamp;
    }
  | { type: "pause"; nowMs: number }
  | { type: "resume"; nowMs: number }
  | { type: "tutorial-open" }
  | { type: "tutorial-close" }
  | {
      type: "session-finalized";
      xp: number;
      normalized: number;
      activeDurationMs: number;
      pausedDurationMs: number;
      completedAtMs: number;
    }
  | { type: "persistence-started" }
  | { type: "persistence-succeeded" }
  | { type: "persistence-failed"; message: string }
  | {
      type: "completion-outcome-received";
      xp: number;
      currency: number;
      deltas: readonly { domain: string; delta: number; ratingAfter: number }[];
    }
  | { type: "qa/force-win" }
  | { type: "qa/force-lose" }
  | { type: "qa/force-state"; patch: QaForceStatePatch };

/** Complete game state. */
export interface ColorStroopGameState {
  phase: ColorStroopPhase;
  /** Changes at a new session or pause, invalidating previously rendered input. */
  inputEpoch: number;
  paused: boolean;
  difficulty: DifficultyLevel | null;
  profile: DifficultyProfile | null;
  seedOverride: string | null;
  seed: string;
  sessionId: string | null;
  startedAtMs: number | null;
  completedAtMs: number | null;
  activeDurationMs: number;
  pausedDurationMs: number;
  /** Active-clock baseline and deadline for the stimulus or rule-change cue. */
  roundStartedAtMs: number;
  deadlineMs: number;
  remainingMs: number;
  /** 0-based index of the current trial. */
  trialIndex: number;
  /** The generated trial sequence. */
  trials: readonly StroopTrial[];
  /** Current answer rule (may flip during the session). */
  currentRule: AnswerRule;
  /** Number of trials since the last rule flip. */
  trialsSinceFlip: number;
  /** Whether we're showing a flip cue. */
  showingFlipCue: boolean;
  /** The player's answer for the current trial (null if not answered). */
  currentAnswer: StroopColor | null;
  /** Response time for the current trial in ms. */
  currentResponseTimeMs: number | null;
  /** Whether the current trial was correct. */
  currentCorrect: boolean | null;
  /** Previous trial's outcome for streak tracking. */
  previousCorrect: boolean | null;
  /** Live incongruent ratio (steps dynamically in adaptive mode). */
  currentIncongruentRatio: number;
  /** Live stimulus response window in ms (steps dynamically in adaptive mode). */
  currentStimulusMs: number;
  /** Recent trial outcomes (rolling window for adaptive difficulty stepping). */
  recentOutcomes: readonly boolean[];
  stats: ColorStroopStats;
  forced: boolean;
  xp: number;
  normalized: number | null;
  persistState: "idle" | "started" | "succeeded" | "failed";
  lastError: string | null;
  /** Authoritative XP from the rating pipeline (null until persistence succeeds). */
  authoritativeXp: number | null;
  /** Authoritative currency from the rating pipeline (null until persistence succeeds). */
  authoritativeCurrency: number | null;
  /** Authoritative rating deltas with resulting ratings (empty until persistence succeeds). */
  authoritativeDeltas: readonly {
    domain: string;
    delta: number;
    ratingAfter: number;
  }[];
  tutorialOpen: boolean;
}

export function createInitialColorStroopState(): ColorStroopGameState {
  return {
    phase: "intro",
    inputEpoch: 0,
    paused: false,
    difficulty: "normal",
    profile: null,
    seedOverride: null,
    seed: "",
    sessionId: null,
    startedAtMs: null,
    completedAtMs: null,
    activeDurationMs: 0,
    pausedDurationMs: 0,
    roundStartedAtMs: 0,
    deadlineMs: 0,
    remainingMs: 0,
    trialIndex: 0,
    trials: [],
    currentRule: "ink",
    trialsSinceFlip: 0,
    showingFlipCue: false,
    currentAnswer: null,
    currentResponseTimeMs: null,
    currentCorrect: null,
    previousCorrect: null,
    currentIncongruentRatio: 0.4,
    currentStimulusMs: 1500,
    recentOutcomes: [],
    stats: { ...INITIAL_STATS },
    forced: false,
    xp: 0,
    normalized: null,
    persistState: "idle",
    lastError: null,
    authoritativeXp: null,
    authoritativeCurrency: null,
    authoritativeDeltas: [],
    tutorialOpen: false,
  };
}

export function inputStamp(state: ColorStroopGameState): ColorStroopInputStamp {
  return {
    sessionId: state.sessionId,
    trialIndex: state.trialIndex,
    inputEpoch: state.inputEpoch,
    phase: state.phase,
  };
}

export function isCurrentInput(state: ColorStroopGameState, stamp: ColorStroopInputStamp): boolean {
  return stamp != null && stamp.sessionId === state.sessionId &&
    stamp.trialIndex === state.trialIndex &&
    stamp.inputEpoch === state.inputEpoch &&
    stamp.phase === state.phase;
}
