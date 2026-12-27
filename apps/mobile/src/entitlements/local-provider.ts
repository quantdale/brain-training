import type {
  EntitlementFeatureKey,
  EntitlementProvider,
  FeatureEntitlement,
} from './types';

export const ALL_FEATURE_KEYS: readonly EntitlementFeatureKey[] = [
  'training',
  'cosmetics',
  'data-portability',
  'ai-assistant',
];

export function localDefaultEntitlement(
  feature: EntitlementFeatureKey,
): FeatureEntitlement {
  return { feature, granted: true, source: 'local-default', remainingUses: null };
}

export function createLocalDefaultEntitlementProvider(): EntitlementProvider {
  return {
    id: 'local-default',
    resolve: localDefaultEntitlement,
    resolveAll(features) {
      const keys = features ?? ALL_FEATURE_KEYS;
      return keys.map((feature) => localDefaultEntitlement(feature));
    },
  };
}
