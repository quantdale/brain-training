export const GOLDEN_TRIO_GAME_IDS = [
  'attention-flanker-arrows',
  'memory-grid-recall',
  'math-deal-hunter',
] as const;

export type GoldenTrioGameId = (typeof GOLDEN_TRIO_GAME_IDS)[number];

export const GOLDEN_TRIO_WELCOME_PILL = '100% offline · stays on your device';

export function shouldUseGoldenTrio(totalCompletedSessions: number): boolean {
  return (
    Number.isFinite(totalCompletedSessions) &&
    totalCompletedSessions >= 0 &&
    Math.floor(totalCompletedSessions) === 0
  );
}

export function isGoldenTrioGameIds(gameIds: readonly string[]): boolean {
  return (
    gameIds.length === GOLDEN_TRIO_GAME_IDS.length &&
    GOLDEN_TRIO_GAME_IDS.every((id, index) => gameIds[index] === id)
  );
}
