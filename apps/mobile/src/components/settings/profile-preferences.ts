// SAFETY: Serialize preference writes and import/wipe behind one writer lane, draining accepted writes before restore and latching failed canonical reads so pre-import values cannot replay.
let pending: Promise<unknown> = Promise.resolve();
let authoritativeChanges = 0;
let hydrationRequired = false;

export function requirePreferenceHydration(): void {
  hydrationRequired = true;
}

export function completePreferenceHydration(): void {
  hydrationRequired = false;
}

export function preferenceChangesBlocked(): boolean {
  return authoritativeChanges > 0 || hydrationRequired;
}

export function enqueuePreferenceWrite(write: () => Promise<unknown>): Promise<void> {
  if (preferenceChangesBlocked()) return Promise.resolve();
  const result = pending.then(write).then(() => undefined);
  pending = result.catch(() => undefined);
  return result;
}

export function withAuthoritativePreferences<T>(change: () => Promise<T>): Promise<T> {
  authoritativeChanges += 1;
  const result = pending.then(change).finally(() => { authoritativeChanges -= 1; });
  pending = result.catch(() => undefined);
  return result;
}
