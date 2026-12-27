export const ENTITLEMENTS_SEAM_VERSION = '1.0.0';

export type EntitlementFeatureKey =
  | 'training'
  | 'cosmetics'
  | 'data-portability'
  | 'ai-assistant';

export type EntitlementSource =
  | 'local-default'
  | 'purchase'
  | 'subscription'
  | 'promo'
  | 'unknown';

export interface FeatureEntitlement {
  readonly feature: EntitlementFeatureKey;
  readonly granted: boolean;
  readonly source: EntitlementSource;
  readonly remainingUses: number | null;
}

export interface EntitlementProvider {
  readonly id: string;
  resolve(feature: EntitlementFeatureKey): FeatureEntitlement;
  resolveAll(
    features?: readonly EntitlementFeatureKey[],
  ): readonly FeatureEntitlement[];
}
