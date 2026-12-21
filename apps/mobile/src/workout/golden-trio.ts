/**
 * Day-1 Golden Trio onboarding helper (Campaign 081, Packet 1B-4).
 *
 * Brand-new users with zero completed lifetime sessions receive a curated
 * 3-game Golden Trio (`Beacon Drift` -> `Grid Recall` -> `Deal Hunter`) on
 * their first Daily Workout instead of a random date-hash draw, paired with
 * a concise offline privacy assurance pill on Leg 1.
 */
export const GOLDEN_TRIO_GAME_IDS = [
  'attention-flanker-arrows',
  'memory-grid-recall',
  'math-deal-hunter',
] as const;

export type GoldenTrioGameId = (typeof GOLDEN_TRIO_GAME_IDS)[number];

/** Concise 1-line privacy welcome pill shown on Leg 1 for brand-new players. */
export const GOLDEN_TRIO_WELCOME_PILL = '100% offline · stays on your device';

/**
 * True when the user has completed zero lifetime sessions and should receive
 * the curated Day-1 Golden Trio for their first Daily Workout.
 */
export function shouldUseGoldenTrio(totalCompletedSessions: number): boolean {
  return (
    Number.isFinite(totalCompletedSessions) &&
    totalCompletedSessions >= 0 &&
    Math.floor(totalCompletedSessions) === 0
  );
}
