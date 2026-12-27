import { createRng } from "@/sdk";
import type { GameDefinition, Rng } from "@/sdk";

export const WORKOUT_SIZE = 4;

export const MAX_OVERLAP_WITH_YESTERDAY = 1;

export interface PickWorkoutOptions {
 categoryWeights?: ReadonlyMap<string, number>;
 previousGames?: readonly GameDefinition[];
}

export function pickDiverse(
 pool: readonly GameDefinition[],
 count: number,
 rng: Rng,
 categoryWeights?: ReadonlyMap<string, number>,
): GameDefinition[] {
 if (pool.length <= count) {
  return pool.slice();
 }
 if (count <= 0) {
  return [];
 }

 const byCategory = new Map<string, GameDefinition[]>();
 for (const game of pool) {
  const list = byCategory.get(game.primaryCategory);
  if (list) {
   list.push(game);
  } else {
   byCategory.set(game.primaryCategory, [game]);
  }
 }
 for (const list of byCategory.values()) {
  const shuffled = rng.shuffle(list);
  byCategory.set(
   shuffled[0]?.primaryCategory ?? list[0].primaryCategory,
   shuffled,
  );
 }

 const shuffledCategories = rng.shuffle([...byCategory.keys()]);
 const hasWeights = categoryWeights !== undefined && categoryWeights.size > 0;
 const categoryOrder = hasWeights
  ? shuffledCategories
     .map((category, index) => {
      const raw = categoryWeights.get(category);
      const weight = typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? raw : 1;
      return { category, weight, index };
     })
     .sort((a, b) => b.weight - a.weight || a.index - b.index)
     .map((entry) => entry.category)
  : shuffledCategories;
 const result: GameDefinition[] = [];
 for (let round = 0; result.length < count; round += 1) {
  let advanced = false;
  for (const category of categoryOrder) {
   const list = byCategory.get(category);
   if (list && list.length > 0) {
    result.push(list.shift() as GameDefinition);
    advanced = true;
    if (result.length >= count) {
     break;
    }
   }
  }
  if (!advanced) {
   break;
  }
  void round;
 }

 if (result.length < count) {
  const taken = new Set(result);
  const rest = rng.shuffle(pool.filter((game) => !taken.has(game)));
  for (const game of rest) {
   if (result.length >= count) {
    break;
   }
   result.push(game);
  }
 }

 return result;
}

export function pickWorkoutGames(
 games: readonly GameDefinition[],
 date: string,
 previousGames: readonly GameDefinition[] = [],
 attempt = 0,
 exclude: readonly string[] = [],
 options?: PickWorkoutOptions,
): GameDefinition[] {
 if (games.length === 0) {
  return [];
 }
 if (games.length <= WORKOUT_SIZE) {
  return games.slice();
 }

 const excludeSet = new Set(exclude);
 const eligible =
  excludeSet.size > 0 && games.length - excludeSet.size < WORKOUT_SIZE
   ? games
   : games.filter((game) => !excludeSet.has(game.id));
 if (eligible.length <= WORKOUT_SIZE) {
  return eligible.slice();
 }

 const size = WORKOUT_SIZE;
 const previousIdSet = new Set(previousGames.map((game) => game.id));
 const fresh = eligible.filter((game) => !previousIdSet.has(game.id));
 const rng = createRng(`workout::${date}::${attempt}`);
 const categoryWeights = options?.categoryWeights;

 const fromFreshCount = Math.min(
  fresh.length,
  size - MAX_OVERLAP_WITH_YESTERDAY,
 );
 const fromFresh = pickDiverse(fresh, fromFreshCount, rng, categoryWeights);

 const fromFreshSet = new Set(fromFresh);
 const fillPool = eligible.filter((game) => !fromFreshSet.has(game));
 let fillWeights = categoryWeights;
 if (categoryWeights && categoryWeights.size > 0 && fromFresh.length > 0) {
  const pickedCategories = new Set(fromFresh.map((g) => g.primaryCategory));
  const adjusted = new Map<string, number>();
  for (const game of fillPool) {
   const cat = game.primaryCategory;
   if (adjusted.has(cat)) continue;
   const base = categoryWeights.get(cat) ?? 1;
   adjusted.set(cat, pickedCategories.has(cat) ? base * 0.01 : base);
  }
  fillWeights = adjusted;
 }
 const fill = pickDiverse(fillPool, size - fromFresh.length, rng, fillWeights);

 return [...fromFresh, ...fill];
}

export function previousDate(date: string): string {
 const [year, month, day] = date.split("-").map(Number);
 const dt = new Date(Date.UTC(year, month - 1, day));
 dt.setUTCDate(dt.getUTCDate() - 1);
 return dt.toISOString().slice(0, 10);
}

export function nextDate(date: string): string {
 const [year, month, day] = date.split("-").map(Number);
 const dt = new Date(Date.UTC(year, month - 1, day));
 dt.setUTCDate(dt.getUTCDate() + 1);
 return dt.toISOString().slice(0, 10);
}

export const WORKOUT_CHAIN_BASE = "2026-01-01";

export function dailyWorkout(
 games: readonly GameDefinition[],
 date: string,
 attempt = 0,
 exclude: readonly string[] = [],
 options?: PickWorkoutOptions,
): GameDefinition[] {
 if (games.length === 0) {
  return [];
 }
 if (games.length <= WORKOUT_SIZE) {
  return games.slice();
 }
 const hasWeights =
  options?.categoryWeights !== undefined && options.categoryWeights.size > 0;
 if (date < WORKOUT_CHAIN_BASE) {
  return pickWorkoutGames(
   games,
   date,
   options?.previousGames ?? [],
   attempt,
   exclude,
   options,
  );
 }

 if (hasWeights) {
  const yesterday =
   options?.previousGames ??
   (date === WORKOUT_CHAIN_BASE
    ? []
    : dailyWorkout(games, previousDate(date)));
  return pickWorkoutGames(games, date, yesterday, attempt, exclude, options);
 }

 let cursor = WORKOUT_CHAIN_BASE;
 let previous: GameDefinition[] = pickWorkoutGames(games, WORKOUT_CHAIN_BASE);
 while (cursor < date) {
  cursor = nextDate(cursor);
  previous = pickWorkoutGames(games, cursor, previous);
 }
 return attempt > 0
  ? pickWorkoutGames(games, date, previous, attempt, exclude)
  : previous;
}

export function localDateString(now: Date = new Date()): string {
 const year = now.getFullYear();
 const month = String(now.getMonth() + 1).padStart(2, "0");
 const day = String(now.getDate()).padStart(2, "0");
 return `${year}-${month}-${day}`;
}
