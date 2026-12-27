import { Platform } from 'react-native';
import type { SQLiteAdapter } from './adapter';
import { AchievementRepository } from './achievements';
import { createExpoSqliteAdapter, openExpoDatabase } from './adapters/expo';
import { FavoritesRepository } from './favorites';
import { LedgerRepository } from './ledger';
import { ensureSchemaGuards, initializeConnection, runMigrations } from './migrate';
import { ProfileRepository } from './profile';
import { QuestRepository } from './quests';
import { RatingRepository } from './rating';
import { SessionRepository } from './sessions';
import { TutorialRepository } from './tutorial';
import { runReadFencedTransaction } from './transaction-scope';
import type { RatingService } from './types';
import { WorkoutRepository, deleteEmptyWorkoutInstances, reconcileWorkoutPositions } from './workout';
import { XpAwardsRepository } from './xp-awards';

export type { SQLiteAdapter, SQLiteRunResult } from './adapter';
export type {
  AppliedRatingDelta,
  CompleteSessionInput,
  CompletionOutcome,
  GameSessionRecord,
  LedgerEntry,
  Profile,
  RatingDelta,
  RatingOutcome,
  RatingService,
  SQLiteValue,
} from './types';
export type { WorkoutSessionProvenance } from '@/workout/session-provenance';
export { SCHEMA_VERSION, SQL, MIGRATIONS } from './schema';
export type { Migration } from './schema';
export { runMigrations, getSchemaVersion, initializeConnection, ensureSchemaGuards } from './migrate';
export { ProfileRepository, LOCAL_PROFILE_ID } from './profile';
export { LedgerRepository } from './ledger';
export { RatingRepository, INITIAL_RATING, MIN_RATING, isRatingStale } from './rating';
export type { DomainRating, RatingHistoryEntry } from './rating';
export { FavoritesRepository } from './favorites';
export { QuestRepository } from './quests';
export type {
  QuestDefinition,
  QuestKind,
  QuestProgress,
  QuestProgressUpdate,
} from './quests';
export { AchievementRepository } from './achievements';
export type { AchievementDefinition, AchievementUnlock } from './achievements';
export { XpAwardsRepository } from './xp-awards';
export type { XpAward } from './xp-awards';
export { SessionRepository } from './sessions';
export { TutorialRepository } from './tutorial';
export type { CompleteSessionResult, GameAggregate } from './sessions';
export {
  WorkoutRepository,
  WorkoutWriteConflictError,
  deleteEmptyWorkoutInstances,
  reconcileWorkoutPositions,
} from './workout';
export type { RerollBaseline, WorkoutAdvanceResult, WorkoutInstance, WorkoutStatus } from './workout';
export { createExpoSqliteAdapter, openExpoDatabase } from './adapters/expo';
export {
  spendCurrency,
  purchaseStreakItem,
  paidReroll,
  InsufficientFundsError,
  InvalidCurrencyAmountError,
} from './economy';
export type { SpendInput, PurchaseStreakItemInput, PaidRerollInput } from './economy';

export {
  SQL_VARIABLE_CHUNK,
  DEFAULT_READ_LIMIT,
  MAX_READ_LIMIT,
  chunk,
  buildInPlaceholders,
  clampLimit,
  normalizeOffset,
  joinAnd,
  requireFiniteNumber,
} from './query';
export { executeBatch } from './batch';
export type { BatchStatement, BatchOutcome } from './batch';
export type {
  SessionSummary,
  SessionFilterQuery,
  SessionSummaryQuery,
  SessionDayBoundary,
  SessionDayCountQuery,
  SessionCursor,
  SessionPage,
  WindowedSessionAggregate,
  DailySessionCount,
} from './sessions';
export { isValidSessionCursor } from './sessions';
export type { RatingHistoryQuery } from './rating';
export type { FavoriteEntry } from './favorites';

export type { SessionProgressRow } from './sessions';

export const APP_DATABASE_NAME = 'brain-training.db';

export interface AppDatabaseOptions {
  now?: () => number;
  rating?: RatingService;
  createAdapter?: () => SQLiteAdapter;
}

export class AppDatabase {
  private readonly adapter: SQLiteAdapter;
  readonly profile: ProfileRepository;
  readonly sessions: SessionRepository;
  readonly ledger: LedgerRepository;
  readonly ratings: RatingRepository;
  readonly favorites: FavoritesRepository;
  readonly quests: QuestRepository;
  readonly achievements: AchievementRepository;
  readonly xpAwards: XpAwardsRepository;
  readonly workouts: WorkoutRepository;
  readonly tutorials: TutorialRepository;

  constructor(adapter: SQLiteAdapter, options: AppDatabaseOptions = {}) {
    const now = options.now;
    this.adapter = adapter;
    this.profile = new ProfileRepository(adapter, now);
    this.sessions = new SessionRepository(adapter, now, options.rating);
    this.ledger = new LedgerRepository(adapter, now);
    this.ratings = new RatingRepository(adapter, now);
    this.favorites = new FavoritesRepository(adapter, now);
    this.quests = new QuestRepository(adapter, now);
    this.achievements = new AchievementRepository(adapter, now);
    this.xpAwards = new XpAwardsRepository(adapter, now);
    this.workouts = new WorkoutRepository(adapter, now);
    this.tutorials = new TutorialRepository(adapter, now);
  }

  transaction<T>(fn: (txn: SQLiteAdapter) => Promise<T>): Promise<T> {
    return this.adapter.transaction(fn);
  }

  readFencedTransaction<T>(fn: (txn: SQLiteAdapter) => Promise<T>): Promise<T> {
    return runReadFencedTransaction(this.adapter, fn);
  }

  rawExec(sql: string): Promise<void> {
    return this.adapter.exec(sql);
  }
}

let instance: AppDatabase | null = null;
let instanceAdapter: SQLiteAdapter | null = null;
let initializationPromise: Promise<AppDatabase> | null = null;

export async function initDatabase(options: AppDatabaseOptions = {}): Promise<AppDatabase> {
  if (instance) {
    return instance;
  }

  if (!initializationPromise) {
    initializationPromise = initializeDatabase(options).catch((error: unknown) => {
      initializationPromise = null;
      throw error;
    });
  }
  return initializationPromise;
}

async function initializeDatabase(options: AppDatabaseOptions): Promise<AppDatabase> {
  const runtime = !options.createAdapter && Platform.OS === 'web' ? 'expo-web' : 'native';
  const adapter = options.createAdapter?.() ??
    createExpoSqliteAdapter(await openExpoDatabase(APP_DATABASE_NAME, runtime));
  try {
    await initializeConnection(adapter, runtime);
    await runMigrations(adapter);
    await ensureSchemaGuards(adapter);
    await deleteEmptyWorkoutInstances(adapter);
    await reconcileWorkoutPositions(adapter);
    const app = new AppDatabase(adapter, options);
    await app.profile.ensureExists();
    instance = app;
    instanceAdapter = adapter;
    return app;
  } catch (error) {
    await adapter.close().catch(() => {});
    throw error;
  }
}

export async function resetDatabaseForTests(): Promise<void> {
  const adapter = instanceAdapter;
  instance = null;
  instanceAdapter = null;
  initializationPromise = null;
  if (adapter) {
    await adapter.close().catch(() => {});
  }
}

export function getDb(): AppDatabase {
  if (!instance) {
    throw new Error('Database not initialized — call initDatabase() once at app startup');
  }
  return instance;
}
