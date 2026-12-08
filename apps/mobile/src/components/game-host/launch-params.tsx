import { createContext, useContext, type ReactNode } from 'react';
import type { DifficultyLevel } from '@/sdk';

/** Route-level launch preferences forwarded from `/game-detail/[id]`. */
export interface GameLaunchParams {
  readonly initialDifficulty?: DifficultyLevel;
  readonly skipIntro: boolean;
}

const DEFAULT_LAUNCH_PARAMS: GameLaunchParams = {
  initialDifficulty: undefined,
  skipIntro: false,
};

const GameLaunchParamsContext = createContext<GameLaunchParams>(DEFAULT_LAUNCH_PARAMS);

export function GameLaunchParamsProvider({
  value,
  children,
}: {
  readonly value: GameLaunchParams;
  readonly children?: ReactNode;
}) {
  return (
    <GameLaunchParamsContext.Provider value={value}>
      {children}
    </GameLaunchParamsContext.Provider>
  );
}

/** Read validated `?difficulty=` and `?skipIntro=1` launch params for the current game route. */
export function useGameLaunchParams(): GameLaunchParams {
  return useContext(GameLaunchParamsContext);
}
