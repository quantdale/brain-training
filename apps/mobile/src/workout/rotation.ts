import { createRng } from "@/sdk";
import {
  DAILY_MIX_TEMPLATE,
  focusTemplates,
  type WorkoutTemplate,
} from "./templates";

const ROTATION_SEED = "workout-template-rotation::v1";

const ROTATION_ORDER: readonly string[] = createRng(
  ROTATION_SEED,
).shuffle(focusTemplates().map((template) => template.id));

export function dayIndexFromBase(date: string): number {
  const [year, month, day] = date.split("-").map(Number);
  if (
    Number.isNaN(year) ||
    Number.isNaN(month) ||
    Number.isNaN(day)
  ) {
    return 0;
  }
  const ms =
    Date.UTC(year, month - 1, day) - Date.UTC(2026, 0, 1);
  return Math.round(ms / (24 * 60 * 60 * 1000));
}

export function rotatedTemplateForDate(date: string): WorkoutTemplate {
  const templates = focusTemplates();
  const byId = new Map(templates.map((template) => [template.id, template]));
  const index = ((dayIndexFromBase(date) % ROTATION_ORDER.length) +
    ROTATION_ORDER.length) %
    ROTATION_ORDER.length;
  const id = ROTATION_ORDER[index] ?? templates[0]?.id ?? "";
  return byId.get(id) ?? DAILY_MIX_TEMPLATE;
}

export interface RotationSuggestionOptions {
  skipTemplateIds?: readonly string[];
}

export function rotationSuggestions(
  date: string,
  options: RotationSuggestionOptions = {},
): WorkoutTemplate[] {
  const skip = new Set(options.skipTemplateIds ?? []);
  const templates = focusTemplates();
  const byId = new Map(templates.map((template) => [template.id, template]));

  const start = ((dayIndexFromBase(date) % ROTATION_ORDER.length) +
    ROTATION_ORDER.length) %
    ROTATION_ORDER.length;
  const ordered: WorkoutTemplate[] = [];
  for (let step = 0; step < ROTATION_ORDER.length; step += 1) {
    const id = ROTATION_ORDER[(start + step) % ROTATION_ORDER.length];
    const template = id === undefined ? undefined : byId.get(id);
    if (template && !skip.has(template.id)) {
      ordered.push(template);
    }
  }
  if (!skip.has(DAILY_MIX_TEMPLATE.id)) {
    ordered.push(DAILY_MIX_TEMPLATE);
  }
  return ordered;
}
