import type { Profile, GameSessionRecord, LedgerEntry , DomainRating, RatingHistoryEntry } from '@/db';

export const BACKUP_FORMAT_VERSION = 1;

export const BACKUP_ENGINE_VERSION = 4;

export const BACKUP_FORMAT = 'brain-training-backup';

export interface BackupProfile {
  id: string;
  displayName: string;
  settings: Record<string, unknown>;
  createdAt: number;
  updatedAt: number;
}

export interface BackupGameSession {
  id: string;
  gameId: string;
  gameVersion: number;
  generatorVersion: number;
  scoringVersion: number;
  seed: number;
  difficulty: unknown;
  rawResult: unknown;
  normalizedResult: number;
  xp: number;
  startedAt: number;
  completedAt: number;
  completedLocalDate?: string;
  durationMs: number;
}

export interface BackupDomainRating {
  domain: string;
  rating: number;
  sessions: number;
  updatedAt: number;
}

export interface BackupRatingHistory {
  sessionId: string;
  domain: string;
  delta: number;
  ratingAfter: number;
  createdAt: number;
}

export interface BackupLedgerEntry {
  amount: number;
  reason: string;
  sessionId: string | null;
  createdAt: number;
  operationId: string | null;
}

export interface BackupFavorite {
  gameId: string;
  createdAt: number;
}

export interface BackupXpAward {
  amount: number;
  reason: string;
  source: string;
  createdAt: number;
}

export interface BackupTutorialState {
  gameId: string;
  completed: boolean;
  replayRequested: boolean;
  version: string | null;
  updatedAt: number;
}

export interface BackupWorkoutInstance {
  date: string;
  gameIds: string[];
  status: string;
  currentIndex: number;
  rerollAttempt: number;
  seedVersion: number;
  createdAt: number;
  updatedAt: number;
  skippedIndices?: number[];
  metadata?: Record<string, unknown> | null;
}

export interface BackupQuestDefinition {
  id: string;
  kind: string;
  title: string;
  description: string;
  criteria: unknown;
  rewardXp: number;
  rewardCurrency: number;
  version: number;
}

export interface BackupQuestProgress {
  questId: string;
  period: string;
  progress: number;
  completedAt: number | null;
  claimedAt: number | null;
}

export interface BackupAchievementDefinition {
  id: string;
  title: string;
  description: string;
  criteria: unknown;
  rewardXp: number;
  rewardCurrency: number;
  version: number;
}

export interface BackupAchievementUnlock {
  achievementId: string;
  unlockedAt: number;
  claimedAt: number | null;
}

export interface BackupData {
  schemaVersion: number;
  profile: BackupProfile | null;
  gameSessions: BackupGameSession[];
  domainRatings: BackupDomainRating[];
  ratingHistory: BackupRatingHistory[];
  currencyLedger: BackupLedgerEntry[];
  gameFavorites: BackupFavorite[];
  xpAwards: BackupXpAward[];
  tutorialState: BackupTutorialState[];
  workoutInstances: BackupWorkoutInstance[];
  questDefinitions: BackupQuestDefinition[];
  questProgress: BackupQuestProgress[];
  achievementDefinitions: BackupAchievementDefinition[];
  achievementUnlocks: BackupAchievementUnlock[];
}

export interface BackupSectionCounts {
  gameSessions: number;
  domainRatings: number;
  ratingHistory: number;
  currencyLedger: number;
  gameFavorites: number;
  xpAwards: number;
  tutorialState: number;
  workoutInstances: number;
  questDefinitions: number;
  questProgress: number;
  achievementDefinitions: number;
  achievementUnlocks: number;
  hasProfile: boolean;
}

export interface BackupManifest {
  generatedBy: string;
  sections: BackupSectionCounts;
  totalRecords: number;
}

export interface BackupEnvelope {
  format: typeof BACKUP_FORMAT;
  version: number;
  createdAt: number;
  appVersion?: string;
  schemaVersion: number;
  engineVersion?: number;
  manifest?: BackupManifest;
  checksum: string;
  checksumAlgorithm: string;
  data: BackupData;
}

export class BackupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupError';
  }
}

export class MalformedBackupError extends BackupError {
  readonly cause?: unknown;
  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = 'MalformedBackupError';
    this.cause = cause;
  }
}

export class UnsupportedVersionError extends BackupError {
  readonly backupVersion: number;
  readonly supportedVersion: number;
  constructor(backupVersion: number, supportedVersion: number) {
    super(
      `Backup format version ${backupVersion} is newer than the supported version ${supportedVersion}. ` +
        `Update the app before restoring this backup.`,
    );
    this.name = 'UnsupportedVersionError';
    this.backupVersion = backupVersion;
    this.supportedVersion = supportedVersion;
  }
}

export class ChecksumMismatchError extends BackupError {
  readonly expected: string;
  readonly actual: string;
  constructor(expected: string, actual: string) {
    super('Backup checksum mismatch — the file is corrupt or tampered with.');
    this.name = 'ChecksumMismatchError';
    this.expected = expected;
    this.actual = actual;
  }
}

export class BackupDataValidationError extends BackupError {
  readonly issues: readonly string[];
  constructor(issues: readonly string[]) {
    super(`Backup data failed validation: ${issues.join('; ')}`);
    this.name = 'BackupDataValidationError';
    this.issues = issues;
  }
}

export type ImportMode = 'merge' | 'replace';

export type { Profile, GameSessionRecord, LedgerEntry, DomainRating, RatingHistoryEntry };
