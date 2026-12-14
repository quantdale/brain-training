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
import { refreshProgression } from '@/progression';
import {
  progressionFocusSyncDue,
  progressionInputFingerprint,
  runProgressionSync,
} from '@/progression/focus-sync';
import { collectClaimableRewards } from '@/rewards/inbox';
import { readCoveredDates, type StreakInventory } from '@/streaks';
import { readInventory } from '@/streaks/inventory';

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
  readonly blitzBest: number;
  readonly blitzBestStreak: number;
  readonly claimableCount: number;
  readonly streakInventory: StreakInventory;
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
  blitzBest: 0,
  blitzBestStreak: 0,
  claimableCount: 0,
  streakInventory: { freeze: 0, shield: 0, recovery: 0 },
};

function readNumberSetting(settings: Record<string, unknown> | undefined, key: string): number {
  const val = settings?.[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : 0;
}

async function loadBrioJournal(db: AppDatabase): Promise<BrioJournalData> {
  const now = Date.now();
  const nowDate = new Date(now);
  const [ratings, recent, balance, xp, awards, dates, profile, inbox] = await Promise.all([
    db.ratings.getRatings(),
    db.sessions.listRecent(60, now),
    db.ledger.getBalance(),
    db.sessions.getTotalXp(now),
    db.xpAwards.getTotalAwardedXp(now),
    db.sessions.getDistinctActivityDates(now),
    db.profile.get(),
    collectClaimableRewards(db, nowDate).catch(() => []),
  ]);

  const fingerprint = progressionInputFingerprint(recent[0] ?? null);
  if (progressionFocusSyncDue(now, fingerprint)) {
    void runProgressionSync((d) => refreshProgression(db, d), nowDate, fingerprint).catch(() => {});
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

  const totalFromRatings = ratings.reduce((sum, r) => sum + (r.sessions ?? 0), 0);

  return {
    ratings,
    recentGameIds: recent.map((x) => x.gameId),
    balance,
    xp: xp + awards,
    dates,
    covered: readCoveredDates(profileSettings),
    recent,
    totalSessions: Math.max(recent.length, totalFromRatings),
    blitzBest,
    blitzBestStreak,
    claimableCount: inbox.length,
    streakInventory: readInventory(profileSettings),
  };
}

export function useBrioJournal() {
  const [revision, setRevision] = useState(0);
  useFocusEffect(
    useCallback(() => {
      setRevision((x) => x + 1);
    }, []),
  );
  return useDbData(loadBrioJournal, [revision], EMPTY_JOURNAL, {
    label: 'brio-journal',
    keepPreviousData: true,
  });
}
