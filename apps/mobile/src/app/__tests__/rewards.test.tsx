/**
 * Rewards failure-path tests (campaign 027 hardening).
 *
 * Pins what the /rewards screen does when a claim WRITE fails:
 * - a single claim whose canonical write throws surfaces a danger toast,
 *   keeps the item claimable and never queues a celebration (Campaign 027
 *   fixed the console-only swallow, src/app/rewards.tsx);
 * - claim-all has NO per-item error isolation (`claimAllRewards` loops raw,
 *   src/rewards/inbox.ts) — a mid-loop throw aborts the pass, the earlier
 *   claim stays durable, the screen refreshes and shows the failure toast.
 *
 * The inbox item collection is real (`collectClaimableRewards`); only the
 * canonical claim primitive (`claimAchievementReward`) is mocked to inject the
 * write failure, and `@/db` serves a fake repository surface. This mirrors the
 * mocking pattern of data-management.test.tsx / results-workout-cta.test.tsx.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  act,
  fireEvent,
  renderRouter,
  screen,
  waitFor,
} from 'expo-router/testing-library';
import { within } from '@testing-library/react-native';
import * as ReactNative from 'react-native';
import { router, Stack } from 'expo-router';

import RewardsScreen from '@/app/rewards';
import { ToastHost, resetToastQueueForTests } from '@/components/ui';
import { RewardCelebrationHost } from '@/rewards/celebration';
import {
  ACHIEVEMENT_DEFINITIONS_V1,
  claimAchievementReward,
  type AchievementClaimResult,
} from '@/achievements';
import {
  COSMETIC_DEFINITIONS,
  equipCosmeticPersisted,
  purchaseCosmetic,
} from '@/cosmetics';
import { refreshProgression } from '@/progression';
import { resetProgressionFocusSyncForTests } from '@/progression/focus-sync';
import { expectConsoleNoise } from '@/test-utils';
import type { AchievementUnlock, AppDatabase } from '@/db';

const ACH_FIRST = ACHIEVEMENT_DEFINITIONS_V1[0]; // ach-first
const ACH_SECOND = ACHIEVEMENT_DEFINITIONS_V1[1]; // ach-25

/** First purchasable cosmetic (cos-frame-azure) — the buy-path fixture. */
const PURCHASEABLE = COSMETIC_DEFINITIONS.find(
  (def) => def.unlock.type === 'purchase',
)!;

/** Test-controlled db surface served by the mocked `@/db` module. */
const mockDbState: {
  db: AppDatabase | null;
  unlockRows: AchievementUnlock[];
  /** Ledger balance the cosmetics economy sees. */
  balance: number;
  /** Profile settings the ownership resolution reads. */
  settings: Record<string, unknown>;
} = { db: null, unlockRows: [], balance: 0, settings: {} };

jest.mock('@/db', () => {
  const actual = jest.requireActual('@/db') as Record<string, unknown>;
  return { ...actual, getDb: () => mockDbState.db };
});

jest.mock('@/achievements', () => {
  const actual = jest.requireActual('@/achievements') as Record<string, unknown>;
  return { ...actual, claimAchievementReward: jest.fn() };
});

jest.mock('@/cosmetics', () => {
  const actual = jest.requireActual('@/cosmetics') as Record<string, unknown>;
  return {
    ...actual,
    purchaseCosmetic: jest.fn(),
    equipCosmeticPersisted: jest.fn(),
  };
});

jest.mock('@/rewards/history', () => ({
  loadRewardHistory: jest.fn(async () => []),
}));

// The screen syncs progression before collecting the inbox (frontier audit
// `progression-refresh-on-surfaces`). The sync engine itself is pinned by the
// progression suite; here only the load-path wiring is pinned.
jest.mock('@/progression', () => {
  const actual = jest.requireActual('@/progression') as Record<string, unknown>;
  return { ...actual, refreshProgression: jest.fn(async () => undefined) };
});

const mockedClaimAchievement = jest.mocked(claimAchievementReward);
const mockedPurchase = jest.mocked(purchaseCosmetic);
const mockedEquip = jest.mocked(equipCosmeticPersisted);
const mockedRefreshProgression = jest.mocked(refreshProgression);

/** Feed the same viewport to both the route and the shared shell layout hooks. */
function setViewport(width: number, fontScale: number) {
  const dimensions = { width, fontScale, height: 844, scale: 1 };
  ReactNative.Dimensions.set({ window: dimensions, screen: dimensions });
}

