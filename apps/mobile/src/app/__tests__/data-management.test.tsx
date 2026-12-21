/**
 * Data-management UX contract tests (campaign 012 W12).
 *
 * Pins the release-quality behaviors of the backup/restore/wipe surface:
 * device-local honesty copy, share-sheet capability messaging, two-tap
 * destructive confirmations (replace import + saved-backup delete), the
 * backup-first offer inside the wipe flow, and preview-gated imports.
 *
 * The portability engine and the native file transport are fully mocked:
 * these tests exercise the SCREEN layer only. Mock factories are deliberately
 * self-contained (no out-of-scope closures): hoisted jest.mock factories run
 * during static-import evaluation, before test-file bindings exist.
 */
import { describe, expect, it, jest, beforeEach } from '@jest/globals';
import { act, within } from '@testing-library/react-native';
import { Platform, StyleSheet, View } from 'react-native';
import { router, Stack, type Href } from 'expo-router';
import { expectConsoleNoise } from '@/test-utils';
import { countLocalData ,
  applyImport,
  defaultBackupName,
  exportLocalDataBundle,
  previewImport,
  wipeLocalData,
} from '@/data-portability';
import {
  fireEvent,
  renderRouter,
  screen,
  waitFor,
} from 'expo-router/testing-library';

import type { ImportPreview } from '@/data-portability';
import { MAX_BACKUP_TEXT_LENGTH } from '@/data-portability/deserialize';
import DataManagementScreen from '@/app/data-management';
import { refreshProgression } from '@/progression';
import { onWorkoutChanged } from '@/workout/events';


import {
  pickBackupFile,
  shareBackupFile,
} from '@/data-portability/file-transport';

jest.mock('@/db', () => ({
  getDb: jest.fn(() => ({ __testDb: true })),
}));

jest.mock('@/data-portability/file-transport', () => {
  // In-memory stand-in for the real file transport. Every
  // `createFileBackupTransport()` call hands back this one singleton, so the
  // screen and the assertions below observe the same store.
  const memory = jest.requireActual<typeof import('@/data-portability/transport')>(
    '@/data-portability/transport',
  );
  let store = memory.createMemoryTransport();
  const transport = {
    writeBackup: jest.fn<typeof store.writeBackup>((...args) => store.writeBackup(...args)),
    readBackup: jest.fn<typeof store.readBackup>((...args) => store.readBackup(...args)),
    listBackups: jest.fn(async (): Promise<string[]> =>
      (await store.listBackups()).sort((a, b) => b.localeCompare(a)),
    ),
    deleteBackup: jest.fn<typeof store.deleteBackup>((...args) => store.deleteBackup(...args)),
    // 070 stranded-artifact seam (optional on the real transport).
    listStrandedArtifacts: jest.fn(async (): Promise<string[]> => []),
    readStrandedArtifact: jest.fn(async (_name: string): Promise<string> => ''),
    deleteStrandedArtifact: jest.fn(async (_name: string) => {}),
    __resetStore: () => { store = memory.createMemoryTransport(); },
  };
  return {
    createFileBackupTransport: jest.fn(() => transport),
    pickBackupFile: jest.fn(async () => null),
    shareBackupFile: jest.fn(async () => false),
    __transport: transport,
  };
});

jest.mock('@/data-portability', () => ({
  // The screen reads the supported-maximum constant from this barrel;
  // re-export the real value so size-guard behavior is tested, not mocked.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  MAX_BACKUP_TEXT_LENGTH: require('@/data-portability/deserialize')
    .MAX_BACKUP_TEXT_LENGTH as number,
  countLocalData: jest.fn(async () => ({
    gameSessions: 7,
    domainRatings: 0,
    ratingHistory: 0,
    currencyLedger: 3,
    gameFavorites: 0,
    xpAwards: 0,
    tutorialState: 0,
    workoutInstances: 0,
    questDefinitions: 0,
    questProgress: 0,
    achievementDefinitions: 0,
    achievementUnlocks: 0,
    hasProfile: true,
    storageBytes: 0,
  })),
  defaultBackupName: jest.fn(() => 'backup-test.json'),
  exportLocalDataBundle: jest.fn(async () => ({
    envelope: { data: { gameSessions: [1, 2], currencyLedger: [1] } },
    text: '{"format":"brain-training-backup"}',
  })),
  parseAndValidateBackup: jest.fn(() => ({ parsed: true })),
  previewImport: jest.fn(),
  applyImport: jest.fn(async () => ({
    sessionsAdded: 2,
    sessionsSkipped: 0,
    ledgerAdded: 1,
  })),
  wipeLocalData: jest.fn(async () => undefined),
}));

// The screen re-seeds the profile + quest/achievement catalogs after a wipe or
// replace import via `refreshProgression`; the engine behavior itself is pinned
// by the progression suite, so this file only pins the call-site wiring.
jest.mock('@/progression', () => ({
  refreshProgression: jest.fn(async () => undefined),
}));

interface MockTransport {
  writeBackup: jest.Mock;
  readBackup: jest.Mock;
  // Typed so the honest-state tests can drive the failure paths; a bare
  // `jest.Mock` infers `never` parameters and rejects any argument.
  listBackups: jest.Mock<() => Promise<string[]>>;
  deleteBackup: jest.Mock;
  // 070 stranded-artifact seam (optional on the real transport).
  listStrandedArtifacts: jest.Mock<() => Promise<string[]>>;
  readStrandedArtifact: jest.Mock<(name: string) => Promise<string>>;
  deleteStrandedArtifact: jest.Mock<(name: string) => Promise<void>>;
  __resetStore: () => void;
}

const mockedFileTransport = jest.requireMock(
  '@/data-portability/file-transport',
) as {
  createFileBackupTransport: () => MockTransport;
};

/** Same singleton the screen holds (factory returns one shared object). */
const transport: MockTransport =
  mockedFileTransport.createFileBackupTransport();

const mockedPreviewImport = jest.mocked(previewImport);
const mockedApplyImport = jest.mocked(applyImport);
const mockedRefreshProgression = jest.mocked(refreshProgression);
const mockedExportLocalDataBundle = jest.mocked(exportLocalDataBundle);
const mockedDefaultBackupName = jest.mocked(defaultBackupName);
const mockedPickBackupFile = jest.mocked(pickBackupFile);
const mockedShareBackupFile = jest.mocked(shareBackupFile);

function validPreview(mode: 'merge' | 'replace'): ImportPreview {
  return {
    valid: true,
    mode,
    meta: {
      format: 'brain-training-backup',
      version: 1,
      createdAt: 0,
      schemaVersion: 1,
      counts: {
        gameSessions: 3,
        domainRatings: 0,
        ratingHistory: 0,
        currencyLedger: 4,
        gameFavorites: 0,
        xpAwards: 0,
        tutorialState: 0,
        workoutInstances: 0,
        questDefinitions: 0,
        questProgress: 0,
        achievementDefinitions: 0,
        achievementUnlocks: 0,
        hasProfile: true,
      },
    },
    counters: {
      mode,
      sessionsAdded: 3,
      sessionsSkipped: 1,
      ratingHistoryAdded: 0,
      ledgerAdded: 4,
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
    },
    notes: [],
    // 070: a fully-understood backup is the default the whole suite assumes;
    // the lossy cases build their own preview explicitly.
    forwardCompatibility: {
      lossy: false,
      items: [],
      summary: 'This backup uses only data this version of the app understands.',
    },
    parsed: { marker: 'parsed-backup' } as unknown as ImportPreview['parsed'],
  };
}

