/**
 * CORTEX — Shared SQLite journal reader for Today, Explore, Atlas, and Studio.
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
import { readCoveredDates } from '@/streaks';

export interface CortexJournalData {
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
}

const EMPTY_JOURNAL: CortexJournalData = {
  ratings: [],
  recentGameIds: [],
  balance: 0,
  xp: 0,
  dates: [],
  covered: [],
  recent: [],
  totalSessions: 0,
};

async function loadCortexJournal(db: AppDatabase): Promise<CortexJournalData> {
  const now = Date.now();
  const [ratings, recent, balance, xp, awards, dates, profile] = await Promise.all([
    db.ratings.getRatings(),
    db.sessions.listRecent(30, now),
    db.ledger.getBalance(),
    db.sessions.getTotalXp(now),
    db.xpAwards.getTotalAwardedXp(now),
    db.sessions.getDistinctActivityDates(now),
    db.profile.get(),
  ]);
  const fingerprint = progressionInputFingerprint(recent[0] ?? null);
  if (progressionFocusSyncDue(now, fingerprint)) {
    void runProgressionSync((d) => refreshProgression(db, d), new Date(now), fingerprint).catch(() => {});
  }
  return {
    ratings,
    recentGameIds: recent.map((x) => x.gameId),
    balance,
    xp: xp + awards,
    dates,
    covered: readCoveredDates(profile?.settings ?? {}),
    recent,
    totalSessions: recent.length,
  };
}

export function useCortexJournal() {
  const [revision, setRevision] = useState(0);
  useFocusEffect(
    useCallback(() => {
      setRevision((x) => x + 1);
    }, []),
  );
  return useDbData(loadCortexJournal, [revision], EMPTY_JOURNAL, {
    label: 'cortex-journal',
    keepPreviousData: true,
  });
}
