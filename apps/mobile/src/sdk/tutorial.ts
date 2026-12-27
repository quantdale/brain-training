import { assertDevOnly } from './types/qa';

export interface TutorialState {
  readonly completed: boolean;
  readonly replayRequested: boolean;
  readonly version: string | null;
}

/** Minimal persistence seam; the db layer implements this in Phase 1+. */
export interface TutorialStore {
  getTutorialState(gameId: string): TutorialState | null;
  setTutorialState(gameId: string, state: TutorialState): void;
}

export interface TutorialLifecycle {
  shouldShowTutorial(gameId: string): boolean;
  complete(gameId: string): void;
  requestReplay(gameId: string): void;
  clearReplay(gameId: string): void;
  skipForQa(gameId: string): void;
  getState(gameId: string): TutorialState;
}

/** Default in-memory store (map-backed). */
export function createInMemoryTutorialStore(): TutorialStore {
  const states = new Map<string, TutorialState>();
  return {
    getTutorialState: (gameId) => states.get(gameId) ?? null,
    setTutorialState: (gameId, state) => {
      states.set(gameId, { completed: state.completed, replayRequested: state.replayRequested, version: state.version });
    },
  };
}

/** Persistence callback for the write-through store (sync or async). */
export type TutorialPersist = (
  gameId: string,
  state: TutorialState,
) => void | Promise<void>;

export interface WriteThroughTutorialStoreOptions {
  initial?: Readonly<Record<string, TutorialState>>;
  persist: TutorialPersist;
  onPersistError?: (gameId: string, error: unknown) => void;
}

/**
 * Synchronous `TutorialStore` over an async durable repository.
 *
 * The SDK contract is synchronous (game screens read tutorial state during
 * render), while the repository is async. This adapter starts from a hydrated
 * snapshot and queues every `setTutorialState` to `persist` in call order, so
 * reads always see the latest in-memory state and writes land in the same
 * order the player produced them. `flush()` resolves when every queued write
 * has settled; production does not depend on process death timing — a crash
 * before the SQLite commit leaves the tutorial un-completed, which is the
 * honest state (the write is replayed on the next completion).
 */
export interface WriteThroughTutorialStore extends TutorialStore {
  flush(): Promise<void>;
}

export function createWriteThroughTutorialStore(
  options: WriteThroughTutorialStoreOptions,
): WriteThroughTutorialStore {
  const states = new Map<string, TutorialState>(Object.entries(options.initial ?? {}));
  let queue: Promise<void> = Promise.resolve();

  return {
    getTutorialState: (gameId) => states.get(gameId) ?? null,
    setTutorialState: (gameId, state) => {
      const snapshot: TutorialState = {
        completed: state.completed,
        replayRequested: state.replayRequested,
        version: state.version,
      };
      states.set(gameId, snapshot);
      queue = queue
        .then(() => options.persist(gameId, snapshot))
        .catch((error: unknown) => {
          options.onPersistError?.(gameId, error);
        });
    },
    flush: () => queue,
  };
}

const NOT_SEEN: TutorialState = Object.freeze({ completed: false, replayRequested: false, version: null });

/** Reference `TutorialLifecycle` over any `TutorialStore`. */
export function createTutorialLifecycle(store: TutorialStore = createInMemoryTutorialStore(), tutorialVersion: string = '1.0.0'): TutorialLifecycle {
  const stateFor = (gameId: string): TutorialState => store.getTutorialState(gameId) ?? NOT_SEEN;

  return {
    shouldShowTutorial: (gameId) => {
      const state = stateFor(gameId);
      return !state.completed || state.version !== tutorialVersion || state.replayRequested;
    },
    complete: (gameId) => {
      store.setTutorialState(gameId, { completed: true, replayRequested: false, version: tutorialVersion });
    },
    requestReplay: (gameId) => {
      const state = stateFor(gameId);
      store.setTutorialState(gameId, { completed: state.completed, replayRequested: true, version: state.version });
    },
    clearReplay: (gameId) => {
      const state = stateFor(gameId);
      store.setTutorialState(gameId, { completed: state.completed, replayRequested: false, version: state.version });
    },
    skipForQa: (gameId) => {
      assertDevOnly();
      store.setTutorialState(gameId, { completed: true, replayRequested: false, version: tutorialVersion });
    },
    getState: stateFor,
  };
}