function lossyPreview(mode: 'merge' | 'replace'): ImportPreview {
  const preview = validPreview(mode);
  preview.forwardCompatibility = {
    lossy: true,
    items: [
      { kind: 'data-field', path: 'data.profile.streakFreezes' },
      { kind: 'section', path: 'data.streakFreezeInventory' },
    ],
    summary:
      'This backup was written by a newer version of the app: 2 items ' +
      '(data.profile.streakFreezes, data.streakFreezeInventory) cannot be ' +
      'restored by this version and will be lost.',
  };
  return preview;
}

async function renderScreen() {
  // renderRouter enables fake timers internally, and its awaited promise can
  // resolve before expo-router finishes mounting the initial route on a slow
  // machine — while RNTL's findBy* under fake timers burns its whole wait
  // budget almost instantly. Switching to real timers after render makes all
  // subsequent queries poll genuine wall-clock time.
  await renderRouter(
    { 'data-management': () => <DataManagementScreen /> },
    { initialUrl: '/data-management' },
  );
  jest.useRealTimers();
  await screen.findByTestId('data-management-title', {}, { timeout: 10_000 });
}

async function ensureAdvancedJsonExpanded() {
  if (!screen.queryByTestId('data-import-input')) {
    await fireEvent.press(await screen.findByTestId('data-advanced-json-toggle'));
  }
}

async function typeImportJson(text = '{"backup":true}') {
  await ensureAdvancedJsonExpanded();
  const input = await screen.findByTestId('data-import-input');
  await fireEvent.changeText(input, text);
  // Concurrent React flushes the controlled-value update asynchronously;
  // wait until it has round-tripped through state before acting further.
  await waitFor(() => {
    expect(screen.getByTestId('data-import-input').props.value).toBe(text);
  });
}

async function showPreview(mode: 'merge' | 'replace') {
  await fireEvent.press(screen.getByTestId(`data-preview-${mode}`));
  await waitFor(() =>
    expect(screen.getByTestId('data-preview-output')).toHaveTextContent(
      new RegExp(`Preview \\(${mode}\\): Valid`),
    ),
  );
  await waitFor(() =>
    expect(screen.getByTestId(`data-preview-${mode}`)).toBeEnabled(),
  );
}

function capturePressCallback(testID: string): () => void {
  // RNTL 14 resolves press handlers through the fiber because native host
  // props no longer expose onPress. Capture the same real caller so the test
  // can invoke it after its original UI context has become unavailable.
  let fiber = screen.getByTestId(testID).unstable_fiber;
  while (fiber) {
    if (fiber.memoizedProps?.testID === testID && typeof fiber.memoizedProps.onPress === 'function') {
      return fiber.memoizedProps.onPress as () => void;
    }
    fiber = fiber.return;
  }
  throw new Error(`No press callback found for ${testID}`);
}

