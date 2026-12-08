/**
 * Dry-run preview of an import. Validates the backup first (so the preview
 * reports rejection reasons), then computes exactly what a real import would
 * do WITHOUT mutating the database: the full `applyData` runs inside a real
 * transaction that is deliberately aborted, so the returned counters are
 * precise and the database is guaranteed untouched.
 */

import { LOCAL_PROFILE_ID, type AppDatabase } from '@/db';
import { plural } from '@/analytics/format';
import { echoId, parseAndValidateBackup } from './deserialize';
import { analyzeStreakInventoryMerge, applyData } from './apply';
import {
  emptyCounters,
  type BackupMeta,
  type ImportPreview,
  type StreakInventoryConflict,
} from './report';
import { detectUnrecognizedContent } from './forward-compat';
import type { ImportMode } from './types';

function parseProfileSettingsJson(text: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Malformed local settings JSON cannot contribute to conflict analysis.
  }
  return {};
}

function formatStreakInventoryConflict(conflict: StreakInventoryConflict): string {
  if (conflict.conservativeDueToCoverage) {
    if (conflict.reducesDeviceCount) {
      return (
        `${conflict.kind}: device ${conflict.deviceCount} → ${conflict.mergedCount} ` +
        `(backup has ${conflict.backupCount}; conservatively reduced by ${conflict.deviceCount - conflict.mergedCount})`
      );
    }
    return (
      `${conflict.kind}: device ${conflict.deviceCount} vs backup ${conflict.backupCount} → ${conflict.mergedCount} ` +
      `(backup count conservatively reduced by ${conflict.backupCount - conflict.mergedCount})`
    );
  }
  return (
    `${conflict.kind}: device ${conflict.deviceCount} vs backup ${conflict.backupCount} → ${conflict.mergedCount} ` +
    `(higher count kept; counts are not summed)`
  );
}

class PreviewRollback extends Error {
  constructor() {
    super('preview-rollback');
    this.name = 'PreviewRollback';
  }
}

function buildMeta(parsed: ReturnType<typeof parseAndValidateBackup>): BackupMeta {
  const { data, envelope } = parsed;
  return {
    format: envelope.format,
    version: envelope.version,
    createdAt: envelope.createdAt,
    ...(envelope.appVersion ? { appVersion: envelope.appVersion } : {}),
    schemaVersion: envelope.schemaVersion,
    counts: {
      gameSessions: data.gameSessions.length,
      domainRatings: data.domainRatings.length,
      ratingHistory: data.ratingHistory.length,
      currencyLedger: data.currencyLedger.length,
      gameFavorites: data.gameFavorites.length,
      xpAwards: data.xpAwards.length,
      tutorialState: data.tutorialState.length,
      workoutInstances: data.workoutInstances.length,
      questDefinitions: data.questDefinitions.length,
      questProgress: data.questProgress.length,
      achievementDefinitions: data.achievementDefinitions.length,
      achievementUnlocks: data.achievementUnlocks.length,
      hasProfile: data.profile !== null,
    },
  };
}

/**
 * Validate and preview an import from backup text. Never mutates. Returns a
 * structured report: `valid: false` with an `error` when the backup is
 * rejected, otherwise `valid: true` with the would-be counters and notes.
 */
