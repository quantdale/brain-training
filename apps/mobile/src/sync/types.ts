export const SYNC_DTO_VERSION = 1;

export interface SyncDto {
  readonly id: string;
  readonly updatedAt: number;
  readonly deleted: boolean;
}

export interface SyncProvenance {
  readonly originDeviceId?: string;
  readonly dtoVersion?: number;
}

export type SyncRecord<T> = T & SyncProvenance;

export type SyncTableName =
  | 'profile'
  | 'game_sessions'
  | 'domain_ratings'
  | 'rating_history'
  | 'currency_ledger'
  | 'game_favorites'
  | 'xp_awards'
  | 'tutorial_state'
  | 'workout_instances'
  | 'quest_progress'
  | 'achievement_unlocks';

export type SyncMergeClass = 'last-write-wins' | 'field-merge' | 'append-only';

export interface SyncTableDescriptor {
  readonly table: SyncTableName;
  readonly mergeClass: SyncMergeClass;
  readonly naturalKey?: readonly string[];
  readonly derived?: boolean;
}

export const SYNC_TABLE_DESCRIPTORS: readonly SyncTableDescriptor[] = [
  {
    table: 'profile',
    mergeClass: 'field-merge',
  },
  { table: 'game_sessions', mergeClass: 'append-only' },
  { table: 'domain_ratings', mergeClass: 'field-merge' },
  {
    table: 'rating_history',
    mergeClass: 'append-only',
    naturalKey: ['session_id', 'domain'],
    derived: true,
  },
  {
    table: 'currency_ledger',
    mergeClass: 'append-only',
    naturalKey: ['operation_id'],
  },
  { table: 'game_favorites', mergeClass: 'last-write-wins' },
  {
    table: 'xp_awards',
    mergeClass: 'append-only',
    naturalKey: ['source', 'reason'],
  },
  { table: 'tutorial_state', mergeClass: 'field-merge' },
  {
    table: 'workout_instances',
    mergeClass: 'field-merge',
  },
  {
    table: 'quest_progress',
    mergeClass: 'field-merge',
    naturalKey: ['quest_id', 'period'],
  },
  { table: 'achievement_unlocks', mergeClass: 'append-only' },
];

export const SYNC_TABLE_NAMES: readonly SyncTableName[] = SYNC_TABLE_DESCRIPTORS.map(
  (d) => d.table,
);

export function syncTableDescriptor(table: SyncTableName): SyncTableDescriptor {
  const found = SYNC_TABLE_DESCRIPTORS.find((d) => d.table === table);
  if (!found) {
    throw new Error(`No sync descriptor registered for table "${table}"`);
  }
  return found;
}
