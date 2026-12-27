import { getDb } from '@/db';
import { hydrateAndConfigureSeenItemsStorage } from './seen-items-storage';

export type BootstrapStage =
  | 'database'
  | 'catalog-registry'
  | 'progression'
  | 'preferences';

export type BootstrapStageClass = 'foundational' | 'ancillary';

export type FoundationalBootstrapStage =
  | 'database'
  | 'catalog-registry'
  | 'progression';

export const BOOTSTRAP_STAGE_CLASS: Readonly<
  Record<BootstrapStage, BootstrapStageClass>
> = {
  database: 'foundational',
  'catalog-registry': 'foundational',
  progression: 'foundational',
  preferences: 'ancillary',
};

export const FOUNDATIONAL_BOOTSTRAP_STAGES: readonly FoundationalBootstrapStage[] = [
  'database',
  'catalog-registry',
  'progression',
];

export interface BootstrapPreferences {
  readonly themeId?: string;
  readonly sfx?: boolean;
  readonly haptics?: boolean;
  readonly reduceAnimations?: boolean;
}

export interface BootstrapDiagnostic {
  readonly stage: BootstrapStage;
  readonly classification: BootstrapStageClass;
  readonly message: string;
}

export interface BootstrapReady {
  readonly status: 'ready';
  readonly preferences: BootstrapPreferences;
  readonly diagnostics: readonly BootstrapDiagnostic[];
}

export interface BootstrapRecoveryRequired {
  readonly status: 'recovery-required';
  readonly failedStage: FoundationalBootstrapStage;
  readonly error: Error;
  readonly diagnostics: readonly BootstrapDiagnostic[];
}

export type BootstrapOutcome = BootstrapReady | BootstrapRecoveryRequired;

export interface BootstrapDependencies {
  initializeDatabase(): Promise<void>;
  registerCatalog(): void;
  initializeProgression(now: Date): Promise<void>;
  readPreferences(): Promise<BootstrapPreferences>;
  configureSeenItems?(): Promise<void>;
  now?(): Date;
}

export function toBootstrapError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function diagnosticFor(
  stage: BootstrapStage,
  error: unknown,
): BootstrapDiagnostic {
  return {
    stage,
    classification: BOOTSTRAP_STAGE_CLASS[stage],
    message: toBootstrapError(error).message,
  };
}

export async function runBootstrap(
  deps: BootstrapDependencies,
): Promise<BootstrapOutcome> {
  const diagnostics: BootstrapDiagnostic[] = [];
  const now = deps.now?.() ?? new Date();

  for (const stage of FOUNDATIONAL_BOOTSTRAP_STAGES) {
    try {
      if (stage === 'database') {
        await deps.initializeDatabase();
      } else if (stage === 'catalog-registry') {
        deps.registerCatalog();
      } else {
        await deps.initializeProgression(now);
      }
    } catch (error) {
      const diagnostic = diagnosticFor(stage, error);
      diagnostics.push(diagnostic);
      return {
        status: 'recovery-required',
        failedStage: stage,
        error: toBootstrapError(error),
        diagnostics,
      };
    }
  }

  let preferences: BootstrapPreferences = {};
  try {
    preferences = await deps.readPreferences();
  } catch (error) {
    diagnostics.push(diagnosticFor('preferences', error));
  }

  try {
    if (deps.configureSeenItems) {
      await deps.configureSeenItems();
    } else {
      let db: ReturnType<typeof getDb> | null = null;
      try {
        db = getDb();
      } catch {
        db = null;
      }
      if (db?.profile) {
        await hydrateAndConfigureSeenItemsStorage(db.profile);
      }
    }
  } catch {
  }

  return { status: 'ready', preferences, diagnostics };
}
