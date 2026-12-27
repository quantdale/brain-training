export function randomSeed(): string {
  return String(Math.floor(Math.random() * 0xffffffff));
}

export function resolveSessionSeed(seed?: string | number): string {
  return seed !== undefined ? String(seed) : randomSeed();
}

let sessionCounter = 0;

// INVARIANT: Monotonic counter + random suffix keep session IDs collision-free within the same millisecond and across app restarts.
export function createSessionId(gameId: string): string {
  sessionCounter += 1;
  return `${gameId}-${Date.now().toString(36)}-${sessionCounter.toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;
}
