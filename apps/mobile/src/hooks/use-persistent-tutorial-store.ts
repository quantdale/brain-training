import { useEffect, useState } from 'react';

import { getDb } from '@/db';
import {
  createInMemoryTutorialStore,
  createWriteThroughTutorialStore,
  type TutorialStore,
} from '@/sdk';

interface HydratedTutorialStore {
  gameId: string;
  store: TutorialStore;
}

export function usePersistentTutorialStore(
  gameId: string | undefined,
): TutorialStore | null {
  const [hydrated, setHydrated] = useState<HydratedTutorialStore | null>(null);

  useEffect(() => {
    if (gameId === undefined) {
      return;
    }

    let cancelled = false;

    const hydrate = async () => {
      let store: TutorialStore;
      try {
        const db = getDb();
        const persisted = await db.tutorials.getTutorialState(gameId);
        if (cancelled) {
          return;
        }
        store = createWriteThroughTutorialStore({
          initial: persisted === null ? {} : { [gameId]: persisted },
          persist: (id, state) => getDb().tutorials.setTutorialState(id, state),
          onPersistError: (id, error) => {
            console.error(
              JSON.stringify({
                level: 'error',
                component: 'tutorial-store',
                gameId: id,
                message: error instanceof Error ? error.message : String(error),
              }),
            );
          },
        });
      } catch (error) {
        if (cancelled) {
          return;
        }
        console.error(
          '[tutorial] hydration failed; falling back to a process-local store',
          error,
        );
        store = createInMemoryTutorialStore();
      }
      setHydrated({ gameId, store });
    };

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [gameId]);

  return hydrated !== null && hydrated.gameId === gameId ? hydrated.store : null;
}