describe('data-management UX contract', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    transport.__resetStore();
    mockedPickBackupFile.mockResolvedValue(null);
    mockedShareBackupFile.mockResolvedValue(false);
  });

  it('refreshes retained-route counts and invalidates preview consent across a focus round trip', async () => {
    const countsMock = jest.mocked(countLocalData);
    const initialCounts = await countLocalData({} as never);
    mockedPreviewImport.mockResolvedValue(validPreview('merge'));
    await renderRouter(
      { _layout: () => <Stack />, 'data-management': () => <DataManagementScreen />, other: () => <View testID="other-route" /> },
      { initialUrl: '/data-management' },
    );
    jest.useRealTimers();
    await screen.findByTestId('data-management-title');
    await typeImportJson();
    await showPreview('merge');
    await fireEvent.changeText(screen.getByTestId('data-wipe-confirm'), 'DELETE');
    await waitFor(() => expect(screen.getByTestId('data-wipe-confirm').props.value).toBe('DELETE'));
    const staleApply = capturePressCallback('data-import-merge');
    // Test-only route registered above; not part of the typed product tree.
    await act(async () => { router.push('/other' as Href); });
    await screen.findByTestId('other-route');
    try {
      await act(async () => { staleApply(); });
      expect(applyImport).not.toHaveBeenCalled();
      countsMock.mockResolvedValue({ ...initialCounts, gameSessions: 8 });
      await act(async () => { router.back(); });
      await screen.findByTestId('data-management-title');
      await waitFor(() => expect(screen.getByTestId('data-import-merge')).toBeDisabled());
      await waitFor(() => expect(screen.getByTestId('data-storage-size')).toHaveTextContent(/8 saved sessions/));
      await act(async () => { staleApply(); });
      expect(applyImport).not.toHaveBeenCalled();
      expect(screen.getByTestId('data-import-input').props.value).toBe('{"backup":true}');
      expect(screen.getByTestId('data-wipe-confirm').props.value).toBe('');
      expect(screen.getByTestId('data-wipe-button')).toBeDisabled();
    } finally {
      countsMock.mockResolvedValue(initialCounts);
    }
  });

  it('renders local counts with device-local honesty copy', async () => {
    await renderScreen();

    // Counts bind to the mocked engine snapshot.
    await fireEvent.press(await screen.findByTestId('data-counts-toggle'));
    expect(await screen.findByTestId('data-count-sessions')).toBeOnTheScreen();
    expect(await screen.findByText('7')).toBeOnTheScreen();
    // A backend without PRAGMA byte metrics is still populated: the profile
    // and exact local counts make the store ready, not empty.
    expect(screen.getByTestId('data-storage-summary-value')).toHaveTextContent(
      'Ready',
    );
    // Honest device-copy disclosure: app-local history, share-sheet egress,
    // and Android device-backup carriage of exported files (062).
    expect(screen.getByText(/lives in this app on this device/i)).toBeOnTheScreen();
    expect(screen.getByText(/share sheet/i)).toBeOnTheScreen();
    expect(screen.getByText(/backups? (of this iPhone )?can (include|carry)/i)).toBeOnTheScreen();
  });

  it('lists saved backups from earlier sessions on mount', async () => {
    const name = 'campaign077-data-proof';
    const loadId = `data-backup-load-${name}`;
    await transport.writeBackup(name, '{"older":true}');
    await renderScreen();

    const load = await screen.findByTestId(loadId);
    expect(load).toBeOnTheScreen();
    expect(load.props.accessibilityLabel).toBe(`Load backup ${name} into the import box`);
    expect(screen.getByTestId(`data-backup-share-${name}`).props.accessibilityLabel).toBe(`Share saved backup ${name}`);
    expect(screen.getByTestId(`data-backup-delete-${name}`).props.accessibilityLabel).toBe(`Delete saved backup ${name}`);
    expect(screen.getByText(name).props.numberOfLines).toBeUndefined();
    // The deepest owner of this filename and its actions must give them
    // separate rows. Native06 squeezed the name into six-character lines
    // when all three buttons competed for the same horizontal space.
    const backupLayout = screen.getByTestId('data-saved-backups').queryAll((node) =>
      node.queryAll((child) => child.props.testID === loadId).length > 0 &&
      node.queryAll((child) => child.props.children === name).length > 0,
    ).at(-1);
    expect(StyleSheet.flatten(backupLayout?.props.style)).toMatchObject({
      flexDirection: 'column', alignItems: 'stretch',
    });
  });

  it('shares the new copy when a requested name already exists', async () => {
    await renderScreen();
    // Simulate a backup saved after the screen loaded its inventory.
    await transport.writeBackup('training.json', '{"older":true}');
    await fireEvent.changeText(screen.getByTestId('data-export-name'), 'training.json');
    await waitFor(() => expect(screen.getByTestId('data-export-name').props.value).toBe('training.json'));
    await fireEvent.press(screen.getByTestId('data-export-button'));

    const share = await screen.findByTestId('data-export-share-training-2.json');
    expect(await transport.readBackup('training.json')).toBe('{"older":true}');
    expect(screen.getByTestId('data-message')).toHaveTextContent(/Saved on this phone as training-2\.json\./);
    await fireEvent.press(share);
    expect(mockedShareBackupFile).toHaveBeenCalledWith('training-2.json');
  });

  it('export saves to the transport, lists it, and offers Share', async () => {
    await renderScreen();

    expect(screen.getByTestId('data-export-name').props.placeholder).toBe('Optional');
    const nameHint = within(screen.getByTestId('data-export-card')).getByText(/Leave blank.*automatic/i);
    expect(nameHint.props.numberOfLines).toBeUndefined();
    expect(nameHint).toHaveTextContent(/Saved in this app's backups folder on your phone/);

    await fireEvent.press(await screen.findByTestId('data-export-button'));

    const message = await screen.findByTestId('data-message');
    expect(message).toHaveTextContent(
      /Saved on this phone as backup-test\.json/,
    );
    expect(within(screen.getByTestId('data-export-card')).getByTestId('data-message'))
      .toHaveTextContent(/Saved on this phone/);
    expect(transport.writeBackup).toHaveBeenCalledWith(
      'backup-test.json',
      '{"format":"brain-training-backup"}',
      { saveNew: true },
    );
    // One single-pass bundle call produced BOTH the text and the counts —
    // no separate export-then-serialize walk.
    expect(mockedExportLocalDataBundle).toHaveBeenCalledTimes(1);
    // The generated name receives the live backup inventory so a same-second
    // re-export can skip names that are already taken.
    expect(mockedDefaultBackupName).toHaveBeenCalledWith(expect.any(Date), []);
    expect(
      await screen.findByTestId('data-backup-load-backup-test.json'),
    ).toBeOnTheScreen();
    expect(
      screen.getByTestId('data-export-share-backup-test.json'),
    ).toBeOnTheScreen();
  });

  it('explains when the share sheet is unavailable instead of failing silently', async () => {
    mockedShareBackupFile.mockResolvedValue(false);
    await transport.writeBackup('b1.json', '{}');
    await renderScreen();

    await fireEvent.press(await screen.findByTestId('data-backup-share-b1.json'));

    const message = await screen.findByTestId('data-message');
    await waitFor(() =>
      expect(message).toHaveTextContent(/Sharing isn't available/i),
    );
  });

  it('hands a saved backup to the system share sheet when available', async () => {
    mockedShareBackupFile.mockResolvedValue(true);
    await transport.writeBackup('b1.json', '{}');
    await renderScreen();

    await fireEvent.press(await screen.findByTestId('data-backup-share-b1.json'));

    const message = await screen.findByTestId('data-message');
    await waitFor(() =>
      expect(message).toHaveTextContent(/system share sheet/),
    );
    expect(mockedShareBackupFile).toHaveBeenCalledWith('b1.json');
  });

  it('requires a confirming second tap before Replace import runs', async () => {
    mockedPreviewImport.mockResolvedValue(validPreview('replace'));
    await renderScreen();
    await typeImportJson();
    await showPreview('replace');

    const replaceButton = screen.getByTestId('data-import-replace');
    await fireEvent.press(replaceButton);

    // Armed only: no write may have happened yet.
    await screen.findByText(/Tap again to erase and restore/);
    expect(mockedApplyImport).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('data-import-replace'));

    await waitFor(() =>
      expect(mockedApplyImport).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        'replace',
        undefined,
      ),
    );
    const message = await screen.findByTestId('data-message');
    expect(message).toHaveTextContent(/Replace complete/);
    expect(within(screen.getByTestId('data-import-card')).getByTestId('data-message'))
      .toHaveTextContent(/Replace complete/);
    // Replace erases the seeded catalog: the call site must restore it.
    expect(mockedRefreshProgression).toHaveBeenCalled();
  });

  it.each(['merge', 'replace'] as const)(
    '080: a failed %s apply reports failure, retains preview, and requires a deliberate retry',
    async (mode) => {
      mockedPreviewImport.mockResolvedValue(validPreview(mode));
      mockedApplyImport.mockRejectedValueOnce(new Error('transaction rolled back'));
      const changed = jest.fn();
      const unsubscribe = onWorkoutChanged(changed);
      try {
        await renderScreen();
        await typeImportJson();
        await showPreview(mode);
        const apply = async () => {
          await fireEvent.press(screen.getByTestId(`data-import-${mode}`));
          if (mode === 'replace') {
            await screen.findByText(/Tap again to erase and restore/);
            await fireEvent.press(screen.getByTestId('data-import-replace'));
          }
        };
        await apply();
        await waitFor(() => expect(screen.getByTestId('data-message')).toHaveTextContent(
          /Import failed: transaction rolled back/,
        ));
        expect(mockedApplyImport).toHaveBeenCalledTimes(1);
        expect(changed).not.toHaveBeenCalled();
        expect(mockedRefreshProgression).not.toHaveBeenCalled();
        expect(screen.getByTestId('data-preview-output')).toHaveTextContent(new RegExp(`^Preview \\(${mode}\\): Valid`));
        expect(screen.queryByText(/Tap again to erase and restore/)).toBeNull();
        await waitFor(() => expect(screen.getByTestId(`data-import-${mode}`)).toBeEnabled());

        await apply();
        await waitFor(() => expect(mockedApplyImport).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
        expect(screen.getByTestId('data-message')).toHaveTextContent(/complete:/);
        expect(screen.queryByTestId('data-preview-output')).toBeNull();
      } finally {
        unsubscribe();
      }
    },
  );

  it('080: a re-entrant merge caller cannot apply twice, nor replay its consumed preview', async () => {
    mockedPreviewImport.mockResolvedValue(validPreview('merge'));
    let release!: (value: Awaited<ReturnType<typeof applyImport>>) => void;
    mockedApplyImport.mockReturnValueOnce(new Promise((resolve) => { release = resolve; }));
    await renderScreen();
    await typeImportJson();
    await showPreview('merge');
    const apply = capturePressCallback('data-import-merge');
    await act(async () => { apply(); apply(); });
    expect(mockedApplyImport).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('data-import-merge')).toBeDisabled();
    await act(async () => { release({ ...validPreview('merge').counters, totalWritten: 7 }); });
    await waitFor(() => expect(screen.getByTestId('data-message')).toHaveTextContent(/Merge complete/));
    await act(async () => { apply(); });
    expect(mockedApplyImport).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('data-import-merge')).toBeDisabled();
  });

  it('070: warns in the preview and records the lossy import when the user proceeds', async () => {
    // The whole point of the signal: a NEWER backup read by an OLDER build
    // silently drops unknown content and the next export writes it back
    // missing. The user must SEE that before committing, and the applied result
    // must carry the record so the loss is not invisible afterwards.
    const lossy = lossyPreview('merge');
    const verdict = lossy.forwardCompatibility!;
    mockedPreviewImport.mockResolvedValue(lossy);
    await renderScreen();
    await typeImportJson();

    await fireEvent.press(await screen.findByTestId('data-preview-merge'));

    // (a) The notice leads the message rather than the reassuring counter.
    const message = await screen.findByTestId('data-message');
    await waitFor(() => expect(message).toHaveTextContent(/NEWER version/));
    expect(message).not.toHaveTextContent(/would be added/);
    // (b) It is rendered inline with the preview, not only in the transient
    // message, so the consequences are in front of the user when they decide.
    expect(await screen.findByTestId('data-preview-lossy-warning')).toHaveTextContent(
      /cannot be restored by this version/,
    );
    // (c) Cancelling is possible without importing.
    expect(mockedApplyImport).not.toHaveBeenCalled();

    // (d) Reading a preview alone is not consent to lose the listed fields.
    expect(screen.getByTestId('data-import-merge')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('data-import-merge'));
    expect(mockedApplyImport).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('data-preview-lossy-acknowledge'));
    expect(screen.getByTestId('data-import-merge')).toBeEnabled();
    const applyAcknowledged = capturePressCallback('data-import-merge');
    await fireEvent.press(screen.getByTestId('data-preview-lossy-acknowledge'));
    await act(async () => { applyAcknowledged(); });
    expect(mockedApplyImport).not.toHaveBeenCalled();
    expect(mockedPreviewImport).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId('data-preview-lossy-acknowledge'));
    await fireEvent.press(await screen.findByTestId('data-import-merge'));
    await waitFor(() =>
      expect(mockedApplyImport).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        'merge',
        {
          count: 2,
          summary: verdict.summary,
          paths: ['data.profile.streakFreezes', 'data.streakFreezeInventory'],
        },
      ),
    );
    // The import itself still completes normally: a lossy import is a choice,
    // not a failure state.
    expect(await screen.findByTestId('data-message')).toHaveTextContent(/Merge complete/);
    // The applied verdict comes from this displayed preview, not another pass.
    expect(mockedPreviewImport).toHaveBeenCalledTimes(1);
  });

  it('070: a fully-understood backup shows no lossy warning', async () => {
    mockedPreviewImport.mockResolvedValue(validPreview('merge'));
    await renderScreen();
    await typeImportJson();
    await fireEvent.press(await screen.findByTestId('data-preview-merge'));
    await waitFor(() => expect(mockedPreviewImport).toHaveBeenCalled());
    expect(screen.queryByTestId('data-preview-lossy-warning')).toBeNull();
  });

  it('disarms Replace when the input is cleared', async () => {
    mockedPreviewImport.mockResolvedValue(validPreview('replace'));
    await renderScreen();
    await typeImportJson();
    await showPreview('replace');

    await fireEvent.press(screen.getByTestId('data-import-replace'));
    await screen.findByText(/Tap again to erase and restore/);

    await fireEvent.changeText(await screen.findByTestId('data-import-input'), '');
    await waitFor(() => {
      expect(screen.getByTestId('data-import-input').props.value).toBe('');
    });
    // Empty input disables the control; the arm must not survive re-enable.
    expect(
      screen.getByTestId('data-import-replace').props.accessibilityState
        ?.disabled,
    ).toBe(true);
    expect(screen.queryByText(/Tap again to erase and restore/)).toBeNull();
  });

  it('applies a previewed Merge import on a single tap', async () => {
    mockedPreviewImport.mockResolvedValue(validPreview('merge'));
    await renderScreen();
    await typeImportJson();
    await showPreview('merge');

    await fireEvent.press(await screen.findByTestId('data-import-merge'));

    await waitFor(() =>
      expect(mockedApplyImport).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        'merge',
        // 070: no forward-compat verdict, because this backup was fully
        // understood — `undefined` rather than a lossy record.
        undefined,
      ),
    );
    const message = await screen.findByTestId('data-message');
    expect(message).toHaveTextContent(/Merge complete/);
    // Merge keeps existing definitions; only replace/wipe re-seed.
    expect(mockedRefreshProgression).not.toHaveBeenCalled();
  });

  it.each(['merge', 'replace'] as const)(
    '077: requires a displayed matching preview before applying %s',
    async (mode) => {
      mockedPreviewImport.mockResolvedValue(validPreview(mode));
      await renderScreen();
      await typeImportJson();

      expect(screen.getByTestId(`data-import-${mode}`)).toBeDisabled();
      await fireEvent.press(screen.getByTestId(`data-import-${mode}`));
      await fireEvent.press(screen.getByTestId(`data-import-${mode}`));
      expect(mockedPreviewImport).not.toHaveBeenCalled();
      expect(mockedApplyImport).not.toHaveBeenCalled();
    },
  );

  it('077: only the previewed mode can be applied', async () => {
    mockedPreviewImport.mockResolvedValue(validPreview('merge'));
    await renderScreen();
    await typeImportJson();
    await showPreview('merge');
    expect(screen.getByTestId('data-import-merge')).toBeEnabled();
    expect(screen.getByTestId('data-import-replace')).toBeDisabled();

    mockedPreviewImport.mockResolvedValue(validPreview('replace'));
    await showPreview('replace');
    expect(screen.getByTestId('data-import-merge')).toBeDisabled();
    expect(screen.getByTestId('data-import-replace')).toBeEnabled();
    expect(mockedApplyImport).not.toHaveBeenCalled();
  });

  it.each([
    ['a different nonempty backup', '{"otherBackup":true}'],
    ['a whitespace-only change', ' {"backup":true} '],
    ['clearing the input', ''],
  ])('077: %s invalidates the preview and Replace confirmation', async (_label, text) => {
    mockedPreviewImport.mockResolvedValue(validPreview('replace'));
    await renderScreen();
    await typeImportJson();
    await showPreview('replace');
    await fireEvent.press(screen.getByTestId('data-import-replace'));
    expect(screen.getByText(/Tap again to erase and restore/)).toBeOnTheScreen();

    await typeImportJson(text);
    expect(screen.queryByTestId('data-preview-output')).toBeNull();
    expect(screen.queryByTestId('data-message')).toBeNull();
    expect(screen.getByTestId('data-import-merge')).toBeDisabled();
    expect(screen.getByTestId('data-import-replace')).toBeDisabled();
    expect(screen.queryByText(/Tap again to erase and restore/)).toBeNull();
    expect(mockedApplyImport).not.toHaveBeenCalled();

    // Returning to the old bytes must not restore its preview or armed action.
    await typeImportJson();
    expect(screen.getByTestId('data-import-replace')).toBeDisabled();
    await showPreview('replace');
    await fireEvent.press(screen.getByTestId('data-import-replace'));
    expect(mockedApplyImport).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('data-import-replace'));
    await waitFor(() => expect(mockedApplyImport).toHaveBeenCalledTimes(1));
  });

  it.each([
    ['saved backup', 'different bytes', '{"saved":true}'],
    ['saved backup', 'the same bytes', '{"backup":true}'],
    ['picked file', 'different bytes', '{"picked":true}'],
    ['picked file', 'the same bytes', '{"backup":true}'],
  ])('077: loading a %s with %s invalidates its previous preview', async (source, _label, text) => {
    await transport.writeBackup('loaded.json', text);
    mockedPickBackupFile.mockResolvedValue({ name: 'picked.json', text });
    mockedPreviewImport.mockResolvedValue(validPreview('replace'));
    await renderScreen();
    await typeImportJson();
    await showPreview('replace');
    await fireEvent.press(screen.getByTestId('data-import-replace'));

    await fireEvent.press(screen.getByTestId(
      source === 'saved backup' ? 'data-backup-load-loaded.json' : 'data-import-from-file',
    ));
    await waitFor(() => expect(screen.getByTestId('data-message')).toHaveTextContent(/Loaded/));
    expect(screen.getByTestId('data-import-input').props.value).toBe(text);
    expect(screen.queryByTestId('data-preview-output')).toBeNull();
    expect(screen.getByTestId('data-import-merge')).toBeDisabled();
    expect(screen.getByTestId('data-import-replace')).toBeDisabled();
    expect(screen.queryByText(/Tap again to erase and restore/)).toBeNull();
    expect(mockedApplyImport).not.toHaveBeenCalled();
  });

  it('077: a captured apply callback cannot import after an edit', async () => {
    mockedPreviewImport.mockResolvedValue(validPreview('merge'));
    await renderScreen();
    await typeImportJson();
    await showPreview('merge');
    // Capture the live caller before changing its context; this bypasses the
    // newly-disabled control and pins the handler's own safety check.
    const applyPrevious = capturePressCallback('data-import-merge');
    await typeImportJson('{"changed":true}');
    await act(async () => { applyPrevious(); });
    expect(mockedPreviewImport).toHaveBeenCalledTimes(1);
    expect(mockedApplyImport).not.toHaveBeenCalled();
  });

  it('077: lossy Replace needs acknowledgement before its two confirming taps', async () => {
    const lossy = lossyPreview('replace');
    mockedPreviewImport.mockResolvedValue(lossy);
    await renderScreen();
    await typeImportJson();
    await showPreview('replace');
    expect(screen.getByTestId('data-import-replace')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('data-import-replace'));
    expect(screen.queryByText(/Tap again to erase and restore/)).toBeNull();

    const acknowledge = screen.getByTestId('data-preview-lossy-acknowledge');
    expect(acknowledge.props.accessibilityState?.selected).toBe(false);
    await fireEvent.press(acknowledge);
    expect(screen.getByTestId('data-preview-lossy-acknowledge').props.accessibilityState?.selected).toBe(true);
    expect(screen.getByTestId('data-import-replace')).toBeEnabled();
    await fireEvent.press(screen.getByTestId('data-import-replace'));
    expect(mockedApplyImport).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('data-import-replace'));
    await waitFor(() => expect(mockedApplyImport).toHaveBeenCalledWith(
      expect.anything(),
      lossy.parsed,
      'replace',
      {
        count: 2,
        summary: lossy.forwardCompatibility!.summary,
        paths: ['data.profile.streakFreezes', 'data.streakFreezeInventory'],
      },
    ));
    expect(mockedPreviewImport).toHaveBeenCalledTimes(1);
  });

  it('077: withdrawing lossy acknowledgement disarms Replace', async () => {
    mockedPreviewImport.mockResolvedValue(lossyPreview('replace'));
    await renderScreen();
    await typeImportJson();
    await showPreview('replace');
    await fireEvent.press(screen.getByTestId('data-preview-lossy-acknowledge'));
    const previousAcknowledgement = capturePressCallback('data-preview-lossy-acknowledge');
    await fireEvent.press(screen.getByTestId('data-import-replace'));
    expect(screen.getByText(/Tap again to erase and restore/)).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('data-preview-lossy-acknowledge'));
    expect(screen.getByTestId('data-import-replace')).toBeDisabled();
    expect(screen.queryByText(/Tap again to erase and restore/)).toBeNull();
    await fireEvent.press(screen.getByTestId('data-preview-lossy-acknowledge'));
    await fireEvent.press(screen.getByTestId('data-import-replace'));
    expect(mockedApplyImport).not.toHaveBeenCalled();

    // The old acknowledgement callback must not accept a fresh preview.
    await showPreview('replace');
    await act(async () => { previousAcknowledgement(); });
    expect(screen.getByTestId('data-preview-lossy-acknowledge').props.accessibilityState?.selected).toBe(false);
    expect(screen.getByTestId('data-import-replace')).toBeDisabled();
  });

  it.each(['paste', 'saved backup', 'picked file'])(
    '077: %s clears acknowledgement even if the next preview lists the same losses',
    async (source) => {
      await transport.writeBackup('loaded.json', '{"loaded":true}');
      mockedPickBackupFile.mockResolvedValue({ name: 'picked.json', text: '{"picked":true}' });
      mockedPreviewImport.mockResolvedValue(lossyPreview('merge'));
      await renderScreen();
      await typeImportJson();
      await showPreview('merge');
      await fireEvent.press(screen.getByTestId('data-preview-lossy-acknowledge'));
      expect(screen.getByTestId('data-import-merge')).toBeEnabled();

      if (source === 'paste') {
        await typeImportJson('{"changed":true}');
      } else {
        await fireEvent.press(screen.getByTestId(
          source === 'saved backup' ? 'data-backup-load-loaded.json' : 'data-import-from-file',
        ));
        await waitFor(() => expect(screen.getByTestId('data-message')).toHaveTextContent(/Loaded/));
      }
      expect(screen.queryByTestId('data-preview-lossy-acknowledge')).toBeNull();
      await showPreview('merge');
      expect(screen.getByTestId('data-preview-lossy-acknowledge').props.accessibilityState?.selected).toBe(false);
      expect(screen.getByTestId('data-import-merge')).toBeDisabled();
      expect(mockedApplyImport).not.toHaveBeenCalled();
    },
  );

  it.each(['merge', 'replace'] as const)(
    '077: a new %s preview clears the previous lossy acknowledgement while pending',
    async (mode) => {
      mockedPreviewImport.mockResolvedValue(lossyPreview('merge'));
      await renderScreen();
      await typeImportJson();
      await showPreview('merge');
      await fireEvent.press(screen.getByTestId('data-preview-lossy-acknowledge'));

      let release!: (value: ImportPreview) => void;
      mockedPreviewImport.mockReturnValue(new Promise<ImportPreview>((resolve) => { release = resolve; }));
      await fireEvent.press(screen.getByTestId(`data-preview-${mode}`));
      expect(screen.queryByTestId('data-preview-output')).toBeNull();
      expect(screen.getByTestId('data-import-merge')).toBeDisabled();
      expect(screen.getByTestId('data-import-replace')).toBeDisabled();

      const next = lossyPreview(mode);
      next.forwardCompatibility!.items = [{ kind: 'section', path: 'data.newRewards' }];
      next.forwardCompatibility!.summary = 'data.newRewards will be lost.';
      await act(async () => { release(next); });
      expect(screen.getByTestId('data-preview-lossy-warning')).toHaveTextContent(/data\.newRewards will be lost\./);
      expect(screen.getByTestId('data-preview-lossy-acknowledge').props.accessibilityState?.selected).toBe(false);
      expect(screen.getByTestId(`data-import-${mode}`)).toBeDisabled();
      expect(mockedApplyImport).not.toHaveBeenCalled();
    },
  );

  it.each([false, true])(
    '077: an edited input discards an in-flight preview (return to original bytes: %s)',
    async (returnToOriginal) => {
      let release!: (value: ImportPreview) => void;
      mockedPreviewImport.mockReturnValue(new Promise<ImportPreview>((resolve) => { release = resolve; }));
      await renderScreen();
      await typeImportJson();
      await fireEvent.press(screen.getByTestId('data-preview-merge'));
      await waitFor(() => expect(mockedPreviewImport).toHaveBeenCalledTimes(1));
      await typeImportJson('{"changedWhilePending":true}');
      if (returnToOriginal) await typeImportJson();

      await act(async () => { release(lossyPreview('merge')); });
      await waitFor(() => expect(screen.getByTestId('data-preview-merge')).toBeEnabled());
      expect(screen.queryByTestId('data-preview-output')).toBeNull();
      expect(screen.queryByTestId('data-message')).toBeNull();
      expect(screen.getByTestId('data-import-merge')).toBeDisabled();
      expect(screen.getByTestId('data-import-replace')).toBeDisabled();
      expect(mockedApplyImport).not.toHaveBeenCalled();
    },
  );

  it('077: an obsolete preview failure cannot overwrite the edited input state', async () => {
    let reject!: (error: Error) => void;
    mockedPreviewImport.mockReturnValue(new Promise<ImportPreview>((_resolve, rejectPreview) => { reject = rejectPreview; }));
    await renderScreen();
    await typeImportJson();
    await fireEvent.press(screen.getByTestId('data-preview-replace'));
    await waitFor(() => expect(mockedPreviewImport).toHaveBeenCalledTimes(1));
    await typeImportJson('{"changedWhilePending":true}');

    await act(async () => { reject(new Error('old preview failed')); });
    await waitFor(() => expect(screen.getByTestId('data-preview-replace')).toBeEnabled());
    expect(screen.queryByTestId('data-preview-output')).toBeNull();
    expect(screen.queryByTestId('data-message')).toBeNull();
    expect(mockedApplyImport).not.toHaveBeenCalled();
  });

  it('062: refuses oversized pastes before preview parsing, capped natively too', async () => {
    await renderScreen();
    await typeImportJson('x'.repeat(MAX_BACKUP_TEXT_LENGTH + 1));
    expect(screen.getByTestId('data-import-input').props.maxLength).toBe(
      MAX_BACKUP_TEXT_LENGTH,
    );

    await fireEvent.press(await screen.findByTestId('data-preview-merge'));
    const message = await screen.findByTestId('data-message');
    await waitFor(() => expect(message).toHaveTextContent(/too large/));
    expect(mockedPreviewImport).not.toHaveBeenCalled();
  });

  it('062: refuses oversized pastes on import without applying', async () => {
    await renderScreen();
    await typeImportJson('x'.repeat(MAX_BACKUP_TEXT_LENGTH + 1));

    expect(screen.getByTestId('data-import-merge')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('data-import-merge'));
    expect(mockedPreviewImport).not.toHaveBeenCalled();
    expect(mockedApplyImport).not.toHaveBeenCalled();
  });

  it('rejects an invalid backup without writing anything', async () => {
    mockedPreviewImport.mockResolvedValue({
      valid: false,
      mode: 'merge',
      meta: {} as ImportPreview['meta'],
      error: { kind: 'checksum', message: 'checksum mismatch' },
      counters: validPreview('merge').counters,
      notes: [],
    });
    await renderScreen();
    await typeImportJson('{bad json');

    await fireEvent.press(await screen.findByTestId('data-preview-merge'));

    const message = await screen.findByTestId('data-message');
    await waitFor(() => expect(message).toHaveTextContent(/checksum mismatch/));
    expect(screen.getByTestId('data-import-merge')).toBeDisabled();
    expect(screen.getByTestId('data-import-replace')).toBeDisabled();
    expect(mockedApplyImport).not.toHaveBeenCalled();
  });

  it('requires two taps to delete a saved backup', async () => {
    await transport.writeBackup('old.json', '{}');
    await renderScreen();

    // First tap only arms the destructive control.
    await fireEvent.press(await screen.findByTestId('data-backup-delete-old.json'));
    expect(await screen.findByText(/Tap to confirm/)).toBeOnTheScreen();
    expect(transport.deleteBackup).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('data-backup-delete-old.json'));
    await waitFor(() =>
      expect(transport.deleteBackup).toHaveBeenCalledWith('old.json'),
    );
    const message = await screen.findByTestId('data-message');
    expect(message).toHaveTextContent(/Deleted saved backup "old\.json"/);
  });

  it('gates the wipe behind typed DELETE confirmation', async () => {
    await renderScreen();

    await fireEvent.press(await screen.findByTestId('data-wipe-button'));
    expect(jest.mocked(wipeLocalData)).not.toHaveBeenCalled();

    await fireEvent.changeText(
      await screen.findByTestId('data-wipe-confirm'),
      'DELETE',
    );
    await waitFor(() => {
      expect(screen.getByTestId('data-wipe-confirm').props.value).toBe(
        'DELETE',
      );
    });
    await fireEvent.press(screen.getByTestId('data-wipe-button'));

    await waitFor(() => expect(jest.mocked(wipeLocalData)).toHaveBeenCalled());
    const message = await screen.findByTestId('data-message');
    expect(message).toHaveTextContent(/Saved backup files were kept/);
    // The wipe clears the profile + catalogs: the call site must restore them
    // in-process (pinned at the engine level by the progression suite).
    await waitFor(() => expect(mockedRefreshProgression).toHaveBeenCalled());
  });

  it('surfaces a mid-wipe engine failure and never claims the wipe succeeded', async () => {
    // The engine throws AFTER the confirmation gate passes: the failure must
    // surface verbatim, the success copy must not render, and the armed
    // confirmation must survive so the operator can retry.
    jest
      .mocked(wipeLocalData)
      .mockRejectedValueOnce(new Error('disk I/O error while clearing'));
    await renderScreen();

    await fireEvent.press(await screen.findByTestId('data-wipe-button'));
    await fireEvent.changeText(
      await screen.findByTestId('data-wipe-confirm'),
      'DELETE',
    );
    await waitFor(() => {
      expect(screen.getByTestId('data-wipe-confirm').props.value).toBe(
        'DELETE',
      );
    });
    await fireEvent.press(screen.getByTestId('data-wipe-button'));

    await waitFor(() =>
      expect(jest.mocked(wipeLocalData)).toHaveBeenCalledTimes(1),
    );
    const message = await screen.findByTestId('data-message');
    await waitFor(() =>
      expect(message).toHaveTextContent(
        /Wipe failed: disk I\/O error while clearing/,
      ),
    );
    expect(message).not.toHaveTextContent(/All local training data wiped/);
    // Failure path leaves the confirmation and the retry affordance intact:
    // no success-only state reset (confirm cleared / busy stuck) ran.
    expect(screen.getByTestId('data-wipe-confirm').props.value).toBe(
      'DELETE',
    );
    expect(
      screen.getByTestId('data-wipe-button').props.accessibilityState
        ?.disabled ?? false,
    ).toBe(false);
    // No automatic retry loop: still exactly one attempted wipe.
    expect(jest.mocked(wipeLocalData)).toHaveBeenCalledTimes(1);
  });

  it('offers a backup-first export inside the wipe card', async () => {
    await renderScreen();

    await fireEvent.press(await screen.findByTestId('data-wipe-export-first'));

    await waitFor(() =>
      expect(mockedExportLocalDataBundle).toHaveBeenCalled(),
    );
    const message = await screen.findByTestId('data-message');
    expect(message).toHaveTextContent(/backup-test\.json/);
  });

  it('surfaces picker cancellation without an error message', async () => {
    await renderScreen();

    await fireEvent.press(await screen.findByTestId('data-import-from-file'));
    await waitFor(() => expect(mockedPickBackupFile).toHaveBeenCalled());
    // Canceled pickers are not errors — no message card should appear.
    expect(screen.queryByTestId('data-message')).toBeNull();
  });

  it('never starts a second preview while the first is still in flight', async () => {
    // Hold the first preview open; the screen must stay busy for its duration.
    let release: (value: ImportPreview) => void = () => {};
    const pending = new Promise<ImportPreview>((resolve) => {
      release = resolve;
    });
    mockedPreviewImport.mockReturnValue(pending);
    await renderScreen();
    await typeImportJson();

    await fireEvent.press(await screen.findByTestId('data-preview-merge'));
    await waitFor(() => expect(mockedPreviewImport).toHaveBeenCalledTimes(1));

    // Fast repeat taps (different preview modes) while the first is pending:
    // neither may start another preview pass.
    await fireEvent.press(screen.getByTestId('data-preview-merge'));
    await fireEvent.press(screen.getByTestId('data-preview-replace'));
    expect(mockedPreviewImport).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('data-preview-merge').props.accessibilityState?.disabled).toBe(true);

    release(validPreview('merge'));

    // The single in-flight preview still lands and clears the busy state.
    await waitFor(() =>
      expect(screen.getByTestId('data-preview-output')).toBeOnTheScreen(),
    );
    expect(mockedPreviewImport).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(screen.getByTestId('data-preview-merge').props.accessibilityState?.disabled).toBe(false),
    );
  });

  it('allows a fresh preview after the previous one settles (guard resets)', async () => {
    mockedPreviewImport.mockResolvedValue(validPreview('merge'));
    await renderScreen();
    await typeImportJson();

    await fireEvent.press(await screen.findByTestId('data-preview-merge'));
    await waitFor(() => expect(mockedPreviewImport).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.getByTestId('data-preview-merge').props.accessibilityState?.disabled).toBe(false),
    );

    await fireEvent.press(screen.getByTestId('data-preview-merge'));
    await waitFor(() => expect(mockedPreviewImport).toHaveBeenCalledTimes(2));
  });

  it('065: emits workout-changed after replace and merge imports so mounted consumers refetch', async () => {
    const listener = jest.fn();
    const unsubscribe = onWorkoutChanged(listener);
    try {
      // Merge first (single tap).
      mockedPreviewImport.mockResolvedValue(validPreview('merge'));
      await renderScreen();
      await typeImportJson();
      await showPreview('merge');

      await fireEvent.press(await screen.findByTestId('data-import-merge'));
      await waitFor(() => expect(mockedApplyImport).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(listener).toHaveBeenCalledTimes(1));

      // Replace (two-tap destructive confirm) emits again.
      mockedPreviewImport.mockResolvedValue(validPreview('replace'));
      await showPreview('replace');
      await fireEvent.press(screen.getByTestId('data-import-replace'));
      await screen.findByText(/Tap again to erase and restore/);
      await fireEvent.press(screen.getByTestId('data-import-replace'));

      await waitFor(() => expect(mockedApplyImport).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(listener).toHaveBeenCalledTimes(2));
    } finally {
      unsubscribe();
    }
  });

  it('065: emits workout-changed only after a successful wipe', async () => {
    const listener = jest.fn();
    const unsubscribe = onWorkoutChanged(listener);
    try {
      await renderScreen();
      await fireEvent.changeText(
        await screen.findByTestId('data-wipe-confirm'),
        'DELETE',
      );
      await waitFor(() => {
        expect(screen.getByTestId('data-wipe-confirm').props.value).toBe(
          'DELETE',
        );
      });

      // A failed wipe must not tell mounted consumers their rows are gone.
      jest
        .mocked(wipeLocalData)
        .mockRejectedValueOnce(new Error('disk I/O error while clearing'));
      await fireEvent.press(screen.getByTestId('data-wipe-button'));
      await waitFor(() =>
        expect(jest.mocked(wipeLocalData)).toHaveBeenCalledTimes(1),
      );
      await screen.findByText(/Wipe failed: disk I\/O error while clearing/);
      expect(listener).not.toHaveBeenCalled();

      await fireEvent.press(screen.getByTestId('data-wipe-button'));
      await waitFor(() =>
        expect(jest.mocked(wipeLocalData)).toHaveBeenCalledTimes(2),
      );
      await waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
    } finally {
      unsubscribe();
    }
  });
});

