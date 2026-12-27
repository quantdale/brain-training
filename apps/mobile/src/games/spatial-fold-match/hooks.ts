import {
  assertDevOnly,
  createInMemoryTutorialStore,
  createTutorialLifecycle as createSdkTutorialLifecycle,
} from '@/sdk';
import type { QaForceStateHooks, TutorialLifecycle, TutorialStore } from '@/sdk';
import type { Dispatch } from 'react';

import { GAME_ID } from './types';
import type { SpatialFoldMatchAction } from './types';

export function createSpatialFoldMatchQaForceStateHooks(
  dispatch: Dispatch<SpatialFoldMatchAction>,
): QaForceStateHooks {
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
    forceState: (patch) => {
      assertDevOnly();
      dispatch({ type: 'qa/force-state', patch });
    },
  };
}

export function createSpatialFoldMatchTutorialLifecycle(
  store: TutorialStore = createInMemoryTutorialStore(),
): TutorialLifecycle {
  return createSdkTutorialLifecycle(store);
}
