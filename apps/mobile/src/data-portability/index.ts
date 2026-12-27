export {
  exportLocalData,
  exportLocalDataBundle,
  readSnapshot,
  serializeBackup,
  type ExportOptions,
} from './serialize';
export {
  parseAndValidateBackup,
  MAX_BACKUP_TEXT_LENGTH,
  type ParsedBackup,
} from './deserialize';
export {
  analyzeStreakInventoryMerge,
  applyImport,
  buildDatabaseFromBackup,
  mergeProfileSettings,
} from './apply';
export { previewImport } from './preview';
export {
  isPreviousBackupName,
  previousBackupName,
  replaceWithRotation,
  sweepRotationLeftovers,
  type ReplacementHooks,
  type ReplacementStep,
  type RotationFileSystem,
} from './replacement';
export {
  detectUnrecognizedContent,
  KNOWN_DATA_SECTIONS,
  KNOWN_ENVELOPE_FIELDS,
  type ForwardCompatibilityReport,
  type UnrecognizedItem,
  type UnrecognizedKind,
} from './forward-compat';
export {
  DEFAULT_TIER_LIMITS,
  DiagnosticsBudget,
  IssueRecorder,
  type DiagnosticTier,
  type RetainedDiagnostic,
} from './diagnostics-budget';
export { wipeLocalData, countLocalData, type LocalDataCounts } from './wipe';
export {
  createMemoryTransport,
  defaultBackupName,
  BackupNameCollisionError,
  type BackupTransport,
  type WriteBackupOptions,
} from './transport';
export {
  canonicalString,
  canonicalize,
} from './canonical-json';
export { sha256Hex, computeChecksum, CHECKSUM_ALGORITHM } from './checksum';
export {
  BACKUP_FORMAT,
  BACKUP_FORMAT_VERSION,
  BackupError,
  MalformedBackupError,
  UnsupportedVersionError,
  ChecksumMismatchError,
  BackupDataValidationError,
  type BackupEnvelope,
  type BackupData,
  type BackupProfile,
  type BackupGameSession,
  type BackupDomainRating,
  type BackupRatingHistory,
  type BackupLedgerEntry,
  type BackupFavorite,
  type BackupXpAward,
  type BackupTutorialState,
  type BackupWorkoutInstance,
  type BackupQuestDefinition,
  type BackupQuestProgress,
  type BackupAchievementDefinition,
  type BackupAchievementUnlock,
  type ImportMode,
} from './types';
export {
  emptyCounters,
  type ImportCounters,
  type ImportResult,
  type ImportPreview,
  type BackupMeta,
  type StreakInventoryConflict,
  type StreakInventoryKind,
} from './report';
