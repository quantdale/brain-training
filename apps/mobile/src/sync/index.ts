export {
  SYNC_DTO_VERSION,
  SYNC_TABLE_DESCRIPTORS,
  SYNC_TABLE_NAMES,
  syncTableDescriptor,
  type SyncDto,
  type SyncMergeClass,
  type SyncProvenance,
  type SyncRecord,
  type SyncTableDescriptor,
  type SyncTableName,
} from './types';

export {
  coalesceByRow,
  createInMemoryChangeTracker,
  type ChangeLogCursor,
  type ChangeLogEntry,
  type ChangeLogInput,
  type ChangeOperation,
  type ChangeTracker,
} from './change-log';

export {
  resolveFieldMerge,
  resolveLastWriteWins,
  type ConflictPolicyDescriptor,
  type FieldMergeDescriptor,
  type FieldMergeRule,
  type FieldResolution,
  type LastWriteWinsDescriptor,
  type MergeResult,
} from './conflict';

export {
  createNoopSyncEngine,
  type PendingChange,
  type RemoteChange,
  type SyncCursor,
  type SyncEngine,
  type SyncPullResult,
  type SyncPushResult,
  type SyncRejection,
  type SyncStatus,
  type SyncStatusKind,
} from './engine';
