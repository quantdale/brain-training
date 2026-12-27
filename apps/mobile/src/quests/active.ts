import { localDateKey, periodKeyFor } from "./period";
import type { QuestDefinition } from "./types";

export const DAILY_QUEST_SLOTS = 3;
export const WEEKLY_QUEST_SLOTS = 3;

const BASELINE_DAILY_IDS = new Set(["qd3", "qdx"]);
const BASELINE_WEEKLY_IDS = new Set(["qw-memory"]);

export function selectActiveQuests(
 definitions: readonly QuestDefinition[],
 now: Date,
): QuestDefinition[] {
 return selectActiveQuestsForDate(definitions, localDateKey(now));
}

export function selectActiveQuestsForDate(
 definitions: readonly QuestDefinition[],
 day: string,
): QuestDefinition[] {
 const dailyKey = periodKeyFor("daily", day);
 const weeklyKey = periodKeyFor("weekly", day);
 const daily = definitions.filter((d) => d.kind === "daily");
 const weekly = definitions.filter((d) => d.kind === "weekly");
 const longterm = definitions.filter((d) => d.kind === "longterm");

 const baselineDaily = daily.filter((d) => BASELINE_DAILY_IDS.has(d.id));
 const nonBaselineDaily = daily.filter((d) => !BASELINE_DAILY_IDS.has(d.id));
 const baselineWeekly = weekly.filter((d) => BASELINE_WEEKLY_IDS.has(d.id));
 const nonBaselineWeekly = weekly.filter((d) => !BASELINE_WEEKLY_IDS.has(d.id));

 const dailyRemaining = Math.max(0, DAILY_QUEST_SLOTS - baselineDaily.length);
 const weeklyRemaining = Math.max(
  0,
  WEEKLY_QUEST_SLOTS - baselineWeekly.length,
 );

 const dailyPicked = pickStable(
  nonBaselineDaily,
  dailyKey,
  dailyRemaining,
 );
 const weeklyPicked = pickStable(
  nonBaselineWeekly,
  weeklyKey,
  weeklyRemaining,
 );

 const dailyActive = [...baselineDaily, ...dailyPicked];
 const weeklyActive = [...baselineWeekly, ...weeklyPicked];

 const active = [...dailyActive, ...weeklyActive, ...longterm];
 return sortByCatalogOrder(definitions, active);
}

export function pickStable<T extends { id: string }>(
 pool: readonly T[],
 seed: string,
 count: number,
): T[] {
 if (pool.length <= count) {
  return [...pool];
 }
 const scored = pool.map((item, index) => ({
  item,
  index,
  score: hashScore(`${seed} ${item.id}`),
 }));
 scored.sort((a, b) => a.score - b.score || a.index - b.index);
 return scored.slice(0, count).map((s) => s.item);
}

function sortByCatalogOrder<T extends { id: string }>(
 catalog: readonly T[],
 selected: readonly T[],
): T[] {
 const order = new Map(catalog.map((item, index) => [item.id, index]));
 return [...selected].sort(
  (a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0),
 );
}

function hashScore(input: string): number {
 let hash = 0x811c9dc5;
 for (let i = 0; i < input.length; i++) {
  hash ^= input.charCodeAt(i);
  hash = Math.imul(hash, 0x01000193);
 }
 return hash >>> 0;
}
