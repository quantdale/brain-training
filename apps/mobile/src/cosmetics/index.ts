export type {
  CosmeticDef,
  CosmeticSlot,
  CosmeticUnlock,
  CosmeticProgression,
  CosmeticSettings,
} from './types';
export { COSMETIC_SLOTS } from './types';
export { COSMETIC_DEFINITIONS, getCosmeticDefinition } from './registry';
export {
  readCosmeticSettings,
  isCosmeticOwned,
  grantOwned,
  equipCosmetic,
  defaultForSlot,
  resolveEquipped,
} from './state';
export { purchaseCosmetic, equipCosmeticPersisted } from './store';
export type { PurchaseCosmeticResult } from './store';
export {
  collectionProgress,
  cosmeticProvenance,
} from './collection';
export type {
  CollectionSlotProgress,
  CollectionSummary,
  ProvenanceEvidence,
  CosmeticProvenance,
} from './collection';
export {
  ACCENT_COSMETIC_PALETTES,
  applyAccentCosmetic,
  CELEBRATION_COSMETIC_STYLES,
  DEFAULT_CELEBRATION_STYLE,
  resolveCelebrationCosmeticStyle,
} from './effects';
export type {
  AccentCosmeticPalette,
  AccentCosmeticThemePair,
  CelebrationCosmeticStyle,
} from './effects';
export {
  getActiveCosmetics,
  resetActiveCosmeticsForTests,
  setActiveCosmetics,
  setActiveCosmeticSlot,
  useActiveCosmetics,
} from './active';
export type { ActiveCosmeticsSnapshot } from './active';
