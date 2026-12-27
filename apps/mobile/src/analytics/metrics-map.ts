import { DEFAULT_CHALLENGE_RATINGS, DIFFICULTY_LEVELS } from '@/sdk';

const SCORE_FIELDS = ['score', 'points', 'totalScore'] as const;

const ACCURACY_FIELDS = ['accuracy', 'hitRate', 'precision'] as const;

const REACTION_MEAN_FIELDS = [
  'avgResponseMs',
  'meanReactionMs',
  'avgReactionMs',
  'averageAnswerMs',
  'avgReactionTimeMs',
  'avgResponseTimeMs',
  'medianReactionMs',
] as const;

const REACTION_BEST_FIELDS = ['fastestReactionMs', 'bestReactionMs', 'fastestResponseMs'] as const;

function readNumber(record: unknown, field: string): number | null {
  if (record == null || typeof record !== 'object') {
    return null;
  }
  const value = (record as Record<string, unknown>)[field];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function extractScore(rawResult: unknown): number | null {
  for (const field of SCORE_FIELDS) {
    const value = readNumber(rawResult, field);
    if (value !== null) {
      return value;
    }
  }
  return null;
}

export function extractAccuracy(rawResult: unknown): number | null {
  for (const field of ACCURACY_FIELDS) {
    const value = readNumber(rawResult, field);
    if (value !== null) {
      return Math.min(1, Math.max(0, value));
    }
  }
  return null;
}

export function extractReactionMs(rawResult: unknown): number | null {
  for (const field of REACTION_MEAN_FIELDS) {
    const value = readNumber(rawResult, field);
    if (value !== null && value > 0) {
      return value;
    }
  }
  for (const field of REACTION_BEST_FIELDS) {
    const value = readNumber(rawResult, field);
    if (value !== null && value > 0) {
      return value;
    }
  }
  return null;
}

export function extractDifficultyRating(difficulty: unknown): number | null {
  if (difficulty == null) {
    return null;
  }
  if (typeof difficulty === 'object') {
    const candidate = (difficulty as Record<string, unknown>).challengeRating;
    if (typeof candidate === 'number' && Number.isFinite(candidate)) {
      return Math.min(1, Math.max(0, candidate));
    }
    const level = (difficulty as Record<string, unknown>).level;
    if (typeof level === 'string' && (DIFFICULTY_LEVELS as readonly string[]).includes(level)) {
      return DEFAULT_CHALLENGE_RATINGS[level as keyof typeof DEFAULT_CHALLENGE_RATINGS] ?? null;
    }
    return null;
  }
  if (typeof difficulty === 'string' && (DIFFICULTY_LEVELS as readonly string[]).includes(difficulty)) {
    return DEFAULT_CHALLENGE_RATINGS[difficulty as keyof typeof DEFAULT_CHALLENGE_RATINGS] ?? null;
  }
  return null;
}
