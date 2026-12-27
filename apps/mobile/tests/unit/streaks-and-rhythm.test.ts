import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LOGICAL_DAY_ROLLOVER_HOUR,
  EARNED_GRACE_MIN_RUN,
  daysBetween,
  effectiveCurrent,
  logicalDateKey,
  nextDate,
  previousDate,
  reconstructStreak,
  streakRhythmStatus,
  toUtcDate,
} from '@/streaks/reconstruct';
import {
  FREEZE_COST_COINS,
  FREEZE_MAX_PER_PERIOD,
  RECOVERY_MAX_STREAK_RESTORE_DAYS,
  applyFreeze,
  applyFreezeToSettings,
  applyRecovery,
  applyShieldToSettings,
  canApplyFreeze,
  canApplyRecovery,
  canApplyShield,
  canPurchase,
  freezeUsedThisPeriod,
  recordFreezeUse,
} from '@/streaks/rules';
import { consumeItem, grantItems, readCoveredDates, readInventory } from '@/streaks/inventory';

describe('Calendar helpers & Compassionate Rhythm reconstruction', () => {
  it('handles leap years, rejects impossible dates, and enforces 3 AM logical day rollover', () => {
    assert.equal(previousDate('2024-03-01'), '2024-02-29');
    assert.equal(nextDate('2024-02-29'), '2024-03-01');
    assert.equal(previousDate('2026-03-01'), '2026-02-28');
    assert.equal(toUtcDate('2026-02-30'), null);
    assert.equal(toUtcDate('not-a-date'), null);
    assert.equal(daysBetween('2026-08-10', '2026-08-05'), 5);

    assert.equal(DEFAULT_LOGICAL_DAY_ROLLOVER_HOUR, 3);
    assert.equal(logicalDateKey(new Date(2026, 7, 21, 2, 59, 59)), '2026-08-20');
    assert.equal(logicalDateKey(new Date(2026, 7, 21, 3, 0, 0)), '2026-08-21');
  });

  it('reconstructs streaks from messy inputs and bridges one missed day via Earned Grace Day', () => {
    const today = '2026-08-10';
    // Unsorted, duplicate, malformed, and future dates are sanitized
    const active = reconstructStreak(
      ['2026-08-10', '2026-08-09', '2026-08-09', 'bad-date', '2026-08-15', '2026-08-08'],
      today,
    );
    assert.equal(active.current, 3);
    assert.equal(active.longest, 3);
    assert.equal(active.atRisk, false);
    assert.equal(effectiveCurrent(active, today), 3);
    assert.equal(streakRhythmStatus(active, today), 'active');

    // After >= EARNED_GRACE_MIN_RUN (3) consecutive days, missing yesterday is bridged today
    assert.equal(EARNED_GRACE_MIN_RUN, 3);
    const graced = reconstructStreak(['2026-08-06', '2026-08-07', '2026-08-08'], today);
    assert.equal(graced.graceUsed, true);
    assert.equal(graced.atRisk, true);
    assert.equal(effectiveCurrent(graced, today), 3);
    assert.equal(streakRhythmStatus(graced, today), 'grace');

    // Only 2 days prior does NOT earn automatic grace
    const ungraced = reconstructStreak(['2026-08-07', '2026-08-08'], today);
    assert.equal(ungraced.graceUsed, undefined);
    assert.equal(effectiveCurrent(ungraced, today), 0);
    assert.equal(streakRhythmStatus(ungraced, today), 'fresh-start');

    // Two consecutive missed days break even a 3-day run
    const twoMissed = reconstructStreak(['2026-08-05', '2026-08-06', '2026-08-07'], today);
    assert.equal(effectiveCurrent(twoMissed, today), 0);
    assert.equal(streakRhythmStatus(twoMissed, today), 'fresh-start');
  });
});

describe('Streak item inventory, Freeze cap, Shield & Recovery rules', () => {
  it('enforces monthly Freeze cap across purchases and resets cleanly next month', () => {
    const aug = new Date(2026, 7, 15, 12, 0, 0);
    const sep = new Date(2026, 8, 1, 12, 0, 0);
    let settings: Record<string, unknown> = { unrelatedKey: true };
    settings = grantItems(settings, { freeze: 4 });

    for (let i = 0; i < FREEZE_MAX_PER_PERIOD; i += 1) {
      assert.equal(canPurchase(FREEZE_COST_COINS, 'freeze', settings, aug), true);
      settings = recordFreezeUse(settings, aug);
    }
    assert.equal(freezeUsedThisPeriod(settings, aug), FREEZE_MAX_PER_PERIOD);
    assert.equal(canPurchase(FREEZE_COST_COINS * 10, 'freeze', settings, aug), false);
    assert.equal(canPurchase(FREEZE_COST_COINS - 1, 'freeze', settings, sep), false);
    assert.equal(canPurchase(FREEZE_COST_COINS, 'freeze', settings, sep), true);
    assert.equal(settings.unrelatedKey, true);
  });

  it('applies Freeze only when at risk, and Shield adapts to both at-risk and broken windows', () => {
    const now = new Date(2026, 7, 10, 12, 0, 0); // logical date 2026-08-10
    const atRiskState = reconstructStreak(['2026-08-08', '2026-08-09'], '2026-08-10');
    assert.equal(atRiskState.atRisk, true);

    let settings = grantItems({}, { freeze: 1, shield: 1 });
    assert.equal(canApplyFreeze(atRiskState, settings, now), true);
    const frozenState = applyFreeze(atRiskState, '2026-08-10');
    assert.equal(frozenState.current, 3);
    assert.equal(frozenState.atRisk, false);
    assert.equal(frozenState.frozenDays, 1);

    const afterFreeze = applyFreezeToSettings(settings, now);
    assert.equal(readInventory(afterFreeze).freeze, 0);
    assert.deepEqual(readCoveredDates(afterFreeze), ['2026-08-10']);

    // Shield works in broken window within RECOVERY_MAX_STREAK_RESTORE_DAYS
    const brokenState = reconstructStreak(['2026-08-06', '2026-08-07'], '2026-08-10'); // 2 missed days
    assert.equal(canApplyShield(brokenState, settings, now), true);
    const afterShield = applyShieldToSettings(settings, brokenState, now);
    assert.equal(readInventory(afterShield).shield, 0);
    assert.deepEqual(readCoveredDates(afterShield), ['2026-08-08', '2026-08-09', '2026-08-10']);

    // Recovery refuses gaps larger than RECOVERY_MAX_STREAK_RESTORE_DAYS and alive streaks
    const tooOld = reconstructStreak(['2026-08-01'], '2026-08-10');
    const withRecovery = grantItems({}, { recovery: 1 });
    assert.equal(canApplyRecovery(tooOld, withRecovery, now), false);
    assert.equal(canApplyRecovery(atRiskState, withRecovery, now), false);
    assert.deepEqual(applyRecovery(tooOld, RECOVERY_MAX_STREAK_RESTORE_DAYS, '2026-08-10'), tooOld);
    assert.throws(() => consumeItem({}, 'bogus' as never), TypeError);
  });
});
