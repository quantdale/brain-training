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
import type { LogicDeductionAction } from "./types";

export interface LogicDeductionQaForceStateHooks extends QaForceStateHooks {
  forceTimeout(): void;
}

export function createLogicDeductionQaForceStateHooks(
  dispatch: Dispatch<LogicDeductionAction>,
): LogicDeductionQaForceStateHooks {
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
    forceTimeout: () => {
      assertDevOnly();
      dispatch({ type: "qa/force-timeout" });
    },
    forceState: (patch) => {
      assertDevOnly();
      dispatch({ type: "qa/force-state", patch });
    },
  };
}

export function createLogicDeductionTutorialLifecycle(
  store: TutorialStore = createInMemoryTutorialStore(),
): TutorialLifecycle {
  return createTutorialLifecycle(store);
}
