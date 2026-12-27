import { createRng, GAME_CATEGORIES } from "@/sdk";
import type { GameCategory, GameDefinition, Rng } from "@/sdk";
import {
  createWorkoutMetadata,
  templateSelectionSeed,
  type WorkoutKind,
  type WorkoutLength,
  type WorkoutMetadata,
} from "./metadata";
import {
  reorderByWeakDomains,
  rankByRecency,
  type DomainRating,
  type PersonalizeOptions,
} from "./personalize";

export interface WorkoutLengthSpec {
  id: WorkoutLength;
  gameCount: number;
  label: string;
  estimatedMinutes?: number;
}

export const WORKOUT_LENGTHS: readonly WorkoutLengthSpec[] = [
  { id: "short", gameCount: 2, label: "Short", estimatedMinutes: 4 },
  { id: "standard", gameCount: 4, label: "Standard", estimatedMinutes: 8 },
  { id: "extended", gameCount: 6, label: "Extended", estimatedMinutes: 12 },
];

export type DailyRitualLength = "short" | "standard";

export const DAILY_RITUAL_LENGTHS: readonly DailyRitualLength[] = [
  "short",
  "standard",
];

export const DAILY_RITUAL_LENGTH_SETTING_KEY = "dailyRitualLength";

export function isDailyRitualLength(value: unknown): value is DailyRitualLength {
  return value === "short" || value === "standard";
}

export const DEFAULT_WORKOUT_LENGTH: WorkoutLength = "standard";

export function workoutLengthSpec(id: WorkoutLength): WorkoutLengthSpec {
  const spec = WORKOUT_LENGTHS.find((candidate) => candidate.id === id);
  if (!spec) {
    throw new Error(`Unknown workout length: ${id}`);
  }
  return spec;
}

export function gameCountForLength(id: WorkoutLength): number {
  return workoutLengthSpec(id).gameCount;
}

export const MAX_WORKOUT_GAME_IDS = Math.max(
  ...WORKOUT_LENGTHS.map((spec) => spec.gameCount),
);

export const MAX_WORKOUT_LEG_INDEX = MAX_WORKOUT_GAME_IDS - 1;

export function estimatedWorkoutMinutes(id: WorkoutLength): number | null {
  const minutes = workoutLengthSpec(id).estimatedMinutes;
  return typeof minutes === "number" && Number.isFinite(minutes) && minutes > 0
    ? minutes
    : null;
}

export interface WorkoutTemplate {
  id: string;
  name: string;
  description: string;
  kind: WorkoutKind;
  focus: GameCategory | null;
  lengths: readonly WorkoutLength[];
}

function categorySlug(category: GameCategory): string {
  return category
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export const DAILY_MIX_TEMPLATE: WorkoutTemplate = {
  id: "daily-mix",
  name: "Today's Workout",
  description: "The balanced daily mix across all domains.",
  kind: "daily",
  focus: null,
  lengths: ["short", "standard"],
};

export function focusTemplates(): WorkoutTemplate[] {
  return GAME_CATEGORIES.map((category) => ({
    id: `focus-${categorySlug(category)}`,
    name: `${category} Focus`,
    description: `A targeted workout training ${category} games.`,
    kind: "template" as const,
    focus: category,
    lengths: ["short", "standard", "extended"] as const,
  }));
}

export function allWorkoutTemplates(): WorkoutTemplate[] {
  return [DAILY_MIX_TEMPLATE, ...focusTemplates()];
}

export function getWorkoutTemplate(id: string): WorkoutTemplate | null {
  return allWorkoutTemplates().find((template) => template.id === id) ?? null;
}

export interface TemplateSelectionInput {
  games: readonly GameDefinition[];
  template: WorkoutTemplate;
  length: WorkoutLength;
  date: string;
  attempt?: number;
  exclude?: readonly string[];
}

export interface TemplateSelection {
  games: GameDefinition[];
  seed: string;
  metadata: WorkoutMetadata;
}

export function selectTemplateWorkout(
  input: TemplateSelectionInput,
): TemplateSelection {
  const { games, template, length, date } = input;
  const attempt = input.attempt ?? 0;
  const excludeSet = new Set(input.exclude ?? []);
  if (template.kind !== "template" || template.focus === null) {
    throw new Error(
      `selectTemplateWorkout: "${template.id}" is not a startable template`,
    );
  }

  const count = Math.max(0, gameCountForLength(length));
  const eligible = games.filter((game) => !excludeSet.has(game.id));
  const seed = templateSelectionSeed(date, template.id, length, attempt);
  const rng = createRng(seed);
  const focus = template.focus;

  const primary = rng.shuffle(
    eligible.filter((game) => game.primaryCategory === focus),
  );
  const secondary = rng.shuffle(
    eligible.filter(
      (game) =>
        game.primaryCategory !== focus &&
        game.secondaryDomains?.includes(focus) === true,
    ),
  );

  const picked = [...primary, ...secondary].slice(0, count);
  if (picked.length < count) {
    const taken = new Set(picked.map((game) => game.id));
    const rest = eligible.filter((game) => !taken.has(game.id));
    picked.push(...pickRest(rest, count - picked.length, rng));
  }

  return {
    games: picked,
    seed,
    metadata: createWorkoutMetadata({
      kind: "template",
      templateId: template.id,
      length,
      focus: template.focus,
    }),
  };
}

function pickRest(
  rest: readonly GameDefinition[],
  count: number,
  rng: Rng,
): GameDefinition[] {
  if (count <= 0) {
    return [];
  }
  return rng.shuffle([...rest]).slice(0, count);
}

export interface TemplatePersonalizationInput {
  domainRatings: readonly DomainRating[];
  recentGameIds: readonly string[];
  seed: string;
  options?: PersonalizeOptions;
}

export function applyTemplatePersonalization(
  selection: readonly GameDefinition[],
  input: TemplatePersonalizationInput,
): GameDefinition[] {
  if (selection.length === 0) {
    return [];
  }
  const rng = createRng(`${input.seed}::personalized`);
  return reorderByWeakDomains(
    rankByRecency(selection, input.recentGameIds),
    input.domainRatings,
    rng,
    input.options ?? {},
  );
}
