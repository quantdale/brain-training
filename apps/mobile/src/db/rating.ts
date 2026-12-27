import type { SQLiteAdapter } from './adapter';
import {
  computeRatingDelta,
  consumePendingSessionCalibration,
} from '@/rating/pipeline';
import { MAX_READ_LIMIT, clampLimit, joinAnd, normalizeOffset, requireFiniteNumber } from './query';
import type { SQLiteValue , AppliedRatingDelta, RatingDelta } from './types';

export const INITIAL_RATING = 1000;

export const MIN_RATING = 0;

export interface DomainRating {
  domain: string;
  rating: number;
  sessions: number;
  updatedAt: number;
}

export interface RatingHistoryEntry {
  id: number;
  sessionId: string;
  domain: string;
  delta: number;
  ratingAfter: number;
  createdAt: number;
}

export interface RatingHistoryQuery {
  domain?: string;
  fromMs?: number;
  toMs?: number;
  limit?: number;
  offset?: number;
}

interface DomainRatingRow {
  domain: string;
  rating: number;
  sessions: number;
  updated_at: number;
}

interface RatingHistoryRow {
  id: number;
  session_id: string;
  domain: string;
  delta: number;
  rating_after: number;
  created_at: number;
}

const SELECT_ALL = 'SELECT domain, rating, sessions, updated_at FROM domain_ratings ORDER BY domain';
const SELECT_ONE = 'SELECT domain, rating, sessions, updated_at FROM domain_ratings WHERE domain = ?';
const HISTORY_COLUMNS =
  'SELECT id, session_id, domain, delta, rating_after, created_at FROM rating_history';

function requireHistoryThroughMs(value: number | undefined): number | undefined {
  if (value !== undefined && !Number.isSafeInteger(value)) {
    throw new Error('rating history upper bound must be a safe integer');
  }
  return value;
}

function mapRatingRow(row: DomainRatingRow): DomainRating {
  return { domain: row.domain, rating: row.rating, sessions: row.sessions, updatedAt: row.updated_at };
}

function mapHistoryRow(row: RatingHistoryRow): RatingHistoryEntry {
  return {
    id: row.id,
    sessionId: row.session_id,
    domain: row.domain,
    delta: row.delta,
    ratingAfter: row.rating_after,
    createdAt: row.created_at,
  };
}

export class RatingRepository {
  constructor(
    private readonly adapter: SQLiteAdapter,
    private readonly now: () => number = () => Date.now(),
  ) {}

  async getRatings(): Promise<DomainRating[]> {
    const rows = await this.adapter.all<DomainRatingRow>(SELECT_ALL);
    return rows.map(mapRatingRow);
  }

  async getRating(domain: string): Promise<DomainRating | null> {
    const row = await this.adapter.get<DomainRatingRow>(SELECT_ONE, [domain]);
    return row ? mapRatingRow(row) : null;
  }

