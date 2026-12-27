import { createRng, DIFFICULTY_LABELS, type GameDefinition } from "@/sdk";
import { getPlayableGames } from "@/registry/registry";
import { EXCLUDED_FROM_WORKOUT } from "@/workout/reconcile";

export const SPOTLIGHT_VERSION = 1;

const DIFFICULTY_ROTATION = ["normal", "hard", "expert", "easy"] as const;

export type SpotlightDifficulty = (typeof DIFFICULTY_ROTATION)[number];

export interface DailySpotlight {
  readonly gameId: string;
  readonly difficulty: SpotlightDifficulty;
  readonly date: string;
}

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
  const [year, month, day] = date.split("-").map(Number);
  const dayNumber = Date.UTC(year, month - 1, day) / 86_400_000;
  const difficulty = DIFFICULTY_ROTATION[
    ((dayNumber % DIFFICULTY_ROTATION.length) + DIFFICULTY_ROTATION.length) %
      DIFFICULTY_ROTATION.length
  ];
  return { gameId, difficulty, date };
}

export function eligibleSpotlightGameIds(
  games: readonly GameDefinition[] = getPlayableGames(),
  excludedIds: ReadonlySet<string> = EXCLUDED_FROM_WORKOUT,
): string[] {
  return games
    .filter((game) => !excludedIds.has(game.id))
    .map((game) => game.id);
}

export function formatSpotlightDifficulty(
  difficulty: SpotlightDifficulty,
): string {
  return DIFFICULTY_LABELS[difficulty] ?? difficulty;
}

export function spotlightLaunchHref(
  spotlight: Pick<DailySpotlight, "gameId" | "difficulty">,
): string {
  return `/game-detail/${encodeURIComponent(spotlight.gameId)}?difficulty=${encodeURIComponent(spotlight.difficulty)}`;
}

export function localDayWindow(date: string): { fromMs: number; toMs: number } {
  const [year, month, day] = date.split('-').map(Number);
  return {
    fromMs: new Date(year, month - 1, day).getTime(),
    toMs: new Date(year, month - 1, day + 1).getTime() - 1,
  };
}
