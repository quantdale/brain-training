export { SDK_VERSION, RNG_ALGORITHM_VERSION } from './version';

export { createRng, normalizeSeed, canonicalSeedToNumber } from './rng';
export type { Rng } from './rng';
export { canonicalClamp01 } from './numeric';
export {
  createStaircaseState,
  stepStaircase,
  computeAdaptiveChallengeRating,
  readLastChallengeRating,
} from './adaptive';
export type {
  StaircaseRule,
  StaircaseConfig,
  ResolvedStaircaseConfig,
  StaircaseState,
  AdaptiveChallengeHistoryDb,
} from './adaptive';
export {
  recordSeenIds,
  orderUnseenFirst,
  selectUnseenFirst,
  getSeenIds,
  markSeenIds,
  hydrateSeenIds,
  configureSeenItemsStorage,
  clearSeenIds,
} from './seen-items';
export type { SeenItemsStorageAdapter } from './seen-items';
export { systemClock, createFakeClock, createMonotonicClock, Stopwatch } from './timing';
export type { Clock, FakeClock } from './timing';
export {
  SessionLifecycle,
  IllegalTransitionError,
  DuplicateSessionStartError,
  isTerminalSessionStatus,
} from './lifecycle';
export type { SessionStatus, SessionLifecycleOptions } from './lifecycle';
export { createPauseOverlaySpec } from './pause';
export type { PauseOverlaySpec } from './pause';
export { testId } from './testid';
export {
  createNoopAudioHaptics,
  noopAudioHaptics,
  liveAudioHaptics,
  getAudioHaptics,
  setLiveAudioHaptics,
  DEFAULT_AUDIO_HAPTICS_SETTINGS,
  FEEDBACK_EVENTS,
  FEEDBACK_EVENT_MAP,
  SFX_ALIASES,
} from './audio-haptics';
export type {
  AudioHapticsService,
  AudioHapticsSettings,
  HapticType,
  SfxName,
  FeedbackEvent,
} from './audio-haptics';
export {
  createTutorialLifecycle,
  createInMemoryTutorialStore,
  createWriteThroughTutorialStore,
} from './tutorial';
export type {
  TutorialLifecycle,
  TutorialState,
  TutorialStore,
  TutorialPersist,
  WriteThroughTutorialStore,
  WriteThroughTutorialStoreOptions,
} from './tutorial';

export {
  GAME_CATEGORIES,
  isGameCategory,
  defineGame,
  parseGameDefinitionJson,
  CURRENT_SDK_VERSION,
} from './types/game-definition';
export type { GameCategory, GameDefinition, GameScreenProps } from './types/game-definition';
export {
  DIFFICULTY_LEVELS,
  isDifficultyLevel,
  DEFAULT_CHALLENGE_RATINGS,
  ADAPTIVE_BASELINE,
  DIFFICULTY_LABELS,
  clampChallengeRating,
  resolveDifficulty,
} from './types/difficulty';
export type { DifficultyLevel, DifficultyProfile, DifficultyMapping } from './types/difficulty';
export { noopXpRatingHook } from './types/results';
export type {
  GameRawResult,
  PerformanceScale,
  NormalizedPerformance,
  NormalizeContext,
  PerformanceNormalizer,
  RatingDelta,
  XpRatingContext,
  XpRatingHook,
} from './types/results';
export { createDiagnosticMetadata } from './types/diagnostics';
export type { DiagnosticMetadata, GeneratorInfo } from './types/diagnostics';
export { isDevBuild, assertDevOnly, createNoopQaForceStateHooks } from './types/qa';
export type { QaForceStateHooks } from './types/qa';
export {
  PERF_SCHEMA_VERSION,
  PERF_RING_CAPACITY,
  markPerfEvent,
  startPerfMeasure,
  markGameSessionStart,
  markGameFirstInteraction,
  trackSessionPersist,
  trackProgressSnapshotLoad,
  getRecentPerfRecords,
} from './perf';
export type {
  PerfEventName,
  PerfDetail,
  PerfRecord,
  PerfMeasure,
  PerfEventContext,
} from './perf';

export { assertExhaustive } from './exhaustive';
export {
  assertGameModuleSurface,
  inspectGameModuleSurface,
  GameModuleSurfaceError,
  GAME_MODULE_SURFACE_ERROR,
  REQUIRED_MODULE_MEMBERS,
  type GameModuleSurface,
  type ValidatedScreenProps,
} from './module-surface';
