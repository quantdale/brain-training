import { createContext, useContext, type ReactNode } from 'react';
import type { DifficultyLevel } from '@/sdk';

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

export function useGameLaunchParams(): GameLaunchParams {
  return useContext(GameLaunchParamsContext);
}
