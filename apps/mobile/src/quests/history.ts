import type { QuestProgress } from '@/db';

export interface QuestHistorySummary {
  questId: string;
  periodsPlayed: number;
  completions: number;
  claims: number;
  lastCompletedPeriod: string | null;
  lastClaimedPeriod: string | null;
}

export function summarizeQuestHistory(
  rows: readonly QuestProgress[],
): Map<string, QuestHistorySummary> {
  const summaries = new Map<string, QuestHistorySummary>();
  for (const row of rows) {
    let summary = summaries.get(row.questId);
    if (!summary) {
      summary = {
        questId: row.questId,
        periodsPlayed: 0,
        completions: 0,
        claims: 0,
        lastCompletedPeriod: null,
        lastClaimedPeriod: null,
      };
      summaries.set(row.questId, summary);
    }
    summary.periodsPlayed += 1;
    if (row.completedAt !== null) {
      summary.completions += 1;
      if (
        summary.lastCompletedPeriod === null ||
        row.period > summary.lastCompletedPeriod
      ) {
        summary.lastCompletedPeriod = row.period;
      }
    }
    if (row.claimedAt !== null) {
      summary.claims += 1;
      if (summary.lastClaimedPeriod === null || row.period > summary.lastClaimedPeriod) {
        summary.lastClaimedPeriod = row.period;
      }
    }
  }
  return summaries;
}
