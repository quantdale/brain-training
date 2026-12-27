import type { ParsedBackup } from './deserialize';
import type { ForwardCompatibilityReport } from './forward-compat';
import type { ImportMode } from './types';

export interface ImportCounters {
  mode: ImportMode;
  sessionsAdded: number;
  sessionsSkipped: number;
  ratingHistoryAdded: number;
  ledgerAdded: number;
  xpAwardsAdded: number;
  favoritesAdded: number;
  domainRatingsUpdated: number;
  tutorialsUpdated: number;
  workoutsUpdated: number;
  questDefinitionsUpdated: number;
  questProgressUpdated: number;
  achievementDefinitionsUpdated: number;
  achievementUnlocksUpdated: number;
  profileMerged: boolean;
  warnings: string[];
}

export function emptyCounters(mode: ImportMode): ImportCounters {
  return {
    mode,
    sessionsAdded: 0,
    sessionsSkipped: 0,
    ratingHistoryAdded: 0,
    ledgerAdded: 0,
    xpAwardsAdded: 0,
    favoritesAdded: 0,
    domainRatingsUpdated: 0,
    tutorialsUpdated: 0,
    workoutsUpdated: 0,
    questDefinitionsUpdated: 0,
    questProgressUpdated: 0,
    achievementDefinitionsUpdated: 0,
    achievementUnlocksUpdated: 0,
    profileMerged: false,
    warnings: [],
  };
}

export interface BackupMeta {
  format: string;
  version: number;
  createdAt: number;
  appVersion?: string;
  schemaVersion: number;
  counts: {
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
  };
}

export interface ImportResult extends ImportCounters {
  totalWritten: number;
  lossy?: LossyImportRecord;
}

export interface LossyImportRecord {
  count: number;
  summary: string;
  paths: string[];
}

export type StreakInventoryKind = 'freeze' | 'shield' | 'recovery';

export interface StreakInventoryConflict {
  kind: StreakInventoryKind;
  deviceCount: number;
  backupCount: number;
  mergedCount: number;
  reducesDeviceCount: boolean;
  reducesBackupCount: boolean;
  conservativeDueToCoverage: boolean;
}

export interface ImportPreview {
  valid: boolean;
  mode: ImportMode;
  meta: BackupMeta;
  error?: {
    kind: 'malformed' | 'unsupported-version' | 'checksum' | 'data-validation';
    message: string;
    details?: unknown;
  };
  counters: ImportCounters;
  forwardCompatibility?: ForwardCompatibilityReport;
  streakInventoryConflicts?: StreakInventoryConflict[];
  notes: string[];
  parsed?: ParsedBackup;
}
