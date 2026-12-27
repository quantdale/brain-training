import type {
  EntitlementFeatureKey,
  EntitlementProvider,
  FeatureEntitlement,
} from './types';
import { ALL_FEATURE_KEYS } from './local-provider';

export function resolveEntitlement(
  provider: EntitlementProvider,
  feature: EntitlementFeatureKey,
): FeatureEntitlement {
  return provider.resolve(feature);
}

export function resolveEntitlements(
  provider: EntitlementProvider,
  features: readonly EntitlementFeatureKey[] = ALL_FEATURE_KEYS,
): readonly FeatureEntitlement[] {
  return provider.resolveAll(features);
}

export function isUsable(entitlement: FeatureEntitlement): boolean {
  if (!entitlement.granted) {
    return false;
  }
  return entitlement.remainingUses === null || entitlement.remainingUses > 0;
}