/**
 * 072: Data Management must tell "no backups" apart from "could not read the
 * backups".
 *
 * Before this, a read that THREW set `loaded: true` with the empty fallback,
 * and the screen rendered "No saved backups yet" — telling a user who may have
 * six backups on disk that they have none, and inviting them to export or
 * delete on the strength of a failure. The empty state is now unreachable
 * without a successful read that returned nothing.
 */
describe('data-management honest read states (072)', () => {
  it('shows a loading skeleton, not the empty state, while the read is in flight', async () => {
    let release!: (names: string[]) => void;
    const gate = new Promise<string[]>((resolve) => {
      release = resolve;
    });
    mockedFileTransport.createFileBackupTransport().listBackups.mockImplementation(() => gate);
    await renderScreen();
    await waitFor(() =>
      expect(mockedFileTransport.createFileBackupTransport().listBackups).toHaveBeenCalled(),
    );
    expect(screen.getByTestId('data-saved-backups-loading')).toBeTruthy();
    // The empty state must be unreachable while a read is in flight.
    expect(screen.queryByTestId('data-saved-backups-empty')).toBeNull();
    await act(async () => {
      release([]);
    });
  });

  it('shows a failure state with a retry, and never the empty state, when the read throws', async () => {
    mockedFileTransport.createFileBackupTransport().listBackups.mockRejectedValue(new Error('storage unavailable'));
    await expectConsoleNoise(/\[useDbData\].*load failed/, async () => {
      await renderScreen();
      await waitFor(() => expect(screen.getByTestId('data-saved-backups-error')).toBeTruthy());
    });
    // The critical assertion: the failure is NOT dressed as an empty folder.
    expect(screen.queryByTestId('data-saved-backups-empty')).toBeNull();
    expect(screen.queryByText(/No saved backups yet/)).toBeNull();
    // ...and the user is told why, and given a way out.
    expect(screen.getByText(/Could not read your saved backups/)).toBeTruthy();
    expect(screen.getByText(/may still be there/)).toBeTruthy();
    expect(screen.getByTestId('data-saved-backups-retry')).toBeTruthy();
  });

  it('re-runs the read when the retry control is pressed', async () => {
    mockedFileTransport.createFileBackupTransport().listBackups.mockRejectedValueOnce(new Error('transient'));
    await expectConsoleNoise(/\[useDbData\].*load failed/, async () => {
      await renderScreen();
      await waitFor(() => expect(screen.getByTestId('data-saved-backups-retry')).toBeTruthy());
      const before = mockedFileTransport.createFileBackupTransport().listBackups.mock.calls.length;
      mockedFileTransport
        .createFileBackupTransport()
        .listBackups.mockResolvedValue(['brain-training-backup_2026-09-30_09-00-00.json']);
      await fireEvent.press(screen.getByTestId('data-saved-backups-retry'));
      // A retry that does not re-run the read would leave the user tapping a
      // button that does nothing. Compared against the count at press time
      // rather than an absolute number, because the mock is file-scoped.
      await waitFor(() =>
        expect(
          mockedFileTransport.createFileBackupTransport().listBackups.mock.calls.length,
        ).toBeGreaterThan(before),
      );
      await waitFor(() =>
        expect(
          screen.getByTestId('data-backup-load-brain-training-backup_2026-09-30_09-00-00.json'),
        ).toBeTruthy(),
      );
    });
  });

  it('shows the empty state only after a successful read that returned nothing', async () => {
    mockedFileTransport.createFileBackupTransport().listBackups.mockResolvedValue([]);
    await renderScreen();
    await waitFor(() => expect(screen.getByTestId('data-saved-backups-empty')).toBeTruthy());
    expect(screen.queryByTestId('data-saved-backups-error')).toBeNull();
  });

  it('loads a legacy hidden backup for preview without deleting or applying it', async () => {
    const name = '.training.json.prev';
    const text = '{"hiddenBackup":true}';
    transport.listStrandedArtifacts.mockResolvedValue([name]);
    transport.readStrandedArtifact.mockResolvedValue(text);
    await renderScreen();
    await fireEvent.press(await screen.findByTestId(`data-stranded-load-${name}`));
    await ensureAdvancedJsonExpanded();
    expect(screen.getByTestId('data-import-input')).toHaveProp('value', text);
    expect(transport.readStrandedArtifact).toHaveBeenCalledWith(name);
    expect(transport.deleteStrandedArtifact).not.toHaveBeenCalled();
    expect(mockedApplyImport).not.toHaveBeenCalled();
    expect(screen.getByTestId('data-import-replace')).toBeDisabled();
  });

  it.each([false, true])('refreshes hidden-file inventory only after successful deletion (failure=%s)', async (fails) => {
    let files = ['.orphan.prev'];
    transport.listStrandedArtifacts.mockImplementation(async () => files);
    transport.deleteStrandedArtifact.mockImplementation(async () => {
      if (fails) throw new Error('delete denied');
      files = [];
    });
    await renderScreen();
    const button = await screen.findByTestId('data-stranded-delete-.orphan.prev');
    await fireEvent.press(button);
    await fireEvent.press(screen.getByTestId('data-stranded-delete-.orphan.prev'));
    await screen.findByText(fails ? /Could not remove.*delete denied/ : /Removed hidden file/);
    await waitFor(() => expect(screen.queryByTestId('data-stranded-artifacts') !== null).toBe(fails));
  });

  it('a stranded-artifact read FAILURE is reported, never shown as none found', async () => {
    // D10 (audit 2026-10-02): the stranded consumer discarded status/error, so
    // a failed read rendered identically to "no stranded files" — the exact
    // dishonesty the rest of the screen removes. A user whose only backup copy
    // is stuck must see the failure and get a retry.
    mockedFileTransport.createFileBackupTransport().listBackups.mockResolvedValue([]);
    const transport = mockedFileTransport.createFileBackupTransport();
    transport.listStrandedArtifacts.mockRejectedValue(
      new Error('stranded scan unavailable'),
    );
    await expectConsoleNoise(/\[useDbData\].*load failed/, async () => {
      await renderScreen();
      await waitFor(() => expect(screen.getByTestId('data-stranded-error')).toBeTruthy());
    });
    expect(screen.queryByTestId('data-stranded-artifacts')).toBeNull();
    expect(screen.getByTestId('data-stranded-retry')).toBeTruthy();
    // Recovery: the retry re-runs the scan and the banner reflects real data.
    transport.listStrandedArtifacts.mockResolvedValue(['.orphan.prev']);
    await fireEvent.press(screen.getByTestId('data-stranded-retry'));
    await waitFor(() => expect(screen.getByTestId('data-stranded-artifacts')).toBeTruthy());
  });

  it('hides the counts hero and shows a retry when the counts read fails', async () => {
    mockedFileTransport.createFileBackupTransport().listBackups.mockResolvedValue([]);
    jest.mocked(countLocalData).mockRejectedValueOnce(new Error('counts unavailable'));
    await expectConsoleNoise(/\[useDbData\].*load failed/, async () => {
      await renderScreen();
      await waitFor(() => expect(screen.getByTestId('data-counts-error')).toBeTruthy());
    });
    // The storage hero is built from the zeroed fallback; showing it on a
    // failure asserts "0 sessions" to a user who may have thousands.
    expect(screen.queryByTestId('data-counts-hero')).toBeNull();
    expect(screen.queryByTestId('data-counts')).toBeNull();
    expect(screen.getByTestId('data-counts-retry')).toBeTruthy();
  });

  it('087: collapses raw JSON text behind Advanced: JSON text by default', async () => {
    await renderScreen();

    const toggle = await screen.findByTestId('data-advanced-json-toggle');
    expect(toggle.props.accessibilityState?.expanded).toBe(false);
    expect(screen.queryByTestId('data-import-input')).toBeNull();

    // Exporting still saves the file and offers Share while keeping raw JSON collapsed.
    await fireEvent.press(screen.getByTestId('data-export-button'));
    await screen.findByTestId('data-export-share-backup-test.json');
    expect(screen.queryByTestId('data-export-output')).toBeNull();

    // Expanding the disclosure reveals both raw JSON paste and exported JSON text.
    await fireEvent.press(toggle);
    expect(screen.getByTestId('data-advanced-json-toggle').props.accessibilityState?.expanded).toBe(true);
    expect(screen.getByTestId('data-import-input')).toBeOnTheScreen();
    expect(screen.getByTestId('data-export-output')).toBeOnTheScreen();
  });

  it('uses an accurate Back navigation label and triggers browser download on web export', async () => {
    const originalOs = Platform.OS;
    transport.__resetStore();
    mockedShareBackupFile.mockClear();
    mockedShareBackupFile.mockResolvedValue(true);
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
    try {
      await renderScreen();
      const back = screen.getByTestId('data-management-back');
      expect(back.props.accessibilityLabel).toBe('Go back');
      expect(screen.queryByText('Profile')).toBeNull();

      await fireEvent.press(await screen.findByTestId('data-export-button'));
      await waitFor(() =>
        expect(mockedShareBackupFile).toHaveBeenCalledWith('backup-test.json'),
      );
      expect(await screen.findByTestId('data-message')).toHaveTextContent(
        /Downloaded backup-test\.json and saved in this browser/,
      );

      // Web copy across wipe, privacy, truncated export preview, and replace preview
      // must use browser/download terminology instead of phone/share-sheet wording.
      expect(screen.getByTestId('data-wipe-card')).toHaveTextContent(/in this browser/i);
      expect(screen.getByTestId('data-wipe-card')).not.toHaveTextContent(/on this phone/i);

      const privacyCard = screen.getByTestId('data-privacy');
      expect(privacyCard).toHaveTextContent(/in this browser/i);
      expect(privacyCard).toHaveTextContent(/browser download/i);
      expect(privacyCard).not.toHaveTextContent(/share sheet/i);
      expect(privacyCard).not.toHaveTextContent(/this phone|Android|iPhone/i);

      // Expand advanced JSON and verify truncated export note + replace preview warning.
      await fireEvent.press(screen.getByTestId('data-advanced-json-toggle'));
      expect(screen.getByTestId('data-export-output')).toHaveTextContent(/download the file/i);
      expect(screen.getByTestId('data-export-output')).not.toHaveTextContent(/share the file/i);

      mockedPreviewImport.mockResolvedValue(validPreview('replace'));
      await typeImportJson('{"format":"brain-training-backup"}');
      await fireEvent.press(screen.getByTestId('data-preview-replace'));
      const previewOut = await screen.findByTestId('data-preview-output');
      expect(previewOut).toHaveTextContent(/in this browser before restoring/i);
      expect(previewOut).not.toHaveTextContent(/on this phone/i);
    } finally {
      Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
    }
  });
});