/** Minimal repository surface used by loadRewards + collectClaimableRewards. */
function makeDb(): AppDatabase {
  return {
    ledger: { getBalance: async () => mockDbState.balance },
    profile: { get: async () => ({ settings: mockDbState.settings }) },
    achievements: { listUnlocks: async () => mockDbState.unlockRows },
    quests: { listProgressForQuest: async () => [] },
    sessions: { getDistinctActivityDates: async () => [] },
  } as unknown as AppDatabase;
}

/** Same sanitisation the screen applies to composite inbox keys. */
function fragment(key: string): string {
  return key.replace(/[^a-zA-Z0-9]+/g, '-');
}

async function renderRewards() {
  mockDbState.db = makeDb();
  await renderRouter(
    {
      rewards: () => (
        <>
          <ToastHost />
          <RewardsScreen />
        </>
      ),
    },
    { initialUrl: '/rewards' },
  );
  jest.useRealTimers();
  await screen.findByTestId('rewards-title', {}, { timeout: 10_000 });
}

/** The failure toast is the user-visible surface; no celebration plays. */
async function expectFailureToast(title: string) {
  const toast = await screen.findByTestId('toast', {}, { timeout: 5000 });
  expect(toast).toHaveTextContent(new RegExp(title));
  expect(screen.queryByTestId('reward-celebration')).toBeNull();
  expect(screen.queryByTestId('rewards-error')).toBeNull();
}

beforeEach(() => {
  jest.clearAllMocks();
  resetToastQueueForTests();
  resetProgressionFocusSyncForTests();
  mockDbState.unlockRows = [];
  mockDbState.balance = 0;
  mockDbState.settings = {};
  setViewport(390, 1);
});
afterEach(() => { jest.restoreAllMocks(); });

describe('rewards claim failure paths', () => {
  it('surfaces a single claim write failure and leaves the item unclaimed', async () => {
    mockDbState.unlockRows = [
      { achievementId: ACH_FIRST.id, unlockedAt: 0, claimedAt: null },
    ];
    mockedClaimAchievement.mockRejectedValue(new Error('claim write boom'));

    await renderRewards();
    const claimTestId = `reward-claim-${fragment(`achievement:${ACH_FIRST.id}`)}`;
    const itemTestId = `rewards-item-${fragment(`achievement:${ACH_FIRST.id}`)}`;
    // The deliberate claim-failure diagnostic is scoped to this test.
    await expectConsoleNoise(/\[rewards\] claim failed/, async () => {
      await fireEvent.press(await screen.findByTestId(claimTestId));
      await waitFor(() =>
        expect(mockedClaimAchievement).toHaveBeenCalledWith(
          expect.anything(),
          expect.objectContaining({ id: ACH_FIRST.id }),
          expect.any(Date),
        ),
      );
      await expectFailureToast("Couldn't claim that reward");
    });

    // Re-read rendered state: the item is still claimable after the failure.
    expect(screen.getByTestId(itemTestId)).toBeOnTheScreen();
    expect(screen.getByTestId(claimTestId)).toBeOnTheScreen();
  });

  it('aborts claim-all on a mid-loop throw: first claim durable, failure surfaced', async () => {
    mockDbState.unlockRows = [
      { achievementId: ACH_FIRST.id, unlockedAt: 0, claimedAt: null },
      { achievementId: ACH_SECOND.id, unlockedAt: 0, claimedAt: null },
    ];
    const claimed = new Set<string>();
    mockedClaimAchievement.mockImplementation(
      async (_db, def): Promise<AchievementClaimResult> => {
        if (def.id === ACH_SECOND.id) {
          throw new Error('second claim boom');
        }
        claimed.add(def.id);
        return { status: 'claimed' };
      },
    );

    await renderRewards();
    // The deliberate claim-all failure diagnostic is scoped to this test.
    await expectConsoleNoise(/\[rewards\] claim-all failed/, async () => {
      await fireEvent.press(await screen.findByTestId('rewards-claim-all'));

      // The pass reached both items in order: the first claim committed, the
      // second threw and aborted claimAllRewards before it could report.
      await waitFor(() => expect(mockedClaimAchievement).toHaveBeenCalledTimes(2));
      expect(mockedClaimAchievement.mock.calls.map(([, def]) => def.id)).toEqual([
        ACH_FIRST.id,
        ACH_SECOND.id,
      ]);
      expect(claimed.has(ACH_FIRST.id)).toBe(true);
      await expectFailureToast("Couldn't claim rewards");
    });

    // The screen refreshes after the failure (durable claims resync); the
    // failed pass is never presented as success.
    await fireEvent.press(screen.getByTestId('rewards-inbox-toggle'));
    expect(
      screen.getByTestId(`reward-claim-${fragment(`achievement:${ACH_FIRST.id}`)}`),
    ).toBeOnTheScreen();
    expect(
      screen.getByTestId(`reward-claim-${fragment(`achievement:${ACH_SECOND.id}`)}`),
    ).toBeOnTheScreen();
  });
});

