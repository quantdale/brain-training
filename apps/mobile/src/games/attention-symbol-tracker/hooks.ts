import {
  assertDevOnly,
  createInMemoryTutorialStore,
  createTutorialLifecycle,
} from '@/sdk';
import type {
  QaForceStateHooks,
  TutorialLifecycle,
  TutorialStore,
} from '@/sdk';
import type { Dispatch } from 'react';

import { GAME_ID } from './types';
import type { SymbolTrackerAction, SymbolTrackerPhase } from './types';

export interface SymbolTrackerQaForceStateHooks extends QaForceStateHooks {
  forceTimeout(): void;
}

export function createSymbolTrackerQaForceStateHooks(
  dispatch: Dispatch<SymbolTrackerAction>,
  getPhase?: () => SymbolTrackerPhase | null,
): SymbolTrackerQaForceStateHooks {
  return {
    gameId: GAME_ID,
    forceWin: () => {
      assertDevOnly();
      dispatch({ type: 'qa/force-win' });
    },
    forceLose: () => {
      assertDevOnly();
      dispatch({ type: 'qa/force-lose' });
    },
    forceTimeout: () => {
      assertDevOnly();
      const phase = getPhase?.() ?? 'observe';
      if (phase === 'respond') {
        dispatch({ type: 'respond-deadline' });
      } else {
        dispatch({ type: 'observe-tick' });
      }
    },
    forceState: (patch) => {
      assertDevOnly();
      dispatch({ type: 'qa/force-state', patch });
    },
  };
}

export function createSymbolTrackerTutorialLifecycle(
  store: TutorialStore = createInMemoryTutorialStore(),
): TutorialLifecycle {
  return createTutorialLifecycle(store);
}
