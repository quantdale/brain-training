/**
 * Persisted `reduceAnimations` sensory preference (ADR-0008).
 *
 * Defaults to the OS Reduce Motion preference (`AccessibilityInfo.isReduceMotionEnabled()`
 * plus live `reduceMotionChanged` events via `usePrefersReducedMotion`) whenever the
 * user has not explicitly saved a preference. Once the user sets a preference, their
 * explicit `true` / `false` override is persisted in profile settings JSON and takes
 * precedence over OS changes.
 */
import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { useOptionalSettings } from '@/components/settings/settings-provider';

export interface ReducedMotionSetting {
  /** Effective reduced-motion flag: explicit user override when set, otherwise OS Reduce Motion. */
  readonly reduceAnimations: boolean;
  /** Persist an explicit user override (`true` or `false`). */
  readonly setReduceAnimations: (value: boolean) => void;
  /** True when no explicit override is stored and the value follows OS Reduce Motion. */
  readonly isOsDefault: boolean;
}

const noopSetReduceAnimations = (_value: boolean): void => {};

/**
 * Resolve the effective reduced-motion preference for both Reanimated and
 * React Native `Animated` motion helpers.
 *
 * Tolerates a missing `SettingsProvider` (isolated unit tests / standalone
 * kit primitives) by falling back directly to the OS Reduce Motion store.
 */
export function useReducedMotionSetting(): ReducedMotionSetting {
  const osReducedMotion = usePrefersReducedMotion();
  const settingsCtx = useOptionalSettings();
  const override = settingsCtx?.reduceAnimationsOverride;
  const isOsDefault = override === undefined;

  return {
    reduceAnimations: isOsDefault ? osReducedMotion : override,
    setReduceAnimations: settingsCtx?.setReduceAnimations ?? noopSetReduceAnimations,
    isOsDefault,
  };
}
