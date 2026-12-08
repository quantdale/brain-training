import { describe, expect, it } from '@jest/globals';
import type { AppDatabase, GameSessionRecord } from '@/db';
import { applyImport, exportLocalDataBundle, parseAndValidateBackup } from '../index';
import { buildEnvelope, emptyData, makeDb, T0 } from './helpers';

const DAY = '2023-11-14';
const GAMES = ['memory', 'speed-quick-compare'];

async function exportParsed(db: AppDatabase) {
  return parseAndValidateBackup((await exportLocalDataBundle(db, { now: () => T0 })).text);
}

async function playFirstLeg(db: AppDatabase, id: string, xp: number, completedAt: number) {
  await db.workouts.getOrCreate(DAY, { gameIds: GAMES });
  const workoutProvenance = { instanceKey: DAY, legIndex: 0, gameId: GAMES[0] };
  const session: GameSessionRecord = {
    id, xp, completedAt, gameId: GAMES[0], workoutProvenance,
    startedAt: completedAt - 1000, durationMs: 1000,
    gameVersion: 1, generatorVersion: 1, scoringVersion: 1, seed: 1,
    difficulty: {}, rawResult: { workoutProvenance }, normalizedResult: xp / 100,
  };
  const outcome = await db.sessions.completeSession({ session });
  expect(outcome.workoutAdvance?.advanced).toBe(true);
  expect((await db.workouts.advanceForSession(session)).advanced).toBe(false);
}

describe('workout provenance and clock corrections survive a backup round trip', () => {
  it('exports real workout progress after the wall clock moves backward', async () => {
    let clock = T0 + 2_000;
    const db = await makeDb(() => clock);
    const initial = await db.workouts.getOrCreate(DAY, { gameIds: GAMES });
    clock = T0;
    await db.workouts.skipToLeg(DAY, 1);
    const parsed = await exportParsed(db);
    const target = await makeDb();
    await applyImport(target, parsed, 'replace');
    const restored = await target.workouts.getByDate(DAY);
    expect(restored).toEqual(await db.workouts.getByDate(DAY));
    expect(restored).toMatchObject({ createdAt: initial.createdAt, currentIndex: 1, skippedIndices: [0] });
    expect(restored?.updatedAt).toBeGreaterThanOrEqual(initial.updatedAt);
  });

  it('recovers a previously exported row with an inverted modification clock', async () => {
    const data = emptyData();
    data.workoutInstances.push({
      date: DAY, gameIds: GAMES, currentIndex: 1, skippedIndices: [0], status: 'active',
      seedVersion: 0, rerollAttempt: 0, createdAt: T0 + 2_000, updatedAt: T0,
    });
    const target = await makeDb();
    await applyImport(target, parseAndValidateBackup(JSON.stringify(buildEnvelope(data))), 'replace');
    expect(await target.workouts.getByDate(DAY)).toMatchObject({
      createdAt: T0 + 2_000, updatedAt: T0 + 2_000, currentIndex: 1, skippedIndices: [0],
    });
    expect((await exportParsed(target)).data.workoutInstances).toHaveLength(1);
  });

  it('keeps the same session settled after merging another copy, exporting and replacing', async () => {
    const first = await makeDb();
    const other = await makeDb();
    await playFirstLeg(first, 'local-result', 17, T0 + 5_000);
    await playFirstLeg(other, 'other-result', 41, T0 + 2_000);
    await applyImport(first, await exportParsed(other), 'merge');
    const before = await first.workouts.getWorkoutSummary(DAY);
    expect(before).toMatchObject({ totalXp: 17, finishedAt: T0 + 5_000 });
    const target = await makeDb();
    await applyImport(target, await exportParsed(first), 'replace');
    expect(await target.sessions.getCount()).toBe(2);
    const after = await target.workouts.getWorkoutSummary(DAY);
    // The rowid is a local ordering witness, not a portable identity.
    expect(after).toMatchObject({ totalXp: before?.totalXp, finishedAt: before?.finishedAt,
      totalDurationMs: before?.totalDurationMs, avgNormalized: before?.avgNormalized });
  });
});
