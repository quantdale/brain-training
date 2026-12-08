/**
 * Daily Spotlight (Campaign 014 W3): one deterministic featured challenge per
 * local calendar day — a game plus a featured difficulty — giving players a
 * shared point of return that is distinct from the four-game workout.
 *
 * Design constraints (constitution §5/§10/§14):
 * - Fully offline and deterministic: the same date always yields the same
 *   spotlight, derived purely from `createRng("spotlight::v1::<date>")` over
 *   the lexicographically sorted catalog ids. No server, no clock reads —
 *   callers pass the local date string (`workout/today.localDateString`).
 * - Completion detection is deliberately loose for v1: any completed session
 *   of the spotlighted game within the local day counts (`sessions
 *   .countSessions` window query). A strict fixed-seed replay contract would
 *   require routing a forced seed through every game's start path; that seam
 *   can arrive later without changing this module's public shape.
 * - Versioned via {@link SPOTLIGHT_VERSION} so historical attribution stays
 *   honest if the selection scheme ever changes.
 */
import { createRng, DIFFICULTY_LABELS, type GameDefinition } from "@/sdk";
import { getPlayableGames } from "@/registry/registry";
import { EXCLUDED_FROM_WORKOUT } from "@/workout/reconcile";

/** Version of the selection scheme. */
export const SPOTLIGHT_VERSION = 1;

/** Featured-difficulty rotation (deterministic per day, all levels occur). */
const DIFFICULTY_ROTATION = ["normal", "hard", "expert", "easy"] as const;

export type SpotlightDifficulty = (typeof DIFFICULTY_ROTATION)[number];

export interface DailySpotlight {
  readonly gameId: string;
  readonly difficulty: SpotlightDifficulty;
  /** Local calendar day key this spotlight belongs to (YYYY-MM-DD). */
  readonly date: string;
}

/**
 * Deterministic spotlight for `date`. Empty id lists yield null (no catalog).
 * Sorting before drawing keeps the selection stable regardless of registry
 * ordering, so app updates that append games never reshuffle old days.
 */
export function dailySpotlight(
  gameIds: readonly string[],
  date: string,
): DailySpotlight | null {
  if (gameIds.length === 0) {
    return null;
  }
  const rng = createRng(`spotlight::v${SPOTLIGHT_VERSION}::${date}`);
  const sorted = [...gameIds].sort();
  const gameId = sorted[rng.nextInt(sorted.length)];
  // Day-index rotation over the sorted ids guarantees every difficulty level
  // recurs on a fixed cadence while staying date-deterministic.
  const [year, month, day] = date.split("-").map(Number);
  const dayNumber = Date.UTC(year, month - 1, day) / 86_400_000;
  const difficulty = DIFFICULTY_ROTATION[
    ((dayNumber % DIFFICULTY_ROTATION.length) + DIFFICULTY_ROTATION.length) %
      DIFFICULTY_ROTATION.length
  ];
  return { gameId, difficulty, date };
}

/**
 * Eligible playable game ids for Today's Spotlight (Change 081 / AT-14, PR-21).
 *
 * Draws ONLY from active playable games (`getPlayableGames()`) and excludes
 * workout-frozen games (e.g. `language-word-match`), so retired or ineligible
 * games can never be selected as the daily challenge.
 */
export function eligibleSpotlightGameIds(
  games: readonly GameDefinition[] = getPlayableGames(),
  excludedIds: ReadonlySet<string> = EXCLUDED_FROM_WORKOUT,
): string[] {
  return games
    .filter((game) => !excludedIds.has(game.id))
    .map((game) => game.id);
}

/** Human-readable label for a spotlight difficulty ("Normal", "Hard", …). */
export function formatSpotlightDifficulty(
  difficulty: SpotlightDifficulty,
): string {
  return DIFFICULTY_LABELS[difficulty] ?? difficulty;
}

/**
 * Route href for launching a daily spotlight challenge, carrying the featured
 * difficulty so the destination honors it (Change 081 / PR-21).
 */
export function spotlightLaunchHref(
  spotlight: Pick<DailySpotlight, "gameId" | "difficulty">,
): string {
  return `/game-detail/${encodeURIComponent(spotlight.gameId)}?difficulty=${encodeURIComponent(spotlight.difficulty)}`;
}

/** Inclusive local-day epoch window for completion checks. */
export function localDayWindow(date: string): { fromMs: number; toMs: number } {
  // Next local midnight, not start + 24h: DST days last 23 or 25 hours.
  const [year, month, day] = date.split('-').map(Number);
  return {
    fromMs: new Date(year, month - 1, day).getTime(),
    toMs: new Date(year, month - 1, day + 1).getTime() - 1,
  };
}
