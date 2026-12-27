export { default } from './screen';
export type { MathEquationBuilderScreenProps } from './screen';

export { gameDefinition } from './game-definition';

export { GAME_ID } from './types';
export type {
  MathEquationBuilderAction,
  MathEquationBuilderDifficultyParams,
  MathEquationBuilderGameState,
  MathEquationBuilderPhase,
  MathEquationBuilderRawResult,
  MathEquationBuilderStats,
  EquationToken,
  Operator,
  QaForceStatePatch,
} from './types';
export { createInitialMathEquationBuilderState } from './types';

export {
  ADAPTIVE_PARAMS,
  MATH_EQUATION_BUILDER_DIFFICULTY_PARAMS,
  mathEquationBuilderParamsForLevel,
  mathEquationBuilderParamsFromProfile,
  nextAdaptiveParams,
  resolveMathEquationBuilderDifficulty,
  sessionChallengeRating,
} from './difficulty';
export type { GeneratePuzzleInput, GeneratedPuzzle } from './generator';
export {
  MAX_PUZZLE_ATTEMPTS,
  applyOperator,
  canSolve,
  evaluateAllResults,
  generatePuzzle,
} from './generator';
export { findSolutionTokens } from './evaluator';
export {
  evaluateEquationTokens,
  insertGroupParens,
  isValidEquationStructure,
} from './reducer';
export {
  accuracyOf,
  avgTimeBonus,
  clamp01,
  mathEquationBuilderPerformanceNormalizer,
  normalizeMathEquationBuilderResult,
  partialCreditScore,
  perfectSessionScore,
  puzzleScore,
} from './scoring';
export type {
  BuildRawResultInput,
  BuildSessionRecordInput,
  PersistOutcome,
  SessionPersistence,
} from './session';
export {
  buildMathEquationBuilderRawResult,
  buildSessionRecord,
  dbSessionPersister,
  persistMathEquationBuilderSession,
  seedToNumber,
} from './session';
export {
  createMathEquationBuilderQaForceStateHooks,
  createMathEquationBuilderTutorialLifecycle,
} from './hooks';
export { SCORING_VERSION, versionToNumber } from './versions';