describe('rewards cosmetic action failure paths (campaign 028)', () => {
  const BUY_ID = `cosmetic-buy-${PURCHASEABLE.id}`;
  const AZURE_OWNED_SETTINGS = {
    cosmetics: { owned: [PURCHASEABLE.id], equipped: {} },
  };

  it('surfaces a purchase rejection: danger toast, nothing bought or spent, retryable', async () => {
    const price = PURCHASEABLE.price ?? 0;
    mockDbState.balance = price;
    mockedPurchase.mockRejectedValue(new Error('purchase boom'));

    await renderRewards();
    // The spend requires a confirming second tap: first press arms it.
    await fireEvent.press(await screen.findByTestId(BUY_ID));
    await waitFor(() =>
      expect(screen.getByTestId(BUY_ID).props.accessibilityLabel).toMatch(
        /Confirm purchase/,
      ),
    );
    // The deliberate purchase-failure diagnostic is scoped to this test.
    await expectConsoleNoise(/\[rewards\] purchase failed/, async () => {
      await fireEvent.press(screen.getByTestId(BUY_ID));
      await waitFor(() => expect(mockedPurchase).toHaveBeenCalledTimes(1));
      await screen.findByTestId('toast', {}, { timeout: 5000 });
    });

    // Campaign 028: the rejection is user-visible now, no celebration plays.
    const toast = screen.getByTestId('toast');
    expect(toast).toHaveTextContent(/Couldn't purchase that/);
    expect(screen.queryByTestId('reward-celebration')).toBeNull();

    // Unchanged: still locked/purchasable and the balance is untouched.
    expect(screen.getByTestId(BUY_ID)).toBeOnTheScreen();
    expect(screen.getByTestId('rewards-balance')).toHaveTextContent(
      new RegExp(`^${price} coins`),
    );

    // Retryable: the busy guard reset in `finally`, so a re-armed + confirmed
    // attempt reaches the economy again and re-exercises the same deliberate
    // failure diagnostic.
    await expectConsoleNoise(/\[rewards\] purchase failed/, async () => {
      await fireEvent.press(screen.getByTestId(BUY_ID));
      await fireEvent.press(screen.getByTestId(BUY_ID));
      await waitFor(() => expect(mockedPurchase).toHaveBeenCalledTimes(2));
    });
  });

  it('surfaces an equip rejection: danger toast and ownership/equip unchanged', async () => {
    mockDbState.settings = AZURE_OWNED_SETTINGS;
    mockedEquip.mockRejectedValue(new Error('equip boom'));

    await renderRewards();
    const equipTestId = `cosmetic-equip-${PURCHASEABLE.id}`;
    // The deliberate equip-failure diagnostic is scoped to this test.
    await expectConsoleNoise(/\[rewards\] equip failed/, async () => {
      await fireEvent.press(await screen.findByTestId(equipTestId));
      await waitFor(() => expect(mockedEquip).toHaveBeenCalledTimes(1));
      await screen.findByTestId('toast', {}, { timeout: 5000 });
    });

    const toast = screen.getByTestId('toast');
    expect(toast).toHaveTextContent(/Couldn't equip that/);
    expect(screen.queryByTestId('reward-celebration')).toBeNull();

    // Unchanged: still owned (Equip still offered) and not equipped.
    const card = screen.getByTestId(`rewards-cosmetic-${PURCHASEABLE.id}`);
    expect(card).toHaveTextContent(/Owned/);
    expect(card).not.toHaveTextContent(/Equipped/);
    expect(screen.getByTestId(equipTestId)).toBeOnTheScreen();
  });

  it('surfaces an equip no-op when ownership was lost between render and tap', async () => {
    mockDbState.settings = AZURE_OWNED_SETTINGS;
    mockedEquip.mockResolvedValue(false);

    await renderRewards();
    const equipTestId = `cosmetic-equip-${PURCHASEABLE.id}`;
    await fireEvent.press(await screen.findByTestId(equipTestId));

    await waitFor(() => expect(mockedEquip).toHaveBeenCalledTimes(1));

    // Campaign 028 sweep: `false` is a silent no-op in the old code; it now
    // reports the honest reason (equipping never touches currency).
    const toast = await screen.findByTestId('toast', {}, { timeout: 5000 });
    expect(toast).toHaveTextContent(/Couldn't equip that/);
    expect(toast).toHaveTextContent(/no longer owned/);
    expect(screen.queryByTestId('reward-celebration')).toBeNull();
    expect(screen.getByTestId(equipTestId)).toBeOnTheScreen();
  });
});

describe('rewards progression refresh wiring', () => {
  it('syncs progression before reading the inbox', async () => {
    await renderRewards();

    expect(mockedRefreshProgression).toHaveBeenCalled();
  });

  it('explains the included starter cosmetics on a clean collection', async () => {
    await renderRewards();

    expect(screen.getByTestId('rewards-collection-intro')).toHaveTextContent(
      /starter set is included/i,
    );
    expect(screen.getByTestId('rewards-collection-intro')).toHaveTextContent(
      /earned coins/i,
    );
  });
});

describe('Rewards readable collection and deliberate claims', () => {
  it.each([[320, 1], [390, 2]])('keeps all cosmetics readable as rows at width %i and font scale %i', async (width, fontScale) => {
    setViewport(width, fontScale);
    await renderRewards();
    const cosmetic = await screen.findByTestId(`rewards-cosmetic-${PURCHASEABLE.id}`);
    expect(cosmetic).toHaveStyle({ width: '100%' });
    expect(within(cosmetic).getByText(PURCHASEABLE.name).props.numberOfLines).toBeUndefined();
    expect(screen.getAllByTestId(/^rewards-cosmetic-/)).toHaveLength(COSMETIC_DEFINITIONS.length);
    expect(screen.getByTestId(`cosmetic-buy-${PURCHASEABLE.id}`)).toBeDisabled();
  });

  it('keeps readable grid cells at ordinary phone widths', async () => {
    await renderRewards();
    const cosmetic = await screen.findByTestId(`rewards-cosmetic-${PURCHASEABLE.id}`);
    const style = ReactNative.StyleSheet.flatten(cosmetic.props.style);
    expect(style.width).toBeGreaterThanOrEqual(164);
    expect(style.width).toBeLessThan(200);
  });

  it('filters ownership and cancels a pending purchase confirmation when the view changes', async () => {
    mockDbState.balance = PURCHASEABLE.price ?? 0;
    await renderRewards();
    const buyId = `cosmetic-buy-${PURCHASEABLE.id}`;
    await fireEvent.press(await screen.findByTestId(buyId));
    expect(screen.getByTestId(buyId).props.accessibilityLabel).toMatch(/Confirm purchase/);
    await fireEvent.press(screen.getByTestId('rewards-filter-owned'));
    expect(screen.queryByTestId(`rewards-cosmetic-${PURCHASEABLE.id}`)).toBeNull();
    expect(screen.getByTestId('rewards-filter-owned').props.accessibilityState.selected).toBe(true);
    for (const cosmetic of screen.getAllByTestId(/^rewards-cosmetic-/)) {
      expect(cosmetic.props.accessibilityLabel).toMatch(/Owned|Equipped|Earned/);
    }
    await fireEvent.press(screen.getByTestId('rewards-filter-all'));
    expect(screen.getByTestId(buyId).props.accessibilityLabel).toMatch(/^Buy /);
    await fireEvent.press(screen.getByTestId(buyId));
    expect(mockedPurchase).not.toHaveBeenCalled();
  });

  it('distinguishes earned cosmetics from purchased ownership', async () => {
    const earned = COSMETIC_DEFINITIONS.find((definition) => definition.unlock.type === 'achievement')!;
    if (earned.unlock.type !== 'achievement') throw new Error('missing earned cosmetic fixture');
    mockDbState.unlockRows = [{ achievementId: earned.unlock.achievementId, unlockedAt: 1, claimedAt: 2 }];
    mockDbState.settings = { cosmetics: { owned: [PURCHASEABLE.id], equipped: {} } };
    await renderRewards();
    const earnedCard = await screen.findByTestId(`rewards-cosmetic-${earned.id}`);
    expect(within(earnedCard).getByText('Earned')).toBeOnTheScreen();
    expect(earnedCard.props.accessibilityLabel).toMatch(/Earned and owned/);
    const purchasedCard = screen.getByTestId(`rewards-cosmetic-${PURCHASEABLE.id}`);
    expect(within(purchasedCard).getByText('Owned')).toBeOnTheScreen();
    expect(within(purchasedCard).queryByText('Earned')).toBeNull();
  });

  it('previews a short inbox and exposes every claim under its explicit expansion', async () => {
    const definitions = ACHIEVEMENT_DEFINITIONS_V1.slice(0, 4);
    mockDbState.unlockRows = definitions.map((definition) => ({
      achievementId: definition.id, unlockedAt: 1, claimedAt: null,
    }));
    await renderRewards();
    await screen.findByTestId(`reward-claim-${fragment(`achievement:${definitions[0].id}`)}`);
    expect(screen.getAllByTestId(/^reward-claim-/)).toHaveLength(1);
    expect(screen.getByTestId('rewards-claim-all')).toHaveTextContent('Claim all 4');
    await fireEvent.press(screen.getByTestId('rewards-inbox-toggle'));
    for (const definition of definitions) {
      expect(screen.getByTestId(`reward-claim-${fragment(`achievement:${definition.id}`)}`)).toBeOnTheScreen();
    }
    expect(screen.getAllByTestId(/^reward-claim-/)).toHaveLength(4);
  });
});

describe('Rewards navigation and single-announcement feedback (087)', () => {
  it('returns to the actual caller route via useSafeBack when Back is pressed', async () => {
    mockDbState.db = makeDb();
    await renderRouter(
      {
        _layout: () => <Stack />,
        index: () => <ReactNative.View testID="caller-home" />,
        rewards: () => (
          <>
            <ToastHost />
            <RewardCelebrationHost />
            <RewardsScreen />
          </>
        ),
      },
      { initialUrl: '/' },
    );
    jest.useRealTimers();
    await screen.findByTestId('caller-home', {}, { timeout: 10_000 });

    await act(async () => {
      router.push('/rewards');
    });
    await screen.findByTestId('rewards-title', {}, { timeout: 10_000 });

    await fireEvent.press(screen.getByTestId('rewards-back'));
    expect(await screen.findByTestId('caller-home', {}, { timeout: 10_000 })).toBeOnTheScreen();
  });

  it('emits only a celebration on claim (no simultaneous toast)', async () => {
    mockDbState.unlockRows = [
      { achievementId: ACH_FIRST.id, unlockedAt: 0, claimedAt: null },
    ];
    mockedClaimAchievement.mockResolvedValue({ status: 'claimed' });

    mockDbState.db = makeDb();
    await renderRouter(
      {
        rewards: () => (
          <>
            <ToastHost />
            <RewardCelebrationHost />
            <RewardsScreen />
          </>
        ),
      },
      { initialUrl: '/rewards' },
    );
    jest.useRealTimers();
    await screen.findByTestId('rewards-title', {}, { timeout: 10_000 });

    const claimTestId = `reward-claim-${fragment(`achievement:${ACH_FIRST.id}`)}`;
    await fireEvent.press(await screen.findByTestId(claimTestId));
    expect(
      await screen.findByTestId('reward-celebration', {}, { timeout: 5000 }),
    ).toBeOnTheScreen();
    expect(screen.queryByTestId('toast')).toBeNull();
  });

  it('emits only a toast on equip (no simultaneous celebration)', async () => {
    mockDbState.settings = {
      cosmetics: { owned: [PURCHASEABLE.id], equipped: {} },
    };
    mockedEquip.mockResolvedValue(true);

    mockDbState.db = makeDb();
    await renderRouter(
      {
        rewards: () => (
          <>
            <ToastHost />
            <RewardCelebrationHost />
            <RewardsScreen />
          </>
        ),
      },
      { initialUrl: '/rewards' },
    );
    jest.useRealTimers();
    await screen.findByTestId('rewards-title', {}, { timeout: 10_000 });

    const equipTestId = `cosmetic-equip-${PURCHASEABLE.id}`;
    await fireEvent.press(await screen.findByTestId(equipTestId));
    const toast = await screen.findByTestId('toast', {}, { timeout: 5000 });
    expect(toast).toHaveTextContent(new RegExp(`Equipped ${PURCHASEABLE.name}`));
    expect(screen.queryByTestId('reward-celebration')).toBeNull();
  });
});
