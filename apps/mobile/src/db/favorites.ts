import type { SQLiteAdapter } from './adapter';

const INSERT =
  'INSERT OR IGNORE INTO game_favorites (game_id, created_at) VALUES (?, ?)';
const DELETE = 'DELETE FROM game_favorites WHERE game_id = ?';
const SELECT_ONE = 'SELECT game_id FROM game_favorites WHERE game_id = ?';
const SELECT_ALL = 'SELECT game_id, created_at FROM game_favorites ORDER BY created_at DESC';

const FAVORITE_IN_CHUNK = 500;

interface FavoriteRow {
  game_id: string;
  created_at: number;
}

export interface FavoriteEntry {
  gameId: string;
  createdAt: number;
}

export class FavoritesRepository {
  constructor(
    private readonly adapter: SQLiteAdapter,
    private readonly now: () => number = () => Date.now(),
  ) {}

  async setFavorite(gameId: string): Promise<void> {
    await this.adapter.run(INSERT, [gameId, this.now()]);
  }

  async setFavorites(gameIds: readonly string[]): Promise<void> {
    const unique = [...new Set(gameIds)];
    if (unique.length === 0) {
      return;
    }
    const createdAt = this.now();
    await this.adapter.transaction(async (txn) => {
      for (const gameId of unique) {
        await txn.run(INSERT, [gameId, createdAt]);
      }
    });
  }

  async removeFavorite(gameId: string): Promise<void> {
    await this.adapter.run(DELETE, [gameId]);
  }

  async isFavorite(gameId: string): Promise<boolean> {
    const row = await this.adapter.get<FavoriteRow>(SELECT_ONE, [gameId]);
    return row !== null;
  }

  async listFavoriteGameIds(): Promise<string[]> {
    const rows = await this.adapter.all<FavoriteRow>(SELECT_ALL);
    return rows.map((r) => r.game_id);
  }

  async listFavorites(): Promise<FavoriteEntry[]> {
    const rows = await this.adapter.all<FavoriteRow>(SELECT_ALL);
    return rows.map((r) => ({ gameId: r.game_id, createdAt: r.created_at }));
  }

  async areFavorites(gameIds: readonly string[]): Promise<string[]> {
    const unique = [...new Set(gameIds)];
    if (unique.length === 0) {
      return [];
    }
    const found = new Set<string>();
    for (let i = 0; i < unique.length; i += FAVORITE_IN_CHUNK) {
      const chunkIds = unique.slice(i, i + FAVORITE_IN_CHUNK);
      const rows = await this.adapter.all<FavoriteRow>(
        `SELECT game_id FROM game_favorites WHERE game_id IN (${chunkIds.map(() => '?').join(',')})`,
        chunkIds,
      );
      for (const row of rows) {
        found.add(row.game_id);
      }
    }
    return unique.filter((id) => found.has(id));
  }
}
