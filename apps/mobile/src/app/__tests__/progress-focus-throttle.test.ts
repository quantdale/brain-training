/** The current Atlas journal reloads on focus; only progression writes are
 * throttled. Exercise the real shared reader and gate so a new completion,
 * restore, or day change cannot be hidden behind an obsolete route helper. */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { useBrioJournal } from '@/brio/data';
import type { AppDatabase, GameSessionRecord } from '@/db';
import { refreshProgression } from '@/progression';
import { resetProgressionFocusSyncForTests } from '@/progression/focus-sync';
import { expectConsoleNoise } from '@/test-utils';

let mockOnFocus: (() => void) | undefined;
let mockNow = new Date(2026, 11, 19, 12).getTime();
let mockXp = 120;
let mockRecent: GameSessionRecord[] = [];
let mockReadError = false;
let mockDb: AppDatabase;

jest.mock('expo-router', () => ({
  useFocusEffect: (onFocus: () => void) => { mockOnFocus = onFocus; },
}));
jest.mock('@/db', () => ({
  ...(jest.requireActual('@/db') as Record<string, unknown>),
  getDb: () => mockDb,
}));
jest.mock('@/progression', () => ({
  ...(jest.requireActual('@/progression') as Record<string, unknown>),
  refreshProgression: jest.fn(async () => ({ sessions: [], lifetime: { sessionCount: 0, totalXp: 0 } })),
}));
jest.mock('@/rewards/inbox', () => ({ collectClaimableRewards: jest.fn(async () => []) }));

function session(id: string, completedAt: number): GameSessionRecord {
  return { id, completedAt, gameId: 'memory', normalizedResult: 0.8, xp: 20 } as GameSessionRecord;
}

async function openJournal() {
  const hook = await renderHook(() => useBrioJournal());
  await waitFor(() => expect(hook.result.current.status).toBe('success'));
  return hook;
}

async function focus() {
  expect(mockOnFocus).toBeDefined();
  await act(async () => { mockOnFocus!(); });
}

beforeEach(() => {
  jest.clearAllMocks();
  resetProgressionFocusSyncForTests();
  mockOnFocus = undefined;
  mockNow = new Date(2026, 11, 19, 12).getTime();
  mockXp = 120;
  mockReadError = false;
  mockRecent = [session('session-1', mockNow - 1000)];
  jest.spyOn(Date, 'now').mockImplementation(() => mockNow);
  mockDb = {
    ratings: { getRatings: async () => [] },
    sessions: {
      listRecent: jest.fn(async () => mockRecent),
      getCount: async () => mockRecent.length,
      getGameIdCounts: async () => ({}),
      getDailySessionCounts: async () => [],
      getTotalXp: async () => { if (mockReadError) throw new Error('journal read failed'); return mockXp; },
      getDistinctActivityDates: async () => [],
    },
    ledger: { getBalance: async () => 12 },
    xpAwards: { getTotalAwardedXp: async () => 0 },
    profile: { get: async () => ({ settings: {} }) },
  } as unknown as AppDatabase;
});
afterEach(() => { jest.restoreAllMocks(); });

describe('Atlas shared journal focus refresh', () => {
  it('loads persisted data and syncs progression on first entry', async () => {
    const { result } = await openJournal();
    expect(result.current.data).toMatchObject({ xp: 120, balance: 12, totalSessions: 1 });
    expect(refreshProgression).toHaveBeenCalledTimes(1);
  });

  it('refreshes journal reads on a rapid focus bounce while deduplicating progression', async () => {
    const { result } = await openJournal();
    mockNow += 100;
    mockXp = 130;
    await focus();
    await waitFor(() => expect(result.current.data.xp).toBe(130));
    expect(mockDb.sessions.listRecent).toHaveBeenCalledTimes(2);
    expect(refreshProgression).toHaveBeenCalledTimes(1);
  });

  it('syncs progression once the bounded interval expires', async () => {
    await openJournal();
    mockNow += 5001;
    await focus();
    await waitFor(() => expect(refreshProgression).toHaveBeenCalledTimes(2));
  });

  it('refreshes after a backward clock correction with the same newest session', async () => {
    await openJournal();
    mockNow -= 1;
    await focus();
    await waitFor(() => expect(refreshProgression).toHaveBeenCalledTimes(2));
  });

  it('refreshes progression across local midnight inside the interval', async () => {
    const midnight = new Date(2026, 11, 20).getTime();
    mockNow = midnight - 20;
    await openJournal();
    mockNow = midnight;
    await focus();
    await waitFor(() => expect(refreshProgression).toHaveBeenCalledTimes(2));
  });

  it('observes a new completion and syncs inside the interval', async () => {
    const { result } = await openJournal();
    mockNow += 100;
    mockRecent = [session('session-2', mockNow)];
    mockXp = 140;
    await focus();
    await waitFor(() => expect(result.current.data.recent[0]?.id).toBe('session-2'));
    expect(result.current.data.xp).toBe(140);
    expect(refreshProgression).toHaveBeenCalledTimes(2);
  });

  it('reconciles a disappeared newest session after restore rather than retaining it', async () => {
    const { result } = await openJournal();
    mockNow += 100;
    mockRecent = [];
    mockXp = 0;
    await focus();
    await waitFor(() => expect(result.current.data.recent).toEqual([]));
    expect(result.current.data).toMatchObject({ xp: 0, totalSessions: 0 });
    expect(refreshProgression).toHaveBeenCalledTimes(2);
  });

  it('does not resync an unchanged empty account on every focus', async () => {
    mockRecent = [];
    await openJournal();
    mockNow += 100;
    await focus();
    expect(mockDb.sessions.listRecent).toHaveBeenCalledTimes(2);
    expect(refreshProgression).toHaveBeenCalledTimes(1);
  });

  it('reports failed refreshes while retaining observed data and recovers through retry', async () => {
    const { result } = await openJournal();
    mockReadError = true;
    await expectConsoleNoise(/\[useDbData\] brio-journal load failed/, async () => {
      await focus();
      await waitFor(() => expect(result.current.failed).toBe(true));
    });
    expect(result.current.data.xp).toBe(120);
    expect(result.current.hasData).toBe(true);
    mockReadError = false;
    mockXp = 150;
    await act(async () => { result.current.retry(); });
    await waitFor(() => expect(result.current.status).toBe('success'));
    expect(result.current.data.xp).toBe(150);
  });
});
