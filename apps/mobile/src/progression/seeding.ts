import type { AppDatabase } from '@/db';
import { ACHIEVEMENT_DEFINITIONS_V1, toDbAchievementDefinition } from '@/achievements';
import {
  QUEST_DEFINITIONS_V1,
  toDbQuestDefinition,
  type QuestDefinition,
} from '@/quests';
import { syncAchievements, syncQuestProgress } from './sync';

export const PROGRESSION_SEED_VERSION_KEY = 'progressionSeedVersion';

const CANONICAL_QUEST_IDS = QUEST_DEFINITIONS_V1.map(({ id }) => id);
const CANONICAL_ACHIEVEMENT_IDS = ACHIEVEMENT_DEFINITIONS_V1.map(({ id }) => id);

export function progressionSeedVersion(
  quests: readonly QuestDefinition[] = QUEST_DEFINITIONS_V1,
  achievements: readonly { id: string; version: number }[] = ACHIEVEMENT_DEFINITIONS_V1,
): string {
  const questKey = quests.map((d) => `${d.id}@${d.version}`).join(',');
  const achievementKey = achievements.map((d) => `${d.id}@${d.version}`).join(',');
  return `q${quests.length}[${questKey}]a${achievements.length}[${achievementKey}]`;
}

export async function refreshProgression(
  db: AppDatabase,
  now: Date = new Date(),
): Promise<Awaited<ReturnType<typeof syncQuestProgress>>> {
  await ensureProgressionDefinitions(db);
  const questSnapshot = await syncQuestProgress(db, now);
  await syncAchievements(db, now);
  return questSnapshot;
}

export async function initializeProgression(
  db: AppDatabase,
  now: Date = new Date(),
): Promise<void> {
  await refreshProgression(db, now);
}

async function ensureProgressionDefinitions(db: AppDatabase): Promise<void> {
  const target = progressionSeedVersion();
  let stored: unknown;
  try {
    stored = (await db.profile.ensureExists()).settings[PROGRESSION_SEED_VERSION_KEY];
  } catch {
    stored = undefined;
  }
  let catalogsPresent = false;
  if (stored === target) {
    try {
      catalogsPresent =
        (await db.quests.hasAllDefinitionIds(CANONICAL_QUEST_IDS)) &&
        (await db.achievements.hasAllDefinitionIds(CANONICAL_ACHIEVEMENT_IDS));
    } catch {
      catalogsPresent = false;
    }
  }
  if (stored !== target || !catalogsPresent) {
    for (const definition of QUEST_DEFINITIONS_V1) {
      await db.quests.upsertDefinition(toDbQuestDefinition(definition));
    }
    for (const definition of ACHIEVEMENT_DEFINITIONS_V1) {
      await db.achievements.upsertDefinition(toDbAchievementDefinition(definition));
    }
    await db.profile.update({
      settings: { [PROGRESSION_SEED_VERSION_KEY]: target },
    });
  }
}
