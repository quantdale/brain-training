/**
 * Data Management — local backup / restore / wipe (Session 05 portability,
 * campaign 012 W12 maturity).
 *
 * - Everything is local-first: backups live in the app documents folder via a
 *   file transport; the app itself uploads nothing (the OS device backup
 *   may still carry exported files — see the Data Management header copy).
 * - Previews never write; Replace/Delete are two-tap (shared ConfirmButton);
 *   wipe additionally requires typing DELETE.
 * - Imports require a matching preview; loss of unsupported backup fields
 *   additionally requires acknowledgement of that preview's loss list.
 * - Destructive actions are two-tap (Replace import, per-backup Delete) using
 *   the shared ConfirmButton — same arm/confirm pattern as reward purchases.
 * - The share sheet is offered where available; when the platform reports it
 *   unavailable we say so plainly instead of failing silently.
 *
 * Campaign 077: compact local status, early backup action, disclosed record
 * counts and explicit data ownership. Import validation/preview, live consent,
 * busy guards and destructive confirmations remain owned by existing handlers.
 */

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
// Imported directly rather than via the barrel: this module pulls in native
// filesystem modules that Node-side engine tests must not load transitively.
// The native requires inside are LAZY (campaign 011 fix), so importing this
// module — even at route-table startup — never touches native code until an
// export/import/pick/share operation actually runs.
import {
  createFileBackupTransport,
  pickBackupFile,
  shareBackupFile,
} from "@/data-portability/file-transport";

