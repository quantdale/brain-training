import type { GameDefinition, GameScreenProps } from './types/game-definition';

/** A module as the host actually receives it, after a dynamic `import()`. */
export type GameModuleSurface = {
  default?: unknown;
  gameDefinition?: unknown;
  [key: string]: unknown;
};

/** The members the host depends on, in the order the message lists them. */
export const REQUIRED_MODULE_MEMBERS = ['default'] as const;

/** The error thrown for a non-conforming module. Named so callers can classify. */
export const GAME_MODULE_SURFACE_ERROR = 'GameModuleSurfaceError';

export class GameModuleSurfaceError extends Error {
  readonly gameId: string;
  readonly missing: readonly string[];

  constructor(gameId: string, missing: readonly string[], problems: readonly string[]) {
    const detail = problems.length > 0 ? ` (${problems.join('; ')})` : '';
    super(
      `GameModuleSurface: ${gameId} does not satisfy the module contract — ` +
        `missing or invalid: ${missing.join(', ')}${detail}. ` +
        `The host needs ${REQUIRED_MODULE_MEMBERS.join(' and ')} on the module's default export path.`,
    );
    this.name = GAME_MODULE_SURFACE_ERROR;
    this.gameId = gameId;
    this.missing = missing;
  }
}

function isComponentLike(value: unknown): boolean {
  if (typeof value === 'function') {
    return true;
  }
  // INVARIANT: React.memo/forwardRef components are objects exposing $$typeof or render, not functions.
  if (typeof value === 'object' && value !== null) {
    const record = value as { $$typeof?: unknown; render?: unknown };
    return typeof record.render === 'function' || record.$$typeof !== undefined;
  }
  return false;
}

function isFrozenDefinition(value: unknown): value is GameDefinition {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { id?: unknown }).id === 'string' &&
    typeof (value as { name?: unknown }).name === 'string'
  );
}

/**
 * Pure surface check. Returns the failures rather than throwing, so the caller
 * controls the error boundary and a caller that only wants to REPORT (the
 * catalog test) does not have to catch.
 */
export function inspectGameModuleSurface(
  gameId: string,
  moduleSurface: GameModuleSurface | null | undefined,
): { missing: string[]; problems: string[] } {
  const missing: string[] = [];
  const problems: string[] = [];

  if (moduleSurface === null || moduleSurface === undefined) {
    return {
      missing: [...REQUIRED_MODULE_MEMBERS],
      problems: ['the dynamic import resolved to nothing'],
    };
  }

  const screen = moduleSurface.default;
  if (screen === undefined) {
    missing.push('default');
  } else if (!isComponentLike(screen)) {
    problems.push(`"default" is ${typeof screen}, not a component`);
  }

  // INVARIANT: gameDefinition is optional on the runtime module (catalog comes from game.json), but when present its id must match gameId.
  const definition = moduleSurface.gameDefinition;
  if (definition !== undefined) {
    if (!isFrozenDefinition(definition)) {
      problems.push('"gameDefinition" is present but is not a game definition object');
    } else if (definition.id !== gameId) {
      problems.push(`"gameDefinition.id" is "${definition.id}", expected "${gameId}"`);
    }
  }

  return { missing, problems };
}

/**
 * Validate a game module's runtime surface, throwing a typed error naming the
 * module and every missing member. Call this from the registration path so a
 * non-conforming module fails fast at boot.
 *
 * `GameScreenProps` is referenced in the signature's documentation rather than
 * the parameter type on purpose: the props a screen accepts are a TYPE-level
 * contract the compiler already checks, while this function guards the
 * RUNTIME members, which `tsc` cannot see.
 */
export function assertGameModuleSurface(
  gameId: string,
  moduleSurface: GameModuleSurface | null | undefined,
): asserts moduleSurface is GameModuleSurface {
  const { missing, problems } = inspectGameModuleSurface(gameId, moduleSurface);
  if (missing.length > 0 || problems.length > 0) {
    throw new GameModuleSurfaceError(gameId, missing, problems);
  }
}

/** The prop contract a validated screen is expected to accept. */
export type ValidatedScreenProps = GameScreenProps;
