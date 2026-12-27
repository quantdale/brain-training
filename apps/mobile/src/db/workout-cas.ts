import type { SQLiteRunResult } from './adapter';
import type { SQLiteValue } from './types';

export interface WorkoutCasBaseline {
  date: string;
  status: string;
  currentIndex: number;
  updatedAt: number;
  rerollAttempt: number;
  seedVersion: number;
  gameIdsJson: string;
}

export const WORKOUT_POSITION_CAS_WHERE =
  "date = ? AND status = 'active' AND current_index = ?" +
  " AND updated_at = ? AND reroll_attempt = ? AND seed_version = ?" +
  " AND game_ids_json = ?";

export function workoutPositionCasParams(baseline: WorkoutCasBaseline): SQLiteValue[] {
  return [
    baseline.date,
    baseline.currentIndex,
    baseline.updatedAt,
    baseline.rerollAttempt,
    baseline.seedVersion,
    baseline.gameIdsJson,
  ];
}

export function workoutCasApplied(result: Pick<SQLiteRunResult, 'changes'>): boolean {
  return result.changes === 1;
}

export const WORKOUT_POSITION_CAS_SET = {
  advance: 'current_index = ?, status = ?, updated_at = ?',
  reroll: 'game_ids_json = ?, reroll_attempt = ?, updated_at = ?',
  skipTo: 'current_index = ?, status = ?, skipped_indices_json = ?, updated_at = ?',
} as const;

export type WorkoutPositionCasSet = keyof typeof WORKOUT_POSITION_CAS_SET;

export const workoutPositionCasSet = (
  kind: WorkoutPositionCasSet,
): string => WORKOUT_POSITION_CAS_SET[kind];

export async function applyWorkoutPositionCas(
  run: (sql: string, params: SQLiteValue[]) => Promise<Pick<SQLiteRunResult, 'changes'>>,
  baseline: WorkoutCasBaseline,
  kind: WorkoutPositionCasSet,
  setValues: readonly SQLiteValue[],
): Promise<boolean> {
  const result = await run(
    `UPDATE workout_instances SET ${workoutPositionCasSet(kind)} WHERE ${WORKOUT_POSITION_CAS_WHERE}`,
    [...setValues, ...workoutPositionCasParams(baseline)],
  );
  return workoutCasApplied(result);
}
