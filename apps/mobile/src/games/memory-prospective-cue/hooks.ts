import {
  assertDevOnly,
  createInMemoryTutorialStore,
  createTutorialLifecycle,
} from "@/sdk";
import type {
  QaForceStateHooks,
  TutorialLifecycle,
  TutorialStore,
} from "@/sdk";
import type { Dispatch } from "react";

import { GAME_ID } from "./types";
import type { ProspectiveCueAction } from "./types";

export function createProspectiveCueQaForceStateHooks(
  dispatch: Dispatch<ProspectiveCueAction>,
): QaForceStateHooks {
  return {
    gameId: GAME_ID,
    forceWin: () => {
      assertDevOnly();
      dispatch({ type: "qa/force-win" });
    },
    forceLose: () => {
      assertDevOnly();
      dispatch({ type: "qa/force-lose" });
    },
    forceState: (patch) => {
      assertDevOnly();
      dispatch({ type: "qa/force-state", patch });
    },
  };
}

export function createProspectiveCueTutorialLifecycle(
  store: TutorialStore = createInMemoryTutorialStore(),
): TutorialLifecycle {
  return createTutorialLifecycle(store);
}
