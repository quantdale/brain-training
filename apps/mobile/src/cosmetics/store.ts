import type { AppDatabase } from '@/db';
import { InsufficientFundsError } from '@/db';
import { setActiveCosmeticSlot } from './active';
import { equipCosmetic, grantOwned, isCosmeticOwned } from './state';
import type { CosmeticDef, CosmeticProgression } from './types';

export type PurchaseCosmeticResult =
  | 'purchased'
  | 'already-owned'
  | 'insufficient'
  | 'not-purchasable';

export async function purchaseCosmetic(
  db: AppDatabase,
  def: CosmeticDef,
  progression: CosmeticProgression,
): Promise<PurchaseCosmeticResult> {
  if (def.unlock.type !== 'purchase') {
    return 'not-purchasable';
  }
  const price = def.price ?? 0;

  const settings0 = (await db.profile.get())?.settings ?? {};
  if (isCosmeticOwned(def, progression, settings0)) {
    return 'already-owned';
  }

  const operationId = `cosmetic:${def.id}`;
  try {
    return await db.transaction(async (txn) => {
      const existing = await db.ledger.getByOperation(operationId, txn);
      const profile = await db.profile.get(txn);
      if (existing) {
        const settings = profile?.settings ?? {};
        if (!isCosmeticOwned(def, progression, settings)) {
          await db.profile.update({ settings: grantOwned(settings, def.id) }, txn);
        }
        return 'already-owned' as const;
      }
      if (isCosmeticOwned(def, progression, profile?.settings ?? {})) {
        return 'already-owned' as const;
      }
      const balance = await db.ledger.getBalance(txn);
      if (balance < price) {
        throw new InsufficientFundsError(price, balance);
      }
      await db.ledger.append({ amount: -price, reason: 'cosmetic', operationId }, txn);
      const next = grantOwned(profile?.settings ?? {}, def.id);
      await db.profile.update({ settings: next }, txn);
      return 'purchased' as const;
    });
  } catch (error) {
    if (error instanceof InsufficientFundsError) {
      return 'insufficient';
    }
    throw error;
  }
}

export async function equipCosmeticPersisted(
  db: AppDatabase,
  def: CosmeticDef,
  progression: CosmeticProgression,
): Promise<boolean> {
  const equipped = await db.transaction(async (txn) => {
    const settings = (await db.profile.get(txn))?.settings ?? {};
    if (!isCosmeticOwned(def, progression, settings)) {
      return false;
    }
    await db.profile.update({ settings: equipCosmetic(settings, def.slot, def.id) }, txn);
    return true;
  });
  if (equipped) {
    setActiveCosmeticSlot(def.slot, def.id);
  }
  return equipped;
}
