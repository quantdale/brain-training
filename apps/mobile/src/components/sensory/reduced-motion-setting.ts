import { usePrefersReducedMotion } from '@/components/a11y/reduced-motion';
import { useOptionalSettings } from '@/components/settings/settings-provider';

export interface ReducedMotionSetting {
  readonly reduceAnimations: boolean;
  readonly setReduceAnimations: (value: boolean) => void;
  readonly isOsDefault: boolean;
}

const noopSetReduceAnimations = (_value: boolean): void => {};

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
