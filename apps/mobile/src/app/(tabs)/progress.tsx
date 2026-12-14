export { default } from '@/reboot/screens/atlas-screen';

export function shouldScheduleFocusReload(
  lastLoadedAt: number,
  now: number,
  minIntervalMs = 2000,
): boolean {
  return now - lastLoadedAt >= minIntervalMs;
}