  async applyDeltas(
    txn: SQLiteAdapter,
    sessionId: string,
    deltas: readonly RatingDelta[],
    eventAtMs: number,
  ): Promise<AppliedRatingDelta[]> {
    const domains = new Set<string>();
    for (const delta of deltas) {
      if (typeof delta.domain !== 'string' || delta.domain.length === 0) {
        throw new Error('rating delta domain must be a non-empty string');
      }
      if (domains.has(delta.domain)) {
        throw new Error(
          `rating deltas must contain at most one entry per domain (${delta.domain})`,
        );
      }
      domains.add(delta.domain);
    }
    const calibration = consumePendingSessionCalibration(sessionId);
    const applied: AppliedRatingDelta[] = [];

    for (const delta of deltas) {
      const current = await txn.get<DomainRatingRow>(SELECT_ONE, [delta.domain]);
      const previousRating = current?.rating ?? INITIAL_RATING;
      const previousSessions = current?.sessions ?? 0;
      const weight = calibration?.weightsByDomain.get(delta.domain);
      const expectedDefaultDelta = calibration?.defaultDeltasByDomain.get(delta.domain);
      const requestedDelta =
        calibration &&
        weight !== undefined &&
        expectedDefaultDelta === delta.delta
          ? computeRatingDelta(
              calibration.normalized,
              calibration.difficultyLevel,
              weight,
              calibration.challengeRating,
              {
                currentRating: previousRating,
                sessionsPlayed: previousSessions,
                lastUpdatedAtMs: current?.updated_at,
                nowMs: eventAtMs,
              },
            )
          : delta.delta;
      const ratingAfter = Math.max(MIN_RATING, previousRating + requestedDelta);
      const appliedDelta = ratingAfter - previousRating;
      const sessions = previousSessions + 1;

      await txn.run(
        `INSERT INTO domain_ratings (domain, rating, sessions, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (domain) DO UPDATE SET
           rating = excluded.rating,
           sessions = excluded.sessions,
           updated_at = MAX(domain_ratings.updated_at, excluded.updated_at)`,
        [delta.domain, ratingAfter, sessions, eventAtMs],
      );

      await txn.run(
        `INSERT INTO rating_history (session_id, domain, delta, rating_after, created_at)
         VALUES (?, ?, ?, ?, ?)`,
        [sessionId, delta.domain, appliedDelta, ratingAfter, eventAtMs],
      );

      applied.push({
        domain: delta.domain,
        delta: appliedDelta,
        ratingAfter,
      });
    }

    return applied;
  }

  async getHistory(limit = 100, throughMs?: number): Promise<RatingHistoryEntry[]> {
    const bound = requireHistoryThroughMs(throughMs);
    const rows = await this.adapter.all<RatingHistoryRow>(
      `${HISTORY_COLUMNS}${bound === undefined ? '' : ' WHERE created_at <= ?'} ORDER BY id DESC LIMIT ?`,
      bound === undefined ? [limit] : [bound, limit],
    );
    return rows.map(mapHistoryRow);
  }

  async getHistoryWindowed(query: RatingHistoryQuery = {}): Promise<RatingHistoryEntry[]> {
    requireFiniteNumber(query.fromMs, 'query.fromMs');
    requireFiniteNumber(query.toMs, 'query.toMs');
    if (query.domain !== undefined && (typeof query.domain !== 'string' || query.domain === '')) {
      throw new Error('query.domain: must be a non-empty string when provided');
    }
    const conditions: string[] = [];
    const params: SQLiteValue[] = [];
    if (query.domain !== undefined) {
      conditions.push('domain = ?');
      params.push(query.domain);
    }
    if (query.fromMs !== undefined) {
      conditions.push('created_at >= ?');
      params.push(query.fromMs);
    }
    if (query.toMs !== undefined) {
      conditions.push('created_at <= ?');
      params.push(query.toMs);
    }
    const limit = clampLimit(query.limit, 100, MAX_READ_LIMIT);
    const offset = normalizeOffset(query.offset);
    const rows = await this.adapter.all<RatingHistoryRow>(
      `${HISTORY_COLUMNS} ${joinAnd(conditions)} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    );
    return rows.map(mapHistoryRow);
  }

  async getHistoryForSession(
    sessionId: string,
    throughMs?: number,
  ): Promise<RatingHistoryEntry[]> {
    const bound = requireHistoryThroughMs(throughMs);
    const rows = await this.adapter.all<RatingHistoryRow>(
      `${HISTORY_COLUMNS} WHERE session_id = ?${bound === undefined ? '' : ' AND created_at <= ?'} ORDER BY id ASC`,
      bound === undefined ? [sessionId] : [sessionId, bound],
    );
    return rows.map(mapHistoryRow);
  }
}

export function isRatingStale(updatedAtMs: number, nowMs: number, maxAgeDays = 30): boolean {
  if (maxAgeDays <= 0) {
    throw new Error('isRatingStale: maxAgeDays must be > 0');
  }
  const maxAgeMs = maxAgeDays * 24 * 60 * 60 * 1000;
  return nowMs - updatedAtMs > maxAgeMs;
}
