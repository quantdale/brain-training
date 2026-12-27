const MAX = Number.MAX_SAFE_INTEGER;

export const CURRENCY_WRITE_WITHIN_SAFE_BOUNDS = `
  ((SELECT COALESCE(SUM(amount), 0) FROM currency_ledger) + ?)
  BETWEEN ${-MAX} AND ${MAX}`;

export const XP_WRITE_WITHIN_SAFE_BOUNDS = `
  ((SELECT COALESCE(SUM(xp), 0) FROM game_sessions)
   + (SELECT COALESCE(SUM(amount), 0) FROM xp_awards) + ?)
  BETWEEN 0 AND ${MAX}`;
