import { assertGameModuleSurface, defineGame } from '@/sdk';
import type { GameCategory, GameDefinition, GameModuleSurface } from '@/sdk';
import {
  getRetiredGameMetadata,
  RETIRED_GAME_METADATA,
  setRetiredGameMetadataForTests,
  type RetiredGameMetadata,
} from './retired';

export type { GameCategory, GameDefinition } from '@/sdk';
export {
  getRetiredGameMetadata,
  RETIRED_GAME_METADATA,
  setRetiredGameMetadataForTests,
};
export type { RetiredGameMetadata };

export interface ResolvedGameMetadata {
  readonly id: string;
  readonly name: string;
  readonly primaryCategory: GameCategory;
  readonly secondaryDomains: readonly GameCategory[];
  readonly retired: boolean;
  readonly retiredAtVersion?: string;
  readonly supersededByGameId?: string;
  readonly definition?: GameDefinition;
}

let registeredGames: readonly GameDefinition[] = [];

export type GameModuleLoader = () => Promise<unknown>;

export interface RegisterGameOptions {
  loaders?: Readonly<Record<string, GameModuleLoader>>;
}

type SurfaceVerdict =
  | { status: 'ok'; moduleSurface: GameModuleSurface }
  | { status: 'rejected'; error: Error };

const verdicts = new Map<string, SurfaceVerdict>();

let rejectedGameIds: readonly string[] = [];

export function registerGameDefinitions(
  definitions: readonly GameDefinition[],
  options: RegisterGameOptions = {},
): void {
  registeredGames = definitions.map(defineGame);
  verdicts.clear();
  rejectedGameIds = [];
  registeredLoaders = options.loaders ?? undefined;
}

let registeredLoaders: Readonly<Record<string, GameModuleLoader>> | undefined;

export function getRejectedGameIds(): readonly string[] {
  return rejectedGameIds;
}

function recordRejection(gameId: string, error: Error): void {
  if (!rejectedGameIds.includes(gameId)) {
    rejectedGameIds = [...rejectedGameIds, gameId];
  }
   
  console.error(`[registry] ${error.message}`);
}

export async function getValidatedGameModule(
  gameId: string,
): Promise<GameModuleSurface> {
  const loaders = registeredLoaders;
  if (!loaders) {
    throw new Error(
      `No game module loaders registered; ${gameId} cannot be resolved. ` +
        'Call registerGameDefinitions(registry, { loaders: gameScreenLoaders }) at startup.',
    );
  }
  const loader = loaders[gameId];
  if (!loader) {
    throw new Error(`No module loader registered for game "${gameId}".`);
  }

  const cached = verdicts.get(gameId);
  if (cached?.status === 'rejected') {
    throw cached.error;
  }
  if (cached?.status === 'ok') {
    return cached.moduleSurface;
  }

  let moduleSurface: GameModuleSurface;
  try {
    moduleSurface = (await loader()) as GameModuleSurface;
  } catch (error) {
    const wrapped = new Error(
      `GameModuleSurface: ${gameId} could not be imported — ` +
        `${error instanceof Error ? error.message : String(error)}`,
    );
    wrapped.name = 'GameModuleSurfaceError';
    throw wrapped;
  }

  try {
    assertGameModuleSurface(gameId, moduleSurface);
  } catch (error) {
    const wrapped = error instanceof Error ? error : new Error(String(error));
    verdicts.set(gameId, { status: 'rejected', error: wrapped });
    recordRejection(gameId, wrapped);
    throw wrapped;
  }

  verdicts.set(gameId, { status: 'ok', moduleSurface });
  return moduleSurface;
}

export async function preflightGameModules(): Promise<readonly string[]> {
  const loaders = registeredLoaders;
  if (!loaders) return rejectedGameIds;
  await Promise.all(
    registeredGames.map(async (game) => {
      if (!loaders[game.id]) return;
      try {
        await getValidatedGameModule(game.id);
      } catch {
      }
    }),
  );
  return rejectedGameIds;
}

export function resetGameModuleValidationForTests(): void {
  verdicts.clear();
  rejectedGameIds = [];
  registeredLoaders = undefined;
}

export function getAllGameDefinitions(): readonly GameDefinition[] {
  return registeredGames;
}

export function getPlayableGames(): readonly GameDefinition[] {
  return registeredGames;
}

export function getGameDefinition(id: string): GameDefinition | undefined {
  return registeredGames.find((game) => game.id === id);
}

export function resolveGameMetadata(
  id: string,
  retiredOverride?: Readonly<Record<string, RetiredGameMetadata>>,
): ResolvedGameMetadata | undefined {
  const active = getGameDefinition(id);
  if (active) {
    return {
      id: active.id,
      name: active.name,
      primaryCategory: active.primaryCategory,
      secondaryDomains: active.secondaryDomains ?? [],
      retired: false,
      definition: active,
    };
  }
  const retired = getRetiredGameMetadata(id, retiredOverride);
  if (retired) {
    return {
      id: retired.id,
      name: retired.name,
      primaryCategory: retired.primaryCategory,
      secondaryDomains: retired.secondaryDomains ?? [],
      retired: true,
      retiredAtVersion: retired.retiredAtVersion,
      supersededByGameId: retired.supersededByGameId,
    };
  }
  return undefined;
}