// Durable backup store (Campaign 010 file transport, debt D2): saved backups
// live under the app document directory and survive restarts. Import can also
// source files from outside the sandbox via the document picker.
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
        // Also reconcile a partially successful mutation/reseed failure. Never
        // persist this read back: missing keys after wipe mean provider defaults.
        if (reconcilePreferences) {
          await reconcilePreferences(async () => (await getDb().profile.get())?.settings ?? {});
        }
      }
    }), [reconcilePreferences]);
  const [refreshKey, setRefreshKey] = useState(0);
  // 072: the shared empty-stack fallback, so a cold deep link into this
  // screen lands on Profile instead of stranding the user.
  const goBack = useSafeBack('/profile');
  // 072: the counts and the backup inventory are separate reads and BOTH can
  // fail. Each carries its own status so a failed read can never be painted as
  // "you have no backups" / "nothing to delete" — a claim the user would act on.
  const { data: counts, status: countsStatus, retry: retryCounts } = useDbData(
    loadCounts,
    [refreshKey],
    EMPTY_COUNTS,
    { label: 'data-management/counts' },
  );
  const refresh = useCallback(() => setRefreshKey((k) => k + 1), []);
  // The SQLite backend may be unable to report PRAGMA page metrics even when
  // initialization has created the local profile/catalog/workout state. Do
  // not call that populated local store "Empty"; the exact table counts below
  // remain the source of truth for what is actually present.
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
    // A revision also rejects an old asynchronous result when the text is
    // edited and then changed back to the same bytes before that result lands.
    const revision = ++previewRevisionRef.current;
    setPreviewSnapshot(null);
    acknowledgedPreviewRef.current = null;
    setAcknowledgedPreview(null);
    return revision;
  }, []);
  const hasFocusedRef = useRef(false);
  useFocusEffect(useCallback(() => {
    // The normal mount load owns the first read (including its error). A
    // retained route refreshes only on return, never masking a failed first
    // read behind an automatic duplicate request.
    if (hasFocusedRef.current) refresh();
    else hasFocusedRef.current = true;
    // Leaving must synchronously revoke stale preview consent too.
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
    // Keep consent current even if a captured apply callback runs before
    // React has rendered a withdrawal of the acknowledgement.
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
  // Names currently held by the transport. Loaded through the shared db-data
  // hook so backups saved by earlier sessions are visible on arrival and the
  // inventory re-lists whenever `refreshKey` bumps (save/delete/load).
  const loadSavedBackups = useCallback(async () => {
    // 072: the previous `catch { return [] }` was THE reason a failed read
    // rendered as "you have no backups". The hook could not distinguish a real
    // empty folder from a storage failure, because this handler converted one
    // into the other before the hook ever saw it. The failure is re-thrown so
    // the hook reports `status: 'error'` and the screen renders its failure
    // state with a retry — which is where "must never take the screen down"
    // is actually satisfied. Swallowing it here only moved the failure
    // somewhere it could not be seen.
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

  // Hidden legacy backups and unresolved rotation files may hold the only
  // copy of earlier history. Offer normal import preview without consuming them.
  const loadStrandedArtifacts = useCallback(async (): Promise<string[]> => {
    // Same reasoning as `loadSavedBackups`: a failure here is reported, not
    // converted into "there are no stranded files", which would tell a user
    // whose backup is stuck that everything is fine.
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
      // Export never uses rotation to overwrite another user backup. Share
      // must point to the actual committed file, not the requested name.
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

  /** Offer the fresh/saved export to the system share sheet (or browser download on web). */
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
        // User canceled the picker — not an error.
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
      // Same in-flight guard as the sibling handlers: a fast double-tap (or a
      // re-entrant dispatch racing the disabled state) must not start a second
      // preview pass while one is still running.
      if (busy || restoreInFlightRef.current) {
        return;
      }
      setMessageTarget('import');
      if (!importText.trim()) {
        setMessage("Paste a backup JSON first.");
        return;
      }
      // 062: refuse oversized pastes before preview parsing materializes
      // multiples of the text in memory (parse + canonical copy).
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
          // 070: the lossy notice LEADS, not the counter line. A user who sees
          // "142 sessions would be added" and scrolls past a warning will
          // import anyway; the number is what makes proceeding feel safe. The
          // warning is the thing that makes it not.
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
      // 062: retain the size guard at the mutation caller as well as preview.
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
            // Apply the payload that passed the displayed dry-run. Exact text,
            // mode, revision and consent were checked before any mutation; the
            // portability engine retains its validation and transaction guards.
            const parsed =
              previewResult.parsed ?? parseAndValidateBackup(importText);
            // Record the same loss list that was displayed and explicitly accepted.
            const acknowledgedLossy = previewResult.forwardCompatibility?.lossy
              ? {
                  count: previewResult.forwardCompatibility.items.length,
                  summary: previewResult.forwardCompatibility.summary,
                  paths: previewResult.forwardCompatibility.items.map((i) => i.path),
                }
              : undefined;
            const result = await applyImport(getDb(), parsed, mode, acknowledgedLossy);
            invalidateProgressionFocusSync();
            // 065: the import rewrote (replace) or added to (merge) persisted
            // workout rows behind mounted consumers' backs. Emit the existing
            // workout-changed signal so Home refetches instead of rendering a
            // deleted instance (dead Reroll, standalone save).
            emitWorkoutChanged();
            // A replace import erases definitions along with the rest of the data;
            // re-seed the singleton profile + catalogs in-process so the app is a
            // usable first-run product without a restart. Merges keep existing
            // definitions (and seed only when the fingerprint is stale).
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
      // 065: every workout row is gone; mounted workout consumers must drop
      // the deleted instance and render the durable (empty) state.
      emitWorkoutChanged();
      // The wipe clears the profile and definition catalogs; restore the
      // singleton profile + versioned definitions in this same process so
      // Home/Profile/play stay usable without an app restart. Sessions, XP and
      // ledger rows stay empty (the engine's pure-clear semantics are kept).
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

  // Keep write and validation outcomes beside their controls. The old footer
  // hid restore feedback below the unrelated destructive-data section.
  const operationMessage = (target: typeof messageTarget) => message && messageTarget === target ? (
    <View testID="data-message" accessibilityLiveRegion="polite"
      style={[styles.operationMessage, { borderTopColor: theme.border }]}>
      <ThemedText type="bodySmall">{message}</ThemedText>
    </View>
  ) : null;

  return (
    <ScreenShell>
      {/* 072: this screen had no back affordance, so a user who deep-linked
          into it (or arrived from a cold start) had no way out but the tab
          bar. Profile is its only owning destination, which is also the
          fallback a cold deep-link landing needs. */}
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
        // 072: a failed count read must not render the storage hero and the
        // Local Data table built from the zeroed fallback. "0 sessions / 0
        // ledger entries" is a claim the user would act on.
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
          {/* Storage-summary hero: the screen's metric. */}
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

      {/* Saved backups (file transport — persists in the app documents folder). */}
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
          {/* 072: four distinct outcomes. The pre-fix ternary had no failure
              branch, so a read that THREW rendered "No saved backups yet" —
              telling a user who may have six backups on disk that they have
              none. The empty state is now unreachable without a successful
              read that returned nothing. */}
          {backupsStatus === 'loading' ? (
            // A named, announced loading block: an untitled skeleton cannot be
            // asserted on and is invisible to a screen reader.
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
                    {/* Deleting a backup is destructive and irreversible —
                        require the confirming second tap. */}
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
            // Same honesty contract as the backups list above: a failed read
            // must never render identically to "none found", or a user whose
            // only backup copy is stuck sees nothing at all.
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
          {/* Mode rows carry their own identity: merge is safe (success),
              replace erases first (danger). */}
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
              // 062: native-side cap matching the supported backup maximum —
              // equal-to-cap pastes still preview (deserialize uses `>`).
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
                // Rendered inline with the counters, not only in the transient
                // message above: that message is gone the moment the user
                // interacts, and this is a decision they must make with the
                // consequences in front of them.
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
          {/* Keep the armed Replace label in the same full-width row. A
              wrapping action row moved the second tap below the viewport. */}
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
            {/* Replace is destructive: first tap arms ("Tap again…"), second
                tap applies. Same pattern as deleting saved backups. */}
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
            // The kit field has no auto-caps; normalise so typing "delete" on
            // an auto-capitalising keyboard still arms the wipe, as before.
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

/** One vector vocabulary, with the operation named beside its icon. */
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
    // Card has no built-in gap; these cards stack controls directly.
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
    // Filenames need the full row; action labels grow with system text and
    // wrap below instead of squeezing the name beside three controls.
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
    // Cap growth: a loaded backup is ~20KB of JSON; uncapped, the field
    // grows to full-screen height and buries the Preview/Import buttons
    // below the fold with all touches intercepted (device-verified).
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
