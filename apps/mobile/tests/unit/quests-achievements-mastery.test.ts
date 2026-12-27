import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  LONGTERM_PERIOD_KEY,
  isoWeekKey,
  localDateKey,
  periodKeyFor,
} from '@/quests/period';
import { evaluateQuests, evaluateQuestsForDate } from '@/quests/evaluate';
import type { QuestDefinition } from '@/quests/types';
import {
  evaluateAchievementProgress,
  evaluateAchievements,
} from '@/achievements/evaluate';
import type { AchievementDef } from '@/achievements/types';
import { computeMastery } from '@/mastery/engine';

describe('Quest period keys & evaluation', () => {
  it('computes ISO week year boundaries accurately and rejects invalid dates', () => {
    // 2025-12-29 is Monday of ISO week 2026-W01 (Thursday is 2026-01-01)
    assert.equal(periodKeyFor('weekly', '2025-12-29'), '2026-W01');
    assert.equal(isoWeekKey(new Date(2025, 11, 29)), '2026-W01');
    // 2020-12-31 is Thursday of ISO week 2020-W53
    assert.equal(periodKeyFor('weekly', '2020-12-31'), '2020-W53');
    assert.equal(periodKeyFor('daily', '2026-08-21'), '2026-08-21');
    assert.equal(periodKeyFor('longterm', '2026-08-21'), LONGTERM_PERIOD_KEY);
    assert.equal(localDateKey(new Date(2026, 7, 5)), '2026-08-05');

    assert.throws(() => periodKeyFor('daily', '2026-02-30'));
    assert.throws(() => periodKeyFor('weekly', 'not-a-date'));
  });

  it('filters daily/weekly sessions by local date and uses lifetime totals for longterm quests', () => {
    const defs: QuestDefinition[] = [
      {
        id: 'd-sessions',
        kind: 'daily',
        title: 'Daily 2',
        description: 'Play 2 sessions today',
        criteria: { type: 'session-count', goal: 2 },
        reward: { xp: 25, coins: 5 },
        version: 1,
      },
      {
        id: 'w-memory',
        kind: 'weekly',
        title: 'Weekly Memory',
        description: 'Play 2 Memory games this week',
        criteria: { type: 'domain-sessions', domain: 'Memory', goal: 2 },
        reward: { xp: 50, coins: 10 },
        version: 1,
      },
      {
        id: 'lt-xp',
        kind: 'longterm',
        title: 'Lifetime XP',
        description: 'Earn 1000 XP',
        criteria: { type: 'earn-xp', goal: 1000 },
        reward: { xp: 100, coins: 20 },
        version: 1,
      },
    ];

    const today = '2026-08-19'; // Wednesday of 2026-W34
    const snapshot = {
      sessions: [
        { completedAt: 1, completedLocalDate: '2026-08-19', gameId: 'g1', domain: 'Memory', xp: 40 },
        { completedAt: 2, completedLocalDate: '2026-08-17', gameId: 'g1', domain: 'Memory', xp: 40 }, // Monday same week
        { completedAt: 3, completedLocalDate: '2026-08-10', gameId: 'g2', domain: 'Memory', xp: 40 }, // Previous week
      ],
      lifetime: { sessionCount: 50, totalXp: 1200 },
    };

    const evals = evaluateQuestsForDate(defs, snapshot, today);
    assert.deepEqual(
      evals.map((e) => ({ id: e.questId, progress: e.progress, completed: e.completed })),
      [
        { id: 'd-sessions', progress: 1, completed: false },
        { id: 'w-memory', progress: 2, completed: true },
        { id: 'lt-xp', progress: 1200, completed: true },
      ],
    );

    const viaDate = evaluateQuests(defs, snapshot, new Date(2026, 7, 19, 14, 0, 0));
    assert.deepEqual(viaDate, evals);
  });
});

describe('Achievement evaluator & Mastery ladder', () => {
  it('evaluates achievement criteria accurately and clamps progress ratio to [0, 1]', () => {
    const defs: AchievementDef[] = [
      {
        id: 'a-sessions',
        title: '10 Sessions',
        description: 'Complete 10 sessions',
        category: 'Milestone',
        tier: 'bronze',
        criteria: { type: 'session-count', goal: 10 },
        rewardXp: 50,
        rewardCurrency: 10,
        version: 1,
      },
      {
        id: 'a-streak',
        title: '7-Day Streak',
        description: 'Reach a 7-day streak',
        category: 'Milestone',
        tier: 'silver',
        criteria: { type: 'longest-streak', goal: 7 },
        rewardXp: 50,
        rewardCurrency: 10,
        version: 1,
      },
      {
        id: 'a-workouts',
        title: '3 Workouts',
        description: 'Complete 3 workouts',
        category: 'Milestone',
        tier: 'bronze',
        criteria: { type: 'workout-completions', goal: 3 },
        rewardXp: 50,
        rewardCurrency: 10,
        version: 1,
      },
    ];

    const snapshot = {
      sessionCount: 15,
      totalXp: 500,
      longestStreak: 4,
      workoutsCompleted: 3,
    };

    assert.deepEqual(evaluateAchievements(defs, snapshot), ['a-sessions', 'a-workouts']);
    const over = evaluateAchievementProgress(defs[0], snapshot);
    assert.equal(over.completed, true);
    assert.equal(over.ratio, 1);

    const partial = evaluateAchievementProgress(defs[1], snapshot);
    assert.equal(partial.completed, false);
    assert.ok(partial.ratio > 0.5 && partial.ratio < 0.6);
  });

  it('classifies all 6 mastery tiers strictly by volume and difficulty evidence', () => {
    const base = {
      gameId: 'memory-canary',
      sessions: 0,
      bestNormalized: 0,
      avgNormalized: 0,
      hardStrong: 0,
      expertStrong: 0,
      lastCompletedAt: 0,
    };

    assert.equal(computeMastery(base).tier, 'unplayed');
    // Volume gate: 4 perfect Expert sessions still stay in 'learning' (< 5 sessions)
    assert.equal(
      computeMastery({ ...base, sessions: 4, bestNormalized: 1, avgNormalized: 1, expertStrong: 4 }).tier,
      'learning',
    );
    // Floor gate: 10 sessions with best < 0.5 stays 'learning'
    assert.equal(
      computeMastery({ ...base, sessions: 10, bestNormalized: 0.49, avgNormalized: 0.4 }).tier,
      'learning',
    );
    assert.equal(
      computeMastery({ ...base, sessions: 5, bestNormalized: 0.6, avgNormalized: 0.55 }).tier,
      'developing',
    );
    assert.equal(
      computeMastery({ ...base, sessions: 6, bestNormalized: 0.7, avgNormalized: 0.62, hardStrong: 2 }).tier,
      'proficient',
    );
    assert.equal(
      computeMastery({ ...base, sessions: 8, bestNormalized: 0.75, avgNormalized: 0.72 }).tier,
      'proficient',
    );
    assert.equal(
      computeMastery({ ...base, sessions: 6, bestNormalized: 0.75, avgNormalized: 0.68, expertStrong: 1 }).tier,
      'advanced',
    );
    const mastered = computeMastery({
      ...base,
      sessions: 10,
      bestNormalized: 0.85,
      avgNormalized: 0.78,
      expertStrong: 2,
    });
    assert.equal(mastered.tier, 'mastered');
    assert.equal(mastered.rank, 5);
    assert.equal(mastered.nextMilestone, null);
  });
});
