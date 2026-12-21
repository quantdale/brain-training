/**
 * BRIO — Unified Local SQLite Journal Reader.
 *
 * Preserves 100% compatibility with the canonical offline SQLite database
 * (ratings, sessions, currency ledger, XP awards, streaks, claimable rewards,
 * streak protection inventory, and settings).
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import type { AppDatabase, DomainRating } from '@/db';
import { useDbData } from '@/hooks/use-db-data';
import {
  computeMastery,
  type MasteryInput,
  type MasterySummary,
} from '@/mastery/engine';
import { refreshProgression } from '@/progression';
import {
  progressionFocusSyncDue,
  progressionInputFingerprint,
  runProgressionSync,
} from '@/progression/focus-sync';
import { collectClaimableRewards } from '@/rewards/inbox';
import { readCoveredDates, type StreakInventory } from '@/streaks';
import { readInventory } from '@/streaks/inventory';

const DAILY_COUNTS_WINDOW_MS = 91 * 24 * 60 * 60 * 1000;

export interface BrioJournalData {
  readonly ratings: DomainRating[];
  readonly recentGameIds: string[];
  readonly balance: number;
  readonly xp: number;
  readonly dates: string[];
  readonly covered: string[];
  readonly recent: {
    id: string;
    gameId: string;
    normalizedResult: number;
    completedAt: number;
    xp?: number;
  }[];
  readonly totalSessions: number;
  readonly gameCounts: Record<string, number>;
  readonly dailyCounts: Record<string, number>;
  readonly loadedAt: number;
  readonly blitzBest: number;
  readonly blitzBestStreak: number;
  readonly blitzEndlessBest: number;
  readonly claimableCount: number;
  readonly streakInventory: StreakInventory;
  readonly favoriteGameIds?: readonly string[];
  readonly masteryByGame?: Readonly<Record<string, MasterySummary>>;
}

const EMPTY_JOURNAL: BrioJournalData = {
  ratings: [],
  recentGameIds: [],
  balance: 0,
  xp: 0,
  dates: [],
  covered: [],
  recent: [],
  totalSessions: 0,
  gameCounts: {},
  dailyCounts: {},
  loadedAt: 0,
  blitzBest: 0,
  blitzBestStreak: 0,
  blitzEndlessBest: 0,
  claimableCount: 0,
  streakInventory: { freeze: 0, shield: 0, recovery: 0 },
  favoriteGameIds: [],
  masteryByGame: {},
};

function readNumberSetting(settings: Record<string, unknown> | undefined, key: string): number {
  const val = settings?.[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : 0;
}

async function loadBrioJournal(db: AppDatabase): Promise<BrioJournalData> {
  const now = Date.now();
  const nowDate = new Date(now);
  const [
    ratings,
    recent,
    totalSessions,
    gameCounts,
    dailyRows,
    balance,
    xp,
    awards,
    dates,
    profile,
    favoriteGameIds,
    masteryInputs,
  ] = await Promise.all([
    db.ratings.getRatings(),
    db.sessions.listRecent(60, now),
    db.sessions.getCount(now),
    db.sessions.getGameIdCounts(now),
    db.sessions.getDailySessionCounts({
      fromMs: now - DAILY_COUNTS_WINDOW_MS,
      toMs: now,
      dayBoundary: 'local',
    }),
    db.ledger.getBalance(),
    db.sessions.getTotalXp(now),
    db.xpAwards.getTotalAwardedXp(now),
    db.sessions.getDistinctActivityDates(now),
    db.profile.get(),
    typeof db.favorites?.listFavoriteGameIds === 'function'
      ? db.favorites.listFavoriteGameIds().catch(() => [] as string[])
      : Promise.resolve([] as string[]),
    typeof db.sessions?.getMasteryInputs === 'function'
      ? db.sessions.getMasteryInputs(now).catch(() => [] as MasteryInput[])
      : Promise.resolve([] as MasteryInput[]),
  ]);

  const masteryByGame: Record<string, MasterySummary> = {};
  for (const input of masteryInputs) {
    masteryByGame[input.gameId] = computeMastery(input);
  }

  const fingerprint = progressionInputFingerprint(recent[0] ?? null);
  if (progressionFocusSyncDue(now, fingerprint)) {
    await runProgressionSync((d) => refreshProgression(db, d), nowDate, fingerprint).catch(() => {});
  }
  const inbox = await collectClaimableRewards(db, nowDate).catch(() => []);

  const dailyCounts: Record<string, number> = {};
  for (const row of dailyRows) {
    if (row.day) {
      dailyCounts[row.day] = row.count;
    }
  }

  const profileSettings = (profile?.settings ?? {}) as Record<string, unknown>;
  const blitzBest = Math.max(
    readNumberSetting(profileSettings, 'brioBlitzBestScore'),
    readNumberSetting(profileSettings, 'prismFlowBestScore'),
  );
  const blitzBestStreak = Math.max(
    readNumberSetting(profileSettings, 'brioBlitzBestStreak'),
    readNumberSetting(profileSettings, 'prismFlowBestStreak'),
  );
  const blitzEndlessBest = readNumberSetting(profileSettings, 'brioEndlessBestScore');

  return {
    ratings,
    recentGameIds: recent.map((x) => x.gameId),
    balance,
    xp: xp + awards,
    dates,
    covered: readCoveredDates(profileSettings),
    recent,
    totalSessions,
    gameCounts,
    dailyCounts,
    loadedAt: now,
    blitzBest,
    blitzBestStreak,
    blitzEndlessBest,
    claimableCount: inbox.length,
    streakInventory: readInventory(profileSettings),
    favoriteGameIds,
    masteryByGame,
  };
}

export function useBrioJournal() {
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => {
    setRevision((x) => x + 1);
  }, []);
  useFocusEffect(refresh);
  const result = useDbData(loadBrioJournal, [revision], EMPTY_JOURNAL, {
    label: 'brio-journal',
    keepPreviousData: true,
  });
  return { ...result, refresh };
}
