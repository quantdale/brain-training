export type {
  EntitlementFeatureKey,
  EntitlementProvider,
  EntitlementSource,
  FeatureEntitlement,
} from './types';
export { ENTITLEMENTS_SEAM_VERSION } from './types';
export {
  ALL_FEATURE_KEYS,
  createLocalDefaultEntitlementProvider,
  localDefaultEntitlement,
} from './local-provider';
export { isUsable, resolveEntitlement, resolveEntitlements } from './resolve';
