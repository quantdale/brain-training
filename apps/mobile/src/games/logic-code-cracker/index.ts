export { default } from './screen';
export type { CodeCrackerScreenProps } from './screen';

export { gameDefinition } from './game-definition';

export { GAME_ID } from './types';
export type {
  CodeCrackerAction,
  CodeCrackerDifficultyParams,
  CodeCrackerGameState,
  CodeCrackerPhase,
  CodeCrackerRawResult,
  CodeCrackerStats,
  GuessEntry,
  GuessFeedback,
  QaForceStatePatch,
} from './types';
export { createInitialCodeCrackerState } from './types';

export {
  ADAPTIVE_PARAMS,
  CODE_CRACKER_DIFFICULTY_PARAMS,
  codeCrackerParamsForLevel,
  codeCrackerParamsFromProfile,
  nextCodeLength,
  resolveCodeCrackerDifficulty,
  sessionChallengeRating,
} from './difficulty';
export type { GenerateCodeInput } from './generator';
export {
  MAX_CODE_ATTEMPTS,
  MIN_CODE_HAMMING_DISTANCE,
  generateSecretCode,
  computeFeedback,
  bruteForceFeedback,
  codeDistance,
  isNearDuplicate,
} from './generator';
export {
  accuracyOf,
  clamp01,
  efficiency,
  codeCrackerPerformanceNormalizer,
  normalizeCodeCrackerResult,
  perfectSessionScore,
  roundScore,
} from './scoring';
export type {
  BuildRawResultInput,
  BuildSessionRecordInput,
  PersistOutcome,
  SessionPersistence,
} from './session';
export {
  buildCodeCrackerRawResult,
  buildSessionRecord,
  dbSessionPersister,
  persistCodeCrackerSession,
  seedToNumber,
} from './session';
export { createCodeCrackerQaForceStateHooks, createCodeCrackerTutorialLifecycle } from './hooks';
export { SCORING_VERSION, versionToNumber } from './versions';
