import type { ChangeLogEntry } from './change-log';
import type { SyncDto, SyncProvenance, SyncTableName } from './types';

export interface PendingChange {
  readonly entry: ChangeLogEntry;
  readonly dto?: SyncDto;
}

export interface SyncPushResult {
  readonly acceptedSeqs: readonly number[];
  readonly rejected: readonly SyncRejection[];
}

export interface SyncRejection {
  readonly seq: number;
  readonly reason: string;
}

export type SyncCursor = string | number | null;

export interface RemoteChange<T extends SyncDto = SyncDto> {
  readonly table: SyncTableName;
  readonly dto: T & SyncProvenance;
}

export interface SyncPullResult {
  readonly cursor: SyncCursor;
  readonly changes: readonly RemoteChange[];
  readonly hasMore: boolean;
}

export type SyncStatusKind = 'idle' | 'syncing' | 'error';

export interface SyncStatus {
  readonly kind: SyncStatusKind;
  readonly lastCompletedAt: number | null;
  readonly errorDetail?: string;
}

export interface SyncEngine {
  readonly backendId: string;
  push(
    deviceId: string,
    changes: readonly PendingChange[],
    nowMs: number,
  ): Promise<SyncPushResult>;
  pull(cursor: SyncCursor): Promise<SyncPullResult>;
}

export function createNoopSyncEngine(): SyncEngine {
  return {
    backendId: 'noop-local',

    async push(_deviceId, changes, _nowMs): Promise<SyncPushResult> {
      return {
        acceptedSeqs: changes.map((c) => c.entry.seq),
        rejected: [],
      };
    },

    async pull(cursor): Promise<SyncPullResult> {
      return { cursor, changes: [], hasMore: false };
    },
  };
}
