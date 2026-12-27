/**
 * True in development builds. `__DEV__` is provided by the React Native
 * runtime and is `false` in release builds.
 */
export function isDevBuild(): boolean {
  return typeof __DEV__ !== 'undefined' ? __DEV__ : false;
}

/** Guard for dev-only hooks: throws when invoked outside a dev build. */
export function assertDevOnly(): void {
  // SAFETY: QA force-state hooks are strictly dev-only and must fail closed in production builds.
  if (!isDevBuild()) {
    throw new Error('QA force-state hooks are dev-only and must not run in production builds.');
  }
}

/**
 * Typed interface games implement to force QA states. All methods are
 * dev-only; games should call `assertDevOnly()` at the top of each method.
 */
export interface QaForceStateHooks {
  readonly gameId: string;
  forceWin(): void;
  forceLose(): void;
  forceState?(patch: Readonly<Record<string, unknown>>): void;
}

/**
 * Safe default: does nothing (and refuses to run in production builds).
 * Games use this until they implement real hooks.
 */
export function createNoopQaForceStateHooks(gameId: string): QaForceStateHooks {
  return {
    gameId,
    forceWin: () => {
      assertDevOnly();
    },
    forceLose: () => {
      assertDevOnly();
    },
    forceState: () => {
      assertDevOnly();
    },
  };
}
