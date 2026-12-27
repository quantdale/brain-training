import { getGameDefinition } from '@/registry/registry';
import { isGameCategory } from '@/sdk';

export const MAX_ROUTE_PARAM_LENGTH = 128;

export const MAX_ROUTE_LEG_INDEX = 5;

const CANONICAL_GAME_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const CANONICAL_DATE = /^\d{4}-\d{2}-\d{2}$/;
const CANONICAL_TEMPLATE_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const WORKOUT_LENGTHS = new Set(['short', 'standard', 'extended']);

function firstRouteValue(value: unknown): string | null {
  if (Array.isArray(value)) {
    return typeof value[0] === 'string' ? value[0] : null;
  }
  return typeof value === 'string' ? value : null;
}

function isBounded(value: string): boolean {
  return value.length > 0 && value.length <= MAX_ROUTE_PARAM_LENGTH;
}

export function parseCanonicalGameId(value: unknown): string | null {
  const candidate = firstRouteValue(value);
  if (candidate === null || !isBounded(candidate)) {
    return null;
  }
  return CANONICAL_GAME_ID.test(candidate) ? candidate : null;
}

export function parseRegisteredGameId(value: unknown): string | null {
  const candidate = parseCanonicalGameId(value);
  if (candidate === null) {
    return null;
  }
  return getGameDefinition(candidate) ? candidate : null;
}

export function parseCanonicalInstanceKey(value: unknown): string | null {
  const candidate = firstRouteValue(value);
  if (candidate === null || !isBounded(candidate)) {
    return null;
  }
  const segments = candidate.split('::');
  if (segments.length === 1) {
    return CANONICAL_DATE.test(segments[0] ?? '') ? candidate : null;
  }
  if (segments.length !== 3) {
    return null;
  }
  const [date, templateId, length] = segments;
  if (
    !CANONICAL_DATE.test(date ?? '') ||
    !CANONICAL_TEMPLATE_ID.test(templateId ?? '') ||
    !WORKOUT_LENGTHS.has(length ?? '')
  ) {
    return null;
  }
  return candidate;
}

export function parseBoundedLegIndex(value: unknown): number | null {
  const raw = firstRouteValue(value);
  if (raw === null || raw.length === 0 || raw.length > 8) {
    return null;
  }
  if (!/^\d+$/.test(raw)) {
    return null;
  }
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > MAX_ROUTE_LEG_INDEX) {
    return null;
  }
  return parsed;
}

export function parseCanonicalDomain(value: unknown): string | null {
  const candidate = firstRouteValue(value);
  if (candidate === null || !isBounded(candidate) || !isGameCategory(candidate)) {
    return null;
  }
  return candidate;
}

export function parseCanonicalSessionId(value: unknown): string | null {
  const candidate = firstRouteValue(value);
  if (candidate === null || !isBounded(candidate)) {
    return null;
  }
  return /^[A-Za-z0-9_-]+$/.test(candidate) ? candidate : null;
}
