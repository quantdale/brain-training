export const SQL_VARIABLE_CHUNK = 500;

export const DEFAULT_READ_LIMIT = 50;

export const MAX_READ_LIMIT = 10_000;

export function chunk<T>(items: readonly T[], size: number = SQL_VARIABLE_CHUNK): T[][] {
  if (!Number.isInteger(size) || size <= 0) {
    throw new Error(`chunk: size must be a positive integer (got ${size})`);
  }
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

export function buildInPlaceholders(count: number): string {
  if (!Number.isInteger(count) || count < 0) {
    throw new Error(`buildInPlaceholders: count must be a non-negative integer (got ${count})`);
  }
  return Array.from({ length: count }, () => '?').join(',');
}

export function clampLimit(limit: number | undefined, fallback: number, max: number): number {
  if (limit === undefined || !Number.isFinite(limit) || limit <= 0) {
    return fallback;
  }
  return Math.min(Math.floor(limit), max);
}

export function normalizeOffset(offset: number | undefined): number {
  if (offset === undefined || !Number.isFinite(offset) || offset <= 0) {
    return 0;
  }
  return Math.floor(offset);
}

export function joinAnd(conditions: readonly string[]): string {
  return conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
}

export function requireFiniteNumber(value: number | undefined, name: string): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${name}: must be a finite number (got ${String(value)})`);
  }
  return value;
}
