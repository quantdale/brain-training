import { budgetRawSystemPath } from '@/routing/raw-link-budget';

// SAFETY: Runs before Expo's query parser for both cold and warm native links; web initial entry bypasses +native-intent and must enforce raw URL budgets at the edge.
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  return budgetRawSystemPath(path);
}