export async function previewImport(
  db: AppDatabase,
  text: string,
  mode: ImportMode,
): Promise<ImportPreview> {
  let parsed;
  try {
    parsed = parseAndValidateBackup(text);
  } catch (error) {
    if (error instanceof SyntaxError || (error as Error).name === 'MalformedBackupError') {
      return reject(mode, 'malformed', (error as Error).message, error);
    }
    const name = (error as Error).name;
    if (name === 'UnsupportedVersionError') {
      return reject(mode, 'unsupported-version', (error as Error).message, error);
    }
    if (name === 'ChecksumMismatchError') {
      return reject(mode, 'checksum', (error as Error).message, error);
    }
    if (name === 'BackupDataValidationError') {
      return reject(
        mode,
        'data-validation',
        (error as Error).message,
        (error as { issues?: unknown }).issues,
      );
    }
    return reject(mode, 'malformed', (error as Error).message, error);
  }

  const meta = buildMeta(parsed);
  const c = emptyCounters(mode);
  const notes: string[] = [];

  // Run the real apply inside a transaction that we intentionally abort so the
  // database is left completely untouched while we capture exact counters.
  // Replace uses transactional schema DDL too, so a preview never commits
  // changes to the data or its guards.
  let existingProfile: { displayName: string; settings: Record<string, unknown> } | null = null;
  try {
    await db.readFencedTransaction(async (txn) => {
      if (parsed.data.profile) {
        const row = await txn.get<{ display_name: string; settings_json: string }>(
          'SELECT display_name, settings_json FROM profile WHERE id = ?',
          [LOCAL_PROFILE_ID],
        );
        if (row) {
          existingProfile = {
            displayName: row.display_name,
            settings: parseProfileSettingsJson(row.settings_json),
          };
        }
      }
      await applyData(txn, parsed.data, mode, c);
      throw new PreviewRollback();
    });
  } catch (error) {
    if (!(error instanceof PreviewRollback)) {
      // A genuine failure during the dry-run (should not happen for valid data);
      // surface it as a validation error rather than crashing the preview.
      return reject(mode, 'data-validation', `Preview failed: ${(error as Error).message}`, error);
    }
  }

  let streakInventoryConflicts: StreakInventoryConflict[] | undefined;
  if (mode === 'replace') {
    notes.push(
      `Replace will overwrite ALL local data with the backup (${plural(meta.counts.gameSessions, 'session')}, ` +
        `${meta.counts.currencyLedger} ledger entries, ${meta.counts.questProgress} quest-progress rows, etc.). ` +
        `This is destructive and cannot be undone except by restoring another backup.`,
    );
  } else {
    notes.push(
      'Merge adds missing sessions and history and reconciles conflicts (sessions by id, economy by natural key, ' +
        'ratings/progress by best/latest). Conflicting profile settings and streak item counts may be overwritten or conservatively reduced.',
    );
  }

  if (parsed.data.profile && meta.counts.hasProfile && existingProfile) {
    const targetProfile: { displayName: string; settings: Record<string, unknown> } = existingProfile;
    if (targetProfile.displayName && parsed.data.profile.displayName !== targetProfile.displayName) {
      notes.push(
        `Profile name differs: device ${echoId(targetProfile.displayName || '(none)')} vs backup ${echoId(parsed.data.profile.displayName)}. ` +
          // R1 residual: an empty backup name keeps the device name (apply.ts
          // resolves `displayName || existing`), so qualify the merge claim.
          `Merge keeps the backup name when it is non-empty (otherwise the device name is kept); replace overwrites it.`,
      );
    }
    if (mode === 'merge') {
      const conflicts = analyzeStreakInventoryMerge(
        targetProfile.settings,
        parsed.data.profile.settings,
      );
      if (conflicts.length > 0) {
        streakInventoryConflicts = conflicts;
        const conservative = conflicts.some((item) => item.conservativeDueToCoverage);
        const prefix = conservative
          ? 'Streak inventory conflict (conservative reduction because streak protection dates are present): '
          : 'Streak inventory conflict: ';
        notes.push(`${prefix}${conflicts.map(formatStreakInventoryConflict).join('; ')}.`);
      }
    }
  }

  // 070 — forward compatibility. Detected against the RAW envelope
  // (`parsed.raw`), never against the validated `data`: the validated shape has
  // already discarded every section this build does not understand, so
  // inspecting it would report "nothing unrecognized" for precisely the
  // backups where the answer is "everything unknown". Detected after the
  // dry-run succeeds, so a backup this build cannot read at all still reports
  // its own typed rejection rather than a lossy warning layered on top. The
  // preview stays `valid: true`: the user may be moving to a new device
  // deliberately, so this is a decision they get to make, not a gate.
  const forwardCompatibility = detectUnrecognizedContent(parsed.raw);
  if (forwardCompatibility.lossy) {
    notes.push(forwardCompatibility.summary);
  }

  return {
    valid: true,
    mode,
    meta,
    counters: c,
    notes,
    parsed,
    forwardCompatibility,
    ...(streakInventoryConflicts ? { streakInventoryConflicts } : {}),
  };
}

function reject(
  mode: ImportMode,
  kind: 'malformed' | 'unsupported-version' | 'checksum' | 'data-validation',
  message: string,
  details?: unknown,
): ImportPreview {
  return {
    valid: false,
    // Preserve the caller's requested mode so the UI can keep showing what the
    // user was about to do, even when the backup was rejected.
    mode,
    meta: {
      format: '',
      version: 0,
      createdAt: 0,
      schemaVersion: 0,
      counts: {
        gameSessions: 0,
        domainRatings: 0,
        ratingHistory: 0,
        currencyLedger: 0,
        gameFavorites: 0,
        xpAwards: 0,
        tutorialState: 0,
        workoutInstances: 0,
        questDefinitions: 0,
        questProgress: 0,
        achievementDefinitions: 0,
        achievementUnlocks: 0,
        hasProfile: false,
      },
    },
    error: { kind, message, details },
    // Counters carry the REQUESTED mode, not a hardcoded merge: a rejected
    // replace preview must not claim merge semantics anywhere in its report.
    counters: emptyCounters(mode),
    notes: [`Import rejected: ${message}`],
  };
}
