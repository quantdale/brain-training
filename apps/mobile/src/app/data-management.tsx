import { useCallback, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import { plural } from "@/analytics/format";
import { Platform, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { ScreenShell } from "@/components/screen-shell";
import { DEVICE_BACKUP_NOTE } from "@/components/shell/privacy";
import { ConfirmButton } from "@/components/settings/confirm-button";
import { useOptionalSettings } from "@/components/settings/settings-provider";
import { withAuthoritativePreferences } from "@/components/settings/profile-preferences";
import { ThemedText } from "@/components/themed-text";
import { Radii, Spacing, Typography, type ThemeColor } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { BackLink, useSafeBack } from "@/components/ui/back-link";
import {
  Button,
  Card,
  EmptyState,
  Entrance,
  HAIRLINE,
  ListRow,
  Skeleton,
  StatBlock,
  ReportRow,
  AppIcon,
  TextField,
} from "@/components/ui";
import {
  applyImport,
  countLocalData,
  defaultBackupName,
  exportLocalDataBundle,
  MAX_BACKUP_TEXT_LENGTH,
  parseAndValidateBackup,
  previewImport,
  wipeLocalData,
  type BackupTransport,
  type ImportPreview,
  type LocalDataCounts,
} from "@/data-portability";
import { getDb } from "@/db";
import { useDbData } from "@/hooks/use-db-data";
import { refreshProgression } from "@/progression";
import { invalidateProgressionFocusSync } from "@/progression/focus-sync";
import { emitWorkoutChanged } from "@/workout/events";
// INVARIANT: Import file-transport directly (not via barrel) so Node-side engine tests do not load native filesystem modules.
import {
  createFileBackupTransport,
  pickBackupFile,
  shareBackupFile,
} from "@/data-portability/file-transport";

const backupTransport: BackupTransport = createFileBackupTransport();

const EMPTY_COUNTS: LocalDataCounts = {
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
  storageBytes: 0,
};

interface PreviewSnapshot {
  text: string;
  mode: "merge" | "replace";
  revision: number;
  result: ImportPreview;
}

async function loadCounts(): Promise<LocalDataCounts> {
  return countLocalData(getDb());
}

export default function DataManagementScreen() {
  const isWeb = Platform.OS === "web";
  const theme = useTheme();
  const preferences = useOptionalSettings();
  const reconcilePreferences = preferences?.reconcilePreferences;
  const changePreferences = useCallback((mutation: () => Promise<void>) =>
    withAuthoritativePreferences(async () => {
      try {
        await mutation();
      } finally {
        // SAFETY: Reconcile preferences in finally even on partial failure, and never write missing post-wipe keys back.
        if (reconcilePreferences) {
          await reconcilePreferences(async () => (await getDb().profile.get())?.settings ?? {});
        }
      }
    }), [reconcilePreferences]);
  const [refreshKey, setRefreshKey] = useState(0);
  const goBack = useSafeBack('/profile');
  // SAFETY: Counts and backup inventory track independent load statuses so a read error never renders as empty/zero data.
  const { data: counts, status: countsStatus, retry: retryCounts } = useDbData(
    loadCounts,
    [refreshKey],
    EMPTY_COUNTS,
    { label: 'data-management/counts' },
  );
  const refresh = useCallback(() => setRefreshKey((k) => k + 1), []);
  // INVARIANT: Fallback to table counts when SQLite PRAGMA storageBytes is 0 so initialized stores are not labeled Empty.
  const hasInitializedLocalState =
    counts.hasProfile ||
    [
      counts.gameSessions,
      counts.domainRatings,
      counts.ratingHistory,
      counts.currencyLedger,
      counts.gameFavorites,
      counts.xpAwards,
      counts.tutorialState,
      counts.workoutInstances,
      counts.questDefinitions,
      counts.questProgress,
      counts.achievementDefinitions,
      counts.achievementUnlocks,
    ].some((count) => count > 0);
  const storageSummary =
    counts.storageBytes > 0
      ? `${(counts.storageBytes / 1024).toFixed(1)} KB`
      : hasInitializedLocalState
        ? "Ready"
        : "Empty";
  const [showLocalDetails, setShowLocalDetails] = useState(false);
  const [showAdvancedJson, setShowAdvancedJson] = useState(false);
  const [backupName, setBackupName] = useState("");
  const [exportText, setExportText] = useState<string | null>(null);
  const [lastExportName, setLastExportName] = useState<string | null>(null);
  const [importText, setImportText] = useState("");
  const [previewSnapshot, setPreviewSnapshot] = useState<PreviewSnapshot | null>(
    null,
  );
  const [acknowledgedPreview, setAcknowledgedPreview] = useState<PreviewSnapshot | null>(
    null,
  );
  const acknowledgedPreviewRef = useRef<PreviewSnapshot | null>(null);
  const previewRevisionRef = useRef(0);
  const restoreInFlightRef = useRef(false);
  const preview = previewSnapshot?.result ?? null;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [messageTarget, setMessageTarget] = useState<'export' | 'backups' | 'import' | 'wipe'>('export');
  const [wipeConfirm, setWipeConfirm] = useState("");
  const invalidatePreview = useCallback(() => {
    // SAFETY: Monotonic preview revision rejects stale async preview results even if text is edited and reverted.
    const revision = ++previewRevisionRef.current;
    setPreviewSnapshot(null);
    acknowledgedPreviewRef.current = null;
    setAcknowledgedPreview(null);
    return revision;
  }, []);
  const hasFocusedRef = useRef(false);
  useFocusEffect(useCallback(() => {
    // INVARIANT: Skip the initial focus refresh so a failed first mount load is not masked by a duplicate request.
    if (hasFocusedRef.current) refresh();
    else hasFocusedRef.current = true;
    // SAFETY: Revoke preview and lossy-import consent synchronously on blur.
    return () => {
      invalidatePreview();
      setMessage(null);
      setWipeConfirm("");
    };
  }, [refresh, invalidatePreview]));
  const updateImportText = useCallback(
    (text: string) => {
      invalidatePreview();
      setImportText(text);
      setMessage(null);
    },
    [invalidatePreview],
  );
  const onAcknowledgeLoss = useCallback(() => {
    if (
      busy ||
      !previewSnapshot ||
      previewSnapshot.revision !== previewRevisionRef.current ||
      previewSnapshot.text !== importText ||
      !previewSnapshot.result.valid ||
      !previewSnapshot.result.forwardCompatibility?.lossy
    ) {
      return;
    }
    const next =
      acknowledgedPreviewRef.current === previewSnapshot ? null : previewSnapshot;
    // SAFETY: Mirror consent in a ref so a captured apply callback sees withdrawals before React re-renders.
    acknowledgedPreviewRef.current = next;
    setAcknowledgedPreview(next);
  }, [busy, importText, previewSnapshot]);
  const canApplyImport = (mode: "merge" | "replace") =>
    !!previewSnapshot &&
    previewSnapshot.text === importText &&
    previewSnapshot.mode === mode &&
    preview?.mode === mode &&
    preview.valid &&
    (!preview.forwardCompatibility?.lossy ||
      acknowledgedPreview === previewSnapshot);
  const loadSavedBackups = useCallback(async () => {
    // SAFETY: Propagate listBackups failures to useDbData so a storage read error never masquerades as an empty folder.
    return backupTransport.listBackups();
  }, []);
  const {
    data: savedBackups,
    status: backupsStatus,
    retry: retryBackups,
  } = useDbData(loadSavedBackups, [refreshKey], [], {
    isEmpty: (names) => names.length === 0,
    label: 'data-management/backups',
  });

  const loadStrandedArtifacts = useCallback(async (): Promise<string[]> => {
    // SAFETY: Propagate listStrandedArtifacts failures so a read error never claims no stranded backups exist.
    if (!backupTransport.listStrandedArtifacts) return [];
    return backupTransport.listStrandedArtifacts();
  }, []);
  const {
    data: strandedArtifacts,
    status: strandedStatus,
    retry: retryStranded,
  } = useDbData(
    loadStrandedArtifacts,
    [refreshKey],
    [],
    { label: 'data-management/stranded' },
  );
  const onDeleteStranded = useCallback(
    async (name: string) => {
      if (busy) return;
      setMessageTarget('backups');
      setBusy(true);
      setMessage(null);
      try {
        await backupTransport.deleteStrandedArtifact?.(name);
        refresh();
        setMessage(
          `Removed hidden file "${name}". Its backup content is gone; export a new backup if you need one.`,
        );
      } catch (e) {
        setMessage(`Could not remove "${name}": ${(e as Error).message}`);
      } finally {
        setBusy(false);
      }
    },
    [busy, refresh],
  );

  const onExport = useCallback(async () => {
    if (busy) return;
    setMessageTarget('export');
    setBusy(true);
    setMessage(null);
    setLastExportName(null);
    setExportText(null);
    try {
      const { envelope, text } = await exportLocalDataBundle(getDb());
      const preferredName = backupName.trim() || defaultBackupName(new Date(), savedBackups);
      // SAFETY: Use saveNew so exports never overwrite existing backups, and share the committed filename.
      const name = await backupTransport.writeBackup(preferredName, text, { saveNew: true });
      setExportText(text);
      setLastExportName(name);
      refresh();
      if (isWeb) {
        let downloaded = false;
        try {
          downloaded = await shareBackupFile(name);
        } catch {
          downloaded = false;
        }
        setMessage(
          `Exported ${envelope.data.gameSessions.length} sessions and ${envelope.data.currencyLedger.length} ledger entries. ${
            downloaded
              ? `Downloaded ${name} and saved in this browser.`
              : `Saved in this browser as ${name}.`
          }`,
        );
      } else {
        setMessage(
          `Exported ${envelope.data.gameSessions.length} sessions and ${envelope.data.currencyLedger.length} ledger entries. Saved on this phone as ${name}.`,
        );
      }
    } catch (e) {
      setMessage(`Export failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }, [backupName, busy, isWeb, refresh, savedBackups]);

  const onShareBackup = useCallback(async (name: string, target: 'export' | 'backups' = 'backups') => {
    if (busy) {
      return;
    }
    setMessageTarget(target);
    setBusy(true);
    setMessage(null);
    try {
      const shared = await shareBackupFile(name);
      if (isWeb) {
        setMessage(
          shared
            ? `Downloaded backup "${name}".`
            : `Browser downloads aren't available here. Open "Advanced: JSON text" to copy "${name}".`,
        );
      } else {
        setMessage(
          shared
            ? `Backup "${name}" handed to the system share sheet.`
            : `Sharing isn't available on this device. Use your file manager to copy "${name}" out of this app's backups folder.`,
        );
      }
    } catch (e) {
      setMessage(`${isWeb ? "Download" : "Share"} failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }, [busy, isWeb]);

  const onLoadBackup = useCallback(
    async (name: string, hidden = false) => {
      if (busy) {
        return;
      }
      setMessageTarget('backups');
      setBusy(true);
      setMessage(null);
      try {
        const text = hidden
          ? await backupTransport.readStrandedArtifact?.(name)
          : await backupTransport.readBackup(name);
        if (text === undefined) throw new Error("Reading hidden backups is unavailable.");
        updateImportText(text);
        setMessage(
          `Loaded "${name}" into the import box. Preview before applying.`,
        );
      } catch (e) {
        setMessage(`Load failed: ${(e as Error).message}`);
      } finally {
        setBusy(false);
      }
    },
    [busy, updateImportText],
  );

  const onDeleteBackup = useCallback(
    async (name: string) => {
      if (busy) {
        return;
      }
      setMessageTarget('backups');
      setBusy(true);
      setMessage(null);
      try {
        await backupTransport.deleteBackup(name);
        refresh();
        setMessage(`Deleted saved backup "${name}".`);
      } catch (e) {
        setMessage(`Delete failed: ${(e as Error).message}`);
      } finally {
        setBusy(false);
      }
    },
    [busy, refresh],
  );

  const onLoadFromFile = useCallback(async () => {
    if (busy) {
      return;
    }
    setMessageTarget('import');
    setBusy(true);
    setMessage(null);
    try {
      const picked = await pickBackupFile();
      if (!picked) {
        setMessage(null);
        return;
      }
      updateImportText(picked.text);
      setMessage(
        `Loaded "${picked.name}" into the import box. Preview before applying.`,
      );
    } catch (e) {
      setMessage(`File load failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }, [busy, updateImportText]);

  const onPreview = useCallback(
    async (mode: "merge" | "replace") => {
      // SAFETY: Guard with restoreInFlightRef against concurrent or same-tick preview/import dispatches.
      if (busy || restoreInFlightRef.current) {
        return;
      }
      setMessageTarget('import');
      if (!importText.trim()) {
        setMessage("Paste a backup JSON first.");
        return;
      }
      // SAFETY: Reject oversized paste input before parsing allocates duplicate buffers.
      if (importText.length > MAX_BACKUP_TEXT_LENGTH) {
        setMessage(
          `That text is too large to preview (limit ${MAX_BACKUP_TEXT_LENGTH} characters). Load it from a file instead — large files are size-checked before reading.`,
        );
        return;
      }
      const revision = invalidatePreview();
      restoreInFlightRef.current = true;
      setBusy(true);
      setMessage(null);
      try {
        const result = await previewImport(getDb(), importText, mode);
        if (revision !== previewRevisionRef.current) return;
        setPreviewSnapshot({ text: importText, mode, revision, result });
        if (!result.valid) {
          setMessage(
            `Preview rejected (${result.error?.kind}): ${result.error?.message}`,
          );
        } else if (result.forwardCompatibility?.lossy) {
          setMessage(
            `Preview ${mode}: this backup was written by a NEWER version of the app. ` +
              `${result.forwardCompatibility.summary} ` +
              `You can cancel by clearing the backup text.`,
          );
        } else {
          setMessage(
            `Preview ${mode}: ${result.counters.sessionsAdded} sessions would be added, ${result.counters.sessionsSkipped} skipped. ${result.notes[0] ?? ""}`,
          );
        }
      } catch (e) {
        if (revision !== previewRevisionRef.current) return;
        setMessage(`Preview failed: ${(e as Error).message}`);
      } finally {
        restoreInFlightRef.current = false;
        setBusy(false);
      }
    },
    [busy, importText, invalidatePreview],
  );

  const onImport = useCallback(
    async (mode: "merge" | "replace") => {
      if (busy || restoreInFlightRef.current) {
        return;
      }
      setMessageTarget('import');
      if (!importText.trim()) {
        setMessage("Paste a backup JSON first.");
        return;
      }
      // SAFETY: Enforce MAX_BACKUP_TEXT_LENGTH at apply time as well as preview.
      if (importText.length > MAX_BACKUP_TEXT_LENGTH) {
        setMessage(
          `That text is too large to import (limit ${MAX_BACKUP_TEXT_LENGTH} characters). Load it from a file instead.`,
        );
        return;
      }
      if (
        !previewSnapshot ||
        previewSnapshot.revision !== previewRevisionRef.current ||
        previewSnapshot.text !== importText ||
        previewSnapshot.mode !== mode ||
        previewSnapshot.result.mode !== mode ||
        !previewSnapshot.result.valid
      ) {
        setMessage(`Preview this backup in ${mode} mode before importing.`);
        return;
      }
      const previewResult = previewSnapshot.result;
      if (
        previewResult.forwardCompatibility?.lossy &&
        acknowledgedPreviewRef.current !== previewSnapshot
      ) {
        setMessage("Acknowledge the listed backup data loss before importing.");
        return;
      }
      restoreInFlightRef.current = true;
      setBusy(true);
      setMessage(null);
      try {
        await changePreferences(async () => {
            const parsed =
              previewResult.parsed ?? parseAndValidateBackup(importText);
            const acknowledgedLossy = previewResult.forwardCompatibility?.lossy
              ? {
                  count: previewResult.forwardCompatibility.items.length,
                  summary: previewResult.forwardCompatibility.summary,
                  paths: previewResult.forwardCompatibility.items.map((i) => i.path),
                }
              : undefined;
            const result = await applyImport(getDb(), parsed, mode, acknowledgedLossy);
            invalidateProgressionFocusSync();
            // INVARIANT: Emit workout-changed after import so mounted consumers drop stale workout instances.
            emitWorkoutChanged();
            // INVARIANT: Re-seed profile and progression catalogs after replace import so the app remains usable without restart.
            let restoreFailed = false;
            if (mode === "replace") {
              try {
                await refreshProgression(getDb());
              } catch (error) {
                restoreFailed = true;
                console.error("[data-management] post-replace progression restore failed", error);
              }
            }
            const suffix = restoreFailed
              ? " The default quest catalog could not be restored — reopen the app to retry."
              : "";
            setMessage(
              mode === "replace"
                ? `Replace complete: current data was erased and ${result.sessionsAdded} sessions restored (${result.sessionsSkipped} skipped, ${result.ledgerAdded} ledger entries added).${suffix}`
                : `Merge complete: ${result.sessionsAdded} sessions added, ${result.sessionsSkipped} skipped, ${result.ledgerAdded} ledger entries added.`,
            );
            invalidatePreview();
            refresh();
        });
      } catch (e) {
        setMessage(`Import failed: ${(e as Error).message}`);
      } finally {
        restoreInFlightRef.current = false;
        setBusy(false);
      }
    },
    [busy, changePreferences, importText, invalidatePreview, previewSnapshot, refresh],
  );

  const onWipe = useCallback(async () => {
    if (busy) {
      return;
    }
    setMessageTarget('wipe');
    if (wipeConfirm !== "DELETE") {
      setMessage("Type DELETE to confirm wiping all local data.");
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      await changePreferences(async () => {
      await wipeLocalData(getDb());
      invalidateProgressionFocusSync();
      // INVARIANT: Emit workout-changed after wipe so mounted consumers drop deleted workout instances.
      emitWorkoutChanged();
      // INVARIANT: Re-seed singleton profile and catalogs after wipe so the app remains usable in-process.
      let restoreFailed = false;
      try {
        await refreshProgression(getDb());
      } catch (error) {
        restoreFailed = true;
        console.error("[data-management] post-wipe progression restore failed", error);
      }
      setMessage(
        restoreFailed
          ? "All local training data wiped, but the default catalog could not be restored. Reopen the app to retry."
          : "All local training data wiped. Saved backup files were kept — restore one any time.",
      );
      setExportText(null);
      setLastExportName(null);
      invalidatePreview();
      setWipeConfirm("");
      refresh();
      });
    } catch (e) {
      setMessage(`Wipe failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }, [busy, changePreferences, invalidatePreview, refresh, wipeConfirm]);

  const operationMessage = (target: typeof messageTarget) => message && messageTarget === target ? (
    <View testID="data-message" accessibilityLiveRegion="polite"
      style={[styles.operationMessage, { borderTopColor: theme.border }]}>
      <ThemedText type="bodySmall">{message}</ThemedText>
    </View>
  ) : null;

  return (
    <ScreenShell>
      <BackLink
        testID="data-management-back"
        label="Back"
        accessibilityLabel="Go back"
        onPress={goBack}
      />
      {preferences?.preferenceHydrationError ? (
        <Card testID="data-preferences-error">
          <ThemedText type="body">Preferences could not be reloaded. Preference changes are paused until reload succeeds.</ThemedText>
          <Button
            label="Reload preferences"
            testID="data-preferences-retry"
            disabled={preferences.preferenceHydrationBusy || busy}
            onPress={() => void preferences.retryPreferenceHydration()}
          />
        </Card>
      ) : null}
      <Entrance index={0}>
        <View style={styles.headerRow}>
          <View style={styles.headerText}>
            <ThemedText type="title" testID="data-management-title">
              Backups & data
            </ThemedText>
          </View>

        </View>
      </Entrance>

      {countsStatus === 'loading' ? (
        <Card testID="data-loading">
          <Skeleton height={32} />
          <Skeleton />
          <Skeleton width="60%" />
        </Card>
      ) : countsStatus === 'error' ? (
        // SAFETY: Never render zeroed fallback counts when the read failed.
        <Card testID="data-counts-error">
          <ThemedText type="body" themeColor="warningText">
            Could not read your local data.
          </ThemedText>
          <ThemedText type="caption" themeColor="textSecondary">
            These numbers could not be loaded, so they are not shown. Your data
            is untouched — retry to read it again.
          </ThemedText>
          <Button
            label="Retry"
            variant="secondary"
            size="sm"
            testID="data-counts-retry"
            accessibilityLabel="Retry reading local data counts"
            disabled={busy}
            onPress={retryCounts}
          />
        </Card>
      ) : (
        <>
          <Entrance index={1}>
            <Card variant="outlined" padding="sm" testID="data-counts-hero">
              <View style={styles.heroRow}>
                <View style={styles.heroText}>
                  <StatBlock
                    label="Local database"
                    value={storageSummary}
                    valueType="label"
                    tone="accent"
                    testID="data-storage-summary"
                  />
                </View>

              </View>
              <ThemedText
                type="caption"
                themeColor="textSecondary"
                testID="data-storage-size"
              >
                {plural(counts.gameSessions, "saved session")} · {plural(counts.gameFavorites, "favorite")}
              </ThemedText>
            </Card>
          </Entrance>

          <Button label={showLocalDetails ? "Hide local data details" : "View local data details"}
            variant="ghost" size="sm" testID="data-counts-toggle"
            accessibilityState={{ expanded: showLocalDetails }}
            onPress={() => setShowLocalDetails((shown) => !shown)} />
          {showLocalDetails ? (
          <Entrance index={2}>
            <Card testID="data-counts">
              <CardHeader title="Local data" soft="infoSoft" ink="infoText" />
              <View>
                <Count
                  label="Sessions"
                  value={counts.gameSessions}
                  testID="data-count-sessions"
                />
                <Count
                  label="Ratings"
                  value={counts.domainRatings}
                  testID="data-count-ratings"
                />
                <Count
                  label="History"
                  value={counts.ratingHistory}
                  testID="data-count-history"
                />
                <Count
                  label="Ledger"
                  value={counts.currencyLedger}
                  testID="data-count-ledger"
                />
                <Count
                  label="Favorites"
                  value={counts.gameFavorites}
                  testID="data-count-favorites"
                />
                <Count
                  label="Quests"
                  value={counts.questProgress}
                  testID="data-count-quests"
                />
                <Count
                  label="XP awards"
                  value={counts.xpAwards}
                  testID="data-count-xp"
                />
              </View>
            </Card>
          </Entrance>
          ) : null}
        </>
      )}

      <Entrance index={3}>
        <Card testID="data-export-card" style={styles.card}>
          <CardHeader title="Export Backup" soft="infoSoft" ink="infoText" />
          <ThemedText type="caption" themeColor="textSecondary">
            {isWeb
              ? "Save your full history and settings as a checked JSON file downloaded to your computer and kept in this browser. Nothing is uploaded."
              : "Save your full history and settings as a checked JSON file. Use Share to keep a copy outside this app. Nothing is uploaded by the app."}
          </ThemedText>
          <TextField
            label="Backup name"
            value={backupName}
            onChangeText={setBackupName}
            placeholder="Optional"
            hint={
              isWeb
                ? "Leave blank for an automatic name. Downloaded as JSON and saved in this browser."
                : "Leave blank for an automatic name. Saved in this app's backups folder on your phone."
            }
            onClear={() => setBackupName("")}
            testID="data-export-name"
          />
          <View style={styles.row}>
            <Button
              label="Export to JSON"
              variant="primary"
              size="md"
              fullWidth={false}
              loading={busy}
              testID="data-export-button"
              accessibilityLabel="Export backup to JSON"
              accessibilityHint={
                isWeb
                  ? "Downloads a backup JSON file and saves a copy in this browser"
                  : "Saves a backup file on this phone"
              }
              onPress={() => void onExport()}
            />
            {lastExportName && !busy ? (
              <Button
                label={isWeb ? "Download…" : "Share…"}
                variant="secondary"
                size="md"
                fullWidth={false}
                testID={`data-export-share-${lastExportName}`}
                accessibilityLabel={
                  isWeb
                    ? `Download the exported backup ${lastExportName}`
                    : `Share the exported backup ${lastExportName}`
                }
                onPress={() => void onShareBackup(lastExportName, 'export')}
              />
            ) : null}
          </View>
          {operationMessage('export')}
          {exportText && showAdvancedJson ? (
            <View style={styles.exportBox} testID="data-export-output">
              <ScrollView
                style={[styles.exportScroll, { borderColor: theme.border }]}
                testID="data-export-scroll"
              >
                <ThemedText type="code" style={styles.mono}>
                  {exportText.slice(0, 4000)}
                  {exportText.length > 4000 ? "\n… (truncated)" : ""}
                </ThemedText>
              </ScrollView>
              <ThemedText type="caption" themeColor="textSecondary">
                Full backup is {exportText.length} characters. This preview is
                truncated — {isWeb ? "download the file" : "share the file"} or
                load it from Saved Backups instead of copying by hand.
              </ThemedText>
            </View>
          ) : null}
        </Card>
      </Entrance>

      <Entrance index={4}>
        <Card testID="data-saved-backups" style={styles.card}>
          <CardHeader
            title="Saved Backups"
            soft="accentSoft"
            ink="accentText"
          />
          <ThemedText type="caption" themeColor="textSecondary">
            {isWeb
              ? "Plain JSON backups saved in this browser. They survive reloads and are NOT removed by deleting your training data below. Download a copy to keep outside this browser."
              : "Plain JSON files in this app's backups folder on your phone. They survive restarts and are NOT removed by deleting your training data below. For real safety keep a copy outside the device (Share)."}
          </ThemedText>
          {operationMessage('backups')}
          {backupsStatus === 'loading' ? (
            <View
              testID="data-saved-backups-loading"
              accessible
              accessibilityLabel="Loading your saved backups"
            >
              <Skeleton />
            </View>
          ) : backupsStatus === 'error' ? (
            <View testID="data-saved-backups-error" style={styles.rows}>
              <ThemedText type="body" themeColor="warningText">
                Could not read your saved backups.
              </ThemedText>
              <ThemedText type="caption" themeColor="textSecondary">
                This is a read failure, not an empty folder — your files may
                still be there. Retry before exporting or deleting anything.
              </ThemedText>
              <Button
                label="Retry"
                variant="secondary"
                size="sm"
                fullWidth={false}
                testID="data-saved-backups-retry"
                accessibilityLabel="Retry reading saved backups"
                disabled={busy}
                onPress={retryBackups}
              />
            </View>
          ) : backupsStatus === 'empty' ? (
            <EmptyState
              icon={<AppIcon name="save" size={22} color={theme.accent} />}
              title="No saved backups yet"
              message="Export above to create one."
              testID="data-saved-backups-empty"
            />
          ) : (
            <View style={styles.rows}>
              {savedBackups.map((name) => (
                <View
                  key={name}
                  style={[
                    styles.backupRow,
                    { borderBottomColor: theme.border },
                  ]}>
                  <View style={styles.backupName}>
                    <ListRow
                      title={name}
                      icon={<AppIcon name="save" size={18} color={theme.infoText} />}
                      tone="infoSoft"
                      showChevron={false}
                    />
                  </View>
                  <View style={styles.row}>
                    <Button
                      label="Load"
                      variant="secondary"
                      size="sm"
                      fullWidth={false}
                      testID={`data-backup-load-${name}`}
                      accessibilityLabel={`Load backup ${name} into the import box`}
                      disabled={busy}
                      onPress={() => void onLoadBackup(name)}
                    />
                    <Button
                      label={isWeb ? "Download" : "Share"}
                      variant="ghost"
                      size="sm"
                      fullWidth={false}
                      testID={`data-backup-share-${name}`}
                      accessibilityLabel={
                        isWeb
                          ? `Download saved backup ${name}`
                          : `Share saved backup ${name}`
                      }
                      disabled={busy}
                      onPress={() => void onShareBackup(name)}
                    />
                    <ConfirmButton
                      testID={`data-backup-delete-${name}`}
                      label="Delete"
                      confirmLabel="Tap to confirm"
                      accessibilityLabel={`Delete saved backup ${name}`}
                      variant="danger"
                      size="small"
                      disabled={busy}
                      onConfirm={() => void onDeleteBackup(name)}
                    />
                  </View>
                </View>
              ))}
            </View>
          )}
          {strandedStatus === 'error' ? (
            <View testID="data-stranded-error" style={styles.rows}>
              <ThemedText type="body" themeColor="warningText">
                Could not check for hidden backup files.
              </ThemedText>
              <ThemedText type="caption" themeColor="textSecondary">
                This is a read failure, not proof that none exist.
              </ThemedText>
              <Button
                label="Retry"
                variant="secondary"
                size="sm"
                fullWidth={false}
                testID="data-stranded-retry"
                accessibilityLabel="Retry checking for hidden backup files"
                disabled={busy}
                onPress={retryStranded}
              />
            </View>
          ) : strandedArtifacts.length > 0 ? (
            <View
              style={styles.rows}
              testID="data-stranded-artifacts"
              accessibilityLiveRegion="polite"
            >
              <ThemedText type="caption" themeColor="warningText">
                Hidden backup files may contain earlier history. Preview before deleting the only copy.
              </ThemedText>
              {strandedArtifacts.map((name) => (
                <View
                  key={name}
                  style={[
                    styles.backupRow,
                    { borderBottomColor: theme.border },
                  ]}>
                  <View style={styles.backupName}>
                    <ListRow
                      title={name}
                      icon={<AppIcon name="info" size={18} color={theme.warningText} />}
                      tone="warningSoft"
                      showChevron={false}
                    />
                  </View>
                  <View style={styles.row}>
                    {backupTransport.readStrandedArtifact ? (
                      <Button
                        label="Load"
                        variant="secondary"
                        size="sm"
                        fullWidth={false}
                        testID={`data-stranded-load-${name}`}
                        accessibilityLabel={`Load hidden backup file ${name} into the import box`}
                        disabled={busy}
                        onPress={() => void onLoadBackup(name, true)}
                      />
                    ) : null}
                    <ConfirmButton
                      testID={`data-stranded-delete-${name}`}
                      label="Delete"
                      confirmLabel="Tap to confirm"
                      accessibilityLabel={`Delete hidden backup file ${name}`}
                      variant="danger"
                      size="small"
                      disabled={busy}
                      onConfirm={() => void onDeleteStranded(name)}
                    />
                  </View>
                </View>
              ))}
            </View>
          ) : null}
        </Card>
      </Entrance>

      <Entrance index={5}>
        <Card testID="data-import-card" style={styles.card}>
          <CardHeader
            title="Import / Restore"
            soft="xpSoft"
            ink="xpText"
          />
          <ThemedText type="caption" themeColor="textSecondary">
            Paste a previously exported backup JSON (or load a saved backup or
            file below), then preview — previews never write data.
          </ThemedText>
          <Card variant="outlined" padding="sm" testID="data-import-modes">
            <ListRow
              title="Merge"
              subtitle="Adds missing sessions and history from the backup. Conflicting profile settings or streak item counts may be overwritten or conservatively reduced — check preview notes first."
              icon={<AppIcon name="layers" size={18} color={theme.successText} />}
              tone="successSoft"
            />
            <ListRow
              title="Replace"
              subtitle="Erases your current local data first, then restores exactly what is in the backup. Anything not in the backup is gone permanently."
              icon={<AppIcon name="retry" size={18} color={theme.dangerText} />}
              tone="dangerSoft"
            />
          </Card>
          <View style={styles.row}>
            <Button
              label="Load from file…"
              variant="secondary"
              size="sm"
              fullWidth={false}
              testID="data-import-from-file"
              accessibilityLabel="Load backup JSON from a file"
              disabled={busy}
              onPress={() => void onLoadFromFile()}
            />
            <Button
              label="Preview Merge"
              variant="secondary"
              size="sm"
              fullWidth={false}
              testID="data-preview-merge"
              accessibilityLabel="Preview merge import"
              disabled={busy || !importText.trim()}
              onPress={() => void onPreview("merge")}
            />
            <Button
              label="Preview Replace"
              variant="secondary"
              size="sm"
              fullWidth={false}
              testID="data-preview-replace"
              accessibilityLabel="Preview replace import"
              disabled={busy || !importText.trim()}
              onPress={() => void onPreview("replace")}
            />
          </View>
          {!showAdvancedJson && importText.trim().length > 0 ? (
            <ThemedText
              type="caption"
              themeColor="textSecondary"
              testID="data-import-loaded-indicator"
            >
              Backup loaded — ready to preview.
            </ThemedText>
          ) : null}
          <Button
            label={showAdvancedJson ? "Hide advanced: JSON text" : "Advanced: JSON text"}
            variant="ghost"
            size="sm"
            fullWidth={false}
            testID="data-advanced-json-toggle"
            accessibilityLabel="Advanced: JSON text"
            accessibilityState={{ expanded: showAdvancedJson }}
            onPress={() => setShowAdvancedJson((shown) => !shown)}
          />
          {showAdvancedJson ? (
            <TextInput
              testID="data-import-input"
              placeholder="Paste backup JSON here"
              placeholderTextColor={theme.textMuted}
              multiline
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={MAX_BACKUP_TEXT_LENGTH}
              style={[
                styles.textArea,
                {
                  borderColor: theme.border,
                  color: theme.text,
                  fontSize: Typography.bodySmall.size,
                },
              ]}
              value={importText}
              onChangeText={updateImportText}
              accessibilityLabel="Backup JSON input"
            />
          ) : null}
          {preview ? (
            <Card
              variant="outlined"
              padding="sm"
              testID="data-preview-output"
              accessibilityLiveRegion="polite"
            >
              <ThemedText type="body">
                Preview ({preview.mode}):{" "}
                {preview.valid ? "Valid" : `Invalid (${preview.error?.kind})`}
              </ThemedText>
              <ThemedText type="caption" themeColor="textSecondary">
                {preview.valid
                  ? `Would add ${preview.counters.sessionsAdded} sessions and ${preview.counters.ledgerAdded} ledger entries${preview.mode === "replace" ? " after erasing current data" : ""}.`
                  : preview.error?.message}
              </ThemedText>
              {preview.mode === "replace" && (
                <ThemedText type="caption" themeColor="warningText">
                  {isWeb
                    ? "Replace erases everything currently in this browser before restoring the backup."
                    : "Replace erases everything currently on this phone before restoring the backup."}
                </ThemedText>
              )}
              {preview.valid && preview.forwardCompatibility?.lossy && (
                <View style={styles.rows}>
                  <ThemedText
                    type="caption"
                    themeColor="warningText"
                    testID="data-preview-lossy-warning"
                    accessibilityLiveRegion="polite"
                  >
                    {preview.forwardCompatibility.summary} Clear the backup text
                    above to cancel.
                  </ThemedText>
                  <Button
                    label={
                      acknowledgedPreview === previewSnapshot
                        ? "Data loss acknowledged"
                        : "I acknowledge the listed data loss"
                    }
                    variant="secondary"
                    size="sm"
                    testID="data-preview-lossy-acknowledge"
                    accessibilityLabel="Acknowledge the listed backup data loss"
                    accessibilityHint={
                      acknowledgedPreview === previewSnapshot
                        ? "Tap to withdraw acknowledgement."
                        : "Required before importing this backup."
                    }
                    accessibilityState={{
                      selected: acknowledgedPreview === previewSnapshot,
                    }}
                    disabled={busy}
                    onPress={onAcknowledgeLoss}
                  />
                </View>
              )}
              {preview.valid &&
                preview.mode === "merge" &&
                preview.streakInventoryConflicts &&
                preview.streakInventoryConflicts.length > 0 && (
                  <ThemedText
                    type="caption"
                    themeColor="warningText"
                    testID="data-preview-streak-conflict"
                    accessibilityLiveRegion="polite"
                  >
                    {preview.streakInventoryConflicts.some((c) => c.conservativeDueToCoverage)
                      ? "Streak item counts will be conservatively reduced to the lower count where streak protection dates were used (see details below)."
                      : "Streak item counts differ between this device and the backup; the higher count per item will be kept (counts are not summed)."}
                  </ThemedText>
                )}
              {preview.notes.map((n, i) => (
                <ThemedText key={i} type="caption" themeColor="textSecondary">
                  • {n}
                </ThemedText>
              ))}
            </Card>
          ) : null}
          <View style={styles.rows}>
            <Button
              label="Merge Import"
              variant="primary"
              size="md"
              testID="data-import-merge"
              accessibilityLabel="Apply merge import"
              disabled={busy || !canApplyImport("merge")}
              onPress={() => void onImport("merge")}
            />
            <ConfirmButton
              testID="data-import-replace"
              label="Replace Import"
              confirmLabel="Tap again to erase and restore"
              accessibilityLabel="Apply replace import"
              variant="danger"
              fullWidth
              disabled={busy || !canApplyImport("replace")}
              onConfirm={() => void onImport("replace")}
            />
          </View>
          {operationMessage('import')}
          <ThemedText type="caption" themeColor="warningText">
            Replace cannot be undone except by restoring another backup. Not
            sure which mode you need? Merge keeps your sessions and history,
            reconciling conflicting settings and streak items.
          </ThemedText>
        </Card>
      </Entrance>

      <Entrance index={6}>
        <Card testID="data-wipe-card" style={styles.card}>
          <CardHeader
            title="Delete All Local Data"
            soft="dangerSoft"
            ink="dangerText"
          />
          <ThemedText type="caption" themeColor="textSecondary">
            {isWeb
              ? "Permanently deletes every session, rating, coin ledger entry, quest, achievement and setting in this browser. There is no account or sync copy of your live data to fall back on. Export a backup first — you cannot undo this unless you have one."
              : "Permanently deletes every session, rating, coin ledger entry, quest, achievement and setting on this phone. There is no account or sync copy of your live data to fall back on. Export a backup first — you cannot undo this unless you have one."}
          </ThemedText>
          <View style={styles.row}>
            <Button
              label="Export a backup first"
              variant="secondary"
              size="md"
              fullWidth={false}
              testID="data-wipe-export-first"
              accessibilityLabel="Export a backup before deleting anything"
              disabled={busy}
              onPress={() => void onExport()}
            />
          </View>
          <TextField
            label="Confirmation"
            value={wipeConfirm}
            onChangeText={(text) => setWipeConfirm(text.toUpperCase())}
            placeholder="Type DELETE to confirm"
            hint="Typing DELETE enables the wipe button below."
            testID="data-wipe-confirm"
            accessibilityLabel="Wipe confirmation input"
          />
          <Button
            label="Wipe Local Data"
            variant="danger"
            size="md"
            fullWidth={false}
            testID="data-wipe-button"
            accessibilityLabel="Wipe all local data"
            accessibilityHint={
              wipeConfirm === "DELETE"
                ? "Permanently deletes all local training data."
                : "Type DELETE above to enable."
            }
            disabled={busy || wipeConfirm !== "DELETE"}
            onPress={() => void onWipe()}
          />
          {operationMessage('wipe')}
          <ThemedText type="caption" themeColor="textSecondary">
            Saved backup files are kept by the wipe — restore one from Saved
            Backups if you change your mind.
          </ThemedText>
        </Card>
      </Entrance>

      <Card variant="outlined" testID="data-privacy" style={styles.card}>
        <ThemedText type="label">Where your data lives</ThemedText>
            <ThemedText type="caption" themeColor="textSecondary">
              {isWeb
                ? "Your training history lives in this browser, with no account copy. Files you export save as a browser download. Clearing site data in your browser will erase local history and browser-saved backups."
                : `Your training history lives in this app on this device, with no account copy. Files you export leave through the share sheet. ${DEVICE_BACKUP_NOTE}`}
            </ThemedText>
      </Card>

    </ScreenShell>
  );
}

function Count({ label, value, testID }: { label: string; value: number; testID: string }) {
  return <ReportRow label={label} value={String(value)} testID={testID} divider />;
}

function CardHeader({ title, soft, ink }: { title: string; soft: ThemeColor; ink: ThemeColor }) {
  const theme = useTheme();
  const icon = soft === 'dangerSoft' ? 'delete' : soft === 'xpSoft' ? 'upload' : soft === 'accentSoft' ? 'layers' : 'save';
  return (
    <View style={styles.cardHeader}>
      <View style={[styles.cardHeaderMark, { backgroundColor: theme[soft] }]}>
        <AppIcon name={icon} size={18} color={theme[ink]} />
      </View>
      <ThemedText type="headline" style={{ flex: 1 }}>{title}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  operationMessage: {
    borderTopWidth: HAIRLINE,
    paddingTop: Spacing.two,
  },
  card: {
    gap: Spacing.two,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: Spacing.three,
  },
  headerText: {
    flex: 1,
    gap: Spacing.half,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
  },
  cardHeaderMark: {
    width: 28,
    height: 28,
    borderRadius: Radii.small,
    alignItems: "center",
    justifyContent: "center",
  },
  heroRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: Spacing.three,
  },
  heroText: {
    flex: 1,
    gap: Spacing.one,
  },
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.two,
  },
  rows: {
    gap: Spacing.two,
  },
  backupRow: {
    flexDirection: "column",
    alignItems: "stretch",
    gap: Spacing.two,
    paddingBottom: Spacing.twoHalf,
    marginBottom: Spacing.twoHalf,
    borderBottomWidth: HAIRLINE,
  },
  backupName: {
    alignSelf: "stretch",
    minWidth: 0,
  },
  textArea: {
    minHeight: 120,
    // INVARIANT: Cap JSON input maxHeight so a ~20KB backup cannot push Preview/Import buttons off-screen.
    maxHeight: 240,
    borderWidth: 1,
    borderRadius: Radii.medium,
    padding: Spacing.two,
    textAlignVertical: "top",
  },
  exportBox: {
    gap: Spacing.two,
  },
  exportScroll: {
    maxHeight: 200,
    borderWidth: 1,
    borderRadius: Radii.medium,
    padding: Spacing.two,
  },
  mono: {
    fontSize: Typography.caption.size,
  },
});
