/** Rewards separates earned claims, owned cosmetics, streak protection, and
 * locked collection goals while retaining transactional handlers. */
import { Coins } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Image, StyleSheet, Text, View, useWindowDimensions, type ViewStyle } from "react-native";

import { MIN_TOUCH_TARGET } from "@/components/a11y";
import { ScreenShell } from "@/components/screen-shell";
import { StateCard } from "@/components/shell";
import { formatGoalProgress } from "@/components/shell/format";
import { ThemedText } from "@/components/themed-text";
import { CollectibleTile, type CollectibleState } from "@/components/rewards/collectible-tile";
import { Radii, Spacing, type ThemeColor } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { BRIO_ART } from "@/brio/artwork";
import { BrioFonts, useBrioTheme } from "@/brio/theme";
import {
  AppIcon,
  BackLink,
  Badge,
  Button,
  Card,
  EmptyState,
  Entrance,
  HAIRLINE,
  ProgressBar,
  ReportRow,
  showToast,
  Tappable,
  useSafeBack,
} from "@/components/ui";
import type { AppDatabase } from "@/db";
import { getDb, InsufficientFundsError, purchaseStreakItem } from "@/db";
import { useDbData } from "@/hooks/use-db-data";
import { useContentMaxWidth, useScreenGutter } from "@/platform/layout";
import { ACHIEVEMENT_DEFINITIONS_V1 } from "@/achievements";
import {
  COSMETIC_DEFINITIONS,
  COSMETIC_SLOTS,
  collectionProgress,
  equipCosmeticPersisted,
  isCosmeticOwned,
  purchaseCosmetic,
  resolveEquipped,
  setActiveCosmetics,
  type CosmeticDef,
  type CosmeticProgression,
  type CosmeticSlot,
} from "@/cosmetics";
import {
  claimAllRewards,
  claimReward,
  collectClaimableRewards,
  type RewardInboxItem,
} from "@/rewards/inbox";
import { refreshProgression } from "@/progression";
import {
  progressionFocusSyncDue,
  progressionInputFingerprint,
  readNewestProgressionInput,
  runProgressionSync,
} from "@/progression/focus-sync";
import {
  loadRewardHistory,
  type RewardHistoryEntry,
} from "@/rewards/history";
import { celebrateReward } from "@/rewards/celebration";
import {
  applyOwnedStreakItem,
  canApplyFreeze,
  canApplyRecovery,
  canApplyShield,
  canPurchase,
  daysBetween,
  effectiveCurrent,
  ITEM_COSTS,
  RECOVERY_MAX_STREAK_RESTORE_DAYS,
  reconstructStreak,
  readCoveredDates,
  type StreakInventory,
  type StreakItemKind,
  type StreakState,
} from "@/streaks";
import { readInventory } from "@/streaks/inventory";
import { QUEST_DEFINITIONS_V1 } from "@/quests";
import { localDateString } from "@/workout/today";

const STREAK_ITEMS: { kind: StreakItemKind; label: string; caption: string }[] =
  [
    {
      kind: "freeze",
      label: "Freeze",
      caption: "Protects your streak for one missed day",
    },
    {
      kind: "shield",
      label: "Shield",
      caption: "Proactive streak protection (freeze or recovery)",
    },
    {
      kind: "recovery",
      label: "Recovery",
      caption: "Restores up to 3 lost streak days",
    },
  ];

const STREAK_ITEM_TONES: Record<
  StreakItemKind,
  { soft: ThemeColor; ink: ThemeColor }
> = {
  freeze: { soft: "infoSoft", ink: "infoText" },
  shield: { soft: "accentSoft", ink: "accentText" },
  recovery: { soft: "successSoft", ink: "successText" },
};

const SLOT_LABELS: Record<CosmeticSlot, string> = {
  avatarFrame: "Avatar frames",
  accent: "Accents",
  celebration: "Celebrations",
};

interface RewardsData {
  balance: number;
  inventory: StreakInventory;
  streakState: StreakState;
  profileSettings: Record<string, unknown>;
  cosmeticProgression: CosmeticProgression;
  equippedIds: Partial<Record<CosmeticSlot, string>>;
  inbox: RewardInboxItem[];
  history: RewardHistoryEntry[];
}

const EMPTY_REWARDS: RewardsData = {
  balance: 0,
  inventory: { freeze: 0, shield: 0, recovery: 0 },
  streakState: {
    current: 0,
    longest: 0,
    lastActiveDate: null,
    atRisk: false,
    frozenDays: 0,
  },
  profileSettings: {},
  cosmeticProgression: {
    claimedAchievements: new Set(),
    claimedQuests: new Set(),
    longestStreak: 0,
  },
  equippedIds: {},
  inbox: [],
  history: [],
};

async function loadRewards(
  db: AppDatabase,
  now = new Date(),
): Promise<RewardsData> {
  // Sync first so a quest completed by the latest persisted session appears as
  // claimable without visiting Profile (the inbox reads persisted progress).
  // Finding 1: the focus-time sync is throttled by the shared input-aware
  // gate; a newly completed session changes the fingerprint and forces an
  // immediate sync. Best-effort: if the refresh pass itself fails, the inbox
  // still reads the persisted rows and the screen's own load-error surface
  // covers primary read failures.
  const newest = await readNewestProgressionInput(db, now.getTime());
  const fingerprint = progressionInputFingerprint(newest);
  if (progressionFocusSyncDue(now.getTime(), fingerprint)) {
    try {
      await runProgressionSync((syncNow) => refreshProgression(db, syncNow), now, fingerprint);
    } catch (error) {
      console.error('[rewards] progression refresh failed', error);
    }
  }

  const [balance, profile, unlockRows, questProgressAll, activityDates, inbox, history] =
    await Promise.all([
      db.ledger.getBalance(),
      db.profile.get(),
      db.achievements.listUnlocks(),
      Promise.all(
        QUEST_DEFINITIONS_V1.map((def) =>
          db.quests.listProgressForQuest(def.id),
        ),
      ),
      // Distinct dates are an unbounded, indexed projection. A capped session
      // sample made the displayed longest streak regress after long histories.
      db.sessions.getDistinctActivityDates(),
      collectClaimableRewards(db, now),
      loadRewardHistory(db, 8),
    ]);

  const profileSettings = profile?.settings ?? {};

  const claimedAchievements = new Set<string>();
  for (const row of unlockRows) {
    if (row.claimedAt != null) {
      claimedAchievements.add(row.achievementId);
    }
  }
  const claimedQuests = new Set<string>();
  for (const rows of questProgressAll) {
    for (const row of rows) {
      if (row.claimedAt != null) {
        claimedQuests.add(row.questId);
      }
    }
  }

  const today = localDateString(now);
  const streakState = reconstructStreak(
    activityDates,
    today,
    readCoveredDates(profileSettings),
  );
  const longestStreak = streakState.longest;

  const cosmeticProgression: CosmeticProgression = {
    claimedAchievements,
    claimedQuests,
    longestStreak,
  };

  const equipped = resolveEquipped(
    COSMETIC_DEFINITIONS,
    profileSettings,
    cosmeticProgression,
  );
  const equippedIds: Partial<Record<CosmeticSlot, string>> = {};
  for (const slot of COSMETIC_SLOTS) {
    if (equipped[slot]) {
      equippedIds[slot] = equipped[slot]!.id;
    }
  }
  setActiveCosmetics(equippedIds);

  return {
    balance,
    inventory: readInventory(profileSettings),
    streakState,
    profileSettings,
    cosmeticProgression,
    equippedIds,
    inbox,
    history,
  };
}

function unlockHint(def: CosmeticDef): string {
  const unlock = def.unlock;
  switch (unlock.type) {
    case "default":
      return "Included";
    case "purchase":
      return `Buy for ${def.price ?? 0} coins`;
    case "achievement":
      return "Claim " + (ACHIEVEMENT_DEFINITIONS_V1.find((achievement) =>
        achievement.id === unlock.achievementId)?.title ?? "the required achievement");
    case "quest":
      return "Claim " + (QUEST_DEFINITIONS_V1.find((quest) =>
        quest.id === unlock.questId)?.title ?? "the required quest");
    case "streakMilestone":
      return `Reach a ${unlock.days}-day streak`;
  }
}

/** Stable testID fragment for an inbox item (keys contain `:`/period text). */
function inboxTestId(item: RewardInboxItem): string {
  return item.key.replace(/[^a-zA-Z0-9]+/g, "-");
}

function createStreakPurchaseOperationId(kind: StreakItemKind): string {
  return `streak-item:${kind}:${Date.now()}:${Math.random().toString(36).slice(2)}`;
}

/** How long a purchase stays armed (awaiting its confirming second tap). */
const PURCHASE_CONFIRM_MS = 4000;

/** Handle for the purchase-arm expiry timer owned by this screen. */
type PurchaseArmTimer = ReturnType<typeof setTimeout>;

const REWARDS_MAX_WIDTH = 560;

export default function RewardsScreen() {
  const theme = useTheme();
  const b = useBrioTheme();
  const goBack = useSafeBack("/(tabs)/profile");
  const { width, fontScale } = useWindowDimensions();
  const availableWidth = Math.min(useContentMaxWidth() - 2 * useScreenGutter(), REWARDS_MAX_WIDTH);
  const rowCollection = width < 360 || fontScale >= 1.5;
  const columns = rowCollection ? 1 : Math.max(1, Math.min(4,
    Math.floor((availableWidth + Spacing.two) / (164 + Spacing.two))));
  const [collectionFilter, setCollectionFilter] = useState<'all' | 'owned' | 'locked'>('all');
  const [showAllClaims, setShowAllClaims] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const { data, loaded, error } = useDbData(loadRewards, [refreshKey], EMPTY_REWARDS);
  const refresh = useCallback(() => setRefreshKey((k) => k + 1), []);
  // In-flight guard: a double tap must not fire a second purchase/equip/claim
  // while the first is still running. The economy layer is idempotent
  // regardless; this keeps the UI from spamming duplicate celebrations.
  const busyRef = useRef(false);
  const streakBuyInFlightRef = useRef<Set<StreakItemKind>>(new Set());
  const streakBuyIntentRef = useRef<Map<StreakItemKind, string>>(new Map());
  const streakApplyInFlightRef = useRef<Set<StreakItemKind>>(new Set());

  const onApplyStreakItem = async (kind: StreakItemKind) => {
    if (streakApplyInFlightRef.current.has(kind)) {
      return;
    }
    streakApplyInFlightRef.current.add(kind);
    try {
      const result = await applyOwnedStreakItem(
        getDb(),
        kind,
        data.streakState,
        new Date(),
      );
      if (result === "applied") {
        refresh();
        const title =
          kind === "recovery" ? "Streak recovered" : "Streak protected";
        showToast({ title, tone: "success" });
        celebrateReward({
          title,
          emoji: kind === "recovery" ? "🔄" : "🛡️",
        });
      } else if (result === "not-allowed") {
        showToast({
          title:
            kind === "recovery"
              ? "Recovery applies only after a missed streak"
              : "Your streak is already covered or active today",
          tone: "warning",
        });
      } else {
        showToast({ title: "Buy one first", tone: "warning" });
      }
    } catch (error) {
      console.error("[rewards] streak item apply failed", error);
      showToast({
        title: "Couldn't apply protection",
        detail: "Your inventory is unchanged — try again.",
        tone: "danger",
      });
    } finally {
      streakApplyInFlightRef.current.delete(kind);
    }
  };

  const onBuyStreakItem = async (kind: StreakItemKind) => {
    if (streakBuyInFlightRef.current.has(kind)) {
      return;
    }
    const cost = ITEM_COSTS[kind];
    if (!canPurchase(data.balance, kind, data.profileSettings, new Date())) {
      return;
    }
    streakBuyInFlightRef.current.add(kind);
    let operationId = streakBuyIntentRef.current.get(kind);
    if (operationId === undefined) {
      operationId = createStreakPurchaseOperationId(kind);
      streakBuyIntentRef.current.set(kind, operationId);
    }
    try {
      await purchaseStreakItem(getDb(), {
        kind,
        cost,
        operationId,
        reason: `streak-item-${kind}`,
      });
      streakBuyIntentRef.current.delete(kind);
      refresh();
      celebrateReward({
        title: `${kind} purchased`,
        coins: -cost,
        emoji: "🛡️",
      });
    } catch (error) {
      if (error instanceof InsufficientFundsError) {
        showToast({ title: "Not enough coins", tone: "warning" });
      } else {
        console.error("[rewards] streak item purchase failed", error);
        showToast({
          title: "Purchase failed",
          detail: "Your coins are unchanged — try again.",
          tone: "danger",
        });
      }
    } finally {
      streakBuyInFlightRef.current.delete(kind);
    }
  };

  // Destructive-action safety: a purchase spends earned currency, so the
  // price pill requires a confirming second tap; the arm expires quickly so
  // a stray tap can never spend coins minutes later.
  const [armedBuyId, setArmedBuyId] = useState<string | null>(null);
  const armTimerRef = useRef<PurchaseArmTimer | null>(null);
  const disarmBuy = useCallback(() => {
    clearTimeout(armTimerRef.current ?? undefined);
    armTimerRef.current = null;
    setArmedBuyId(null);
  }, []);
  useEffect(() => disarmBuy, [disarmBuy]);

  const onBuyPress = (def: CosmeticDef) => {
    if (armedBuyId !== def.id) {
      clearTimeout(armTimerRef.current ?? undefined);
      armTimerRef.current = null;
      setArmedBuyId(def.id);
      armTimerRef.current = setTimeout(disarmBuy, PURCHASE_CONFIRM_MS);
      return;
    }
    disarmBuy();
    void onBuy(def);
  };

  const onBuy = async (def: CosmeticDef) => {
    if (busyRef.current) {
      return;
    }
    busyRef.current = true;
    try {
      const result = await purchaseCosmetic(
        getDb(),
        def,
        data.cosmeticProgression,
      );
      if (result === "purchased") {
        refresh();
        celebrateReward({
          title: `Unlocked ${def.name}`,
          cosmeticName: def.name,
          coins: -(def.price ?? 0),
          emoji: def.preview.emoji ?? "✨",
        });
      } else if (result === "insufficient") {
        showToast({ title: "Not enough coins", tone: "warning" });
      } else if (result === "already-owned") {
        showToast({ title: "Already owned", tone: "info" });
      }
    } catch (error) {
      console.error("[rewards] purchase failed", error);
      // Campaign 028: a failed purchase used to be console-only. The spend is
      // transactional, so a rejection means no coins moved — say so.
      showToast({
        title: "Couldn't purchase that",
        detail: "Nothing was changed — try again.",
        tone: "danger",
      });
    } finally {
      busyRef.current = false;
    }
  };

  const onEquip = async (def: CosmeticDef) => {
    if (busyRef.current) {
      return;
    }
    busyRef.current = true;
    try {
      const ok = await equipCosmeticPersisted(
        getDb(),
        def,
        data.cosmeticProgression,
      );
      if (ok) {
        refresh();
        showToast({ title: `Equipped ${def.name}`, tone: "success" });
      } else {
        // Campaign 028 sweep: `false` means the item stopped being owned
        // between render and tap. The silent no-op read as a dead button, so
        // surface the honest state instead (equipping never touches currency).
        showToast({
          title: "Couldn't equip that",
          detail: "This item is no longer owned — try again.",
          tone: "danger",
        });
      }
    } catch (error) {
      console.error("[rewards] equip failed", error);
      // Campaign 028: a failed equip used to be console-only. The settings
      // write is transactional, so nothing was changed on rejection.
      showToast({
        title: "Couldn't equip that",
        detail: "Nothing was changed — try again.",
        tone: "danger",
      });
    } finally {
      busyRef.current = false;
    }
  };

  const onClaim = async (item: RewardInboxItem) => {
    if (busyRef.current) {
      return;
    }
    busyRef.current = true;
    try {
      const outcome = await claimReward(getDb(), item, new Date());
      if (outcome.status === "claimed") {
        refresh();
        celebrateReward({
          title: item.title,
          xp: outcome.xp,
          coins: outcome.coins,
          emoji: item.kind === "milestone" ? "🔥" : "🏆",
        });
      } else if (outcome.status === "unavailable") {
        // Stale inbox entry (e.g. the period rolled over) — drop it from view.
        refresh();
      }
    } catch (error) {
      console.error("[rewards] claim failed", error);
      // Campaign 027: the failure used to be console-only. The item stays
      // claimable and the toast tells the player nothing was lost.
      showToast({
        title: "Couldn't claim that reward",
        detail: "Nothing was changed — try again.",
        tone: "danger",
      });
    } finally {
      busyRef.current = false;
    }
  };

  const onClaimAll = async () => {
    if (busyRef.current) {
      return;
    }
    busyRef.current = true;
    try {
      const result = await claimAllRewards(getDb(), new Date());
      if (result.claimedCount > 0) {
        refresh();
        celebrateReward({
          title: `Claimed ${result.claimedCount} reward${
            result.claimedCount === 1 ? "" : "s"
          }`,
          xp: result.totalXp,
          coins: result.totalCoins,
          emoji: "🎁",
        });
      } else {
        // Nothing left (or everything was already claimed by a concurrent
        // pass) — resync so stale rows disappear.
        refresh();
      }
    } catch (error) {
      console.error("[rewards] claim-all failed", error);
      // Campaign 027: surface the failure; already-durable claims resync on
      // the next focus, and the toast confirms nothing was silently lost.
      showToast({
        title: "Couldn't claim rewards",
        detail: "Nothing was lost — try again.",
        tone: "danger",
      });
      refresh();
    } finally {
      busyRef.current = false;
    }
  };

  const collection = collectionProgress(
    COSMETIC_DEFINITIONS,
    data.cosmeticProgression,
    data.profileSettings,
  );
  const hasInbox = data.inbox.length > 0;

  // Equipped set identity for the quiet hero state (names only; the collection
  // grid below owns the objects).
  const equippedNames = COSMETIC_SLOTS.map((slot) => {
    const id = data.equippedIds[slot];
    const name = id ? COSMETIC_DEFINITIONS.find((def) => def.id === id)?.name : undefined;
    const label = slot === 'avatarFrame' ? 'Frame' : slot === 'accent' ? 'Color' : 'Effect';
    return name ? `${label}: ${name}` : undefined;
  }).filter((name): name is string => name !== undefined);

  // Use rows for enlarged text and narrow viewports. Otherwise, derive grid
  // columns from the actual shell width with a readable minimum cell size.
  const cellWidth: ViewStyle = {
    width: columns === 1 ? '100%' : Math.floor((availableWidth - (columns - 1) * Spacing.two) / columns),
  };
  const visibleCosmetics = COSMETIC_DEFINITIONS.filter((definition) => {
    const owned = isCosmeticOwned(definition, data.cosmeticProgression, data.profileSettings);
    return collectionFilter === 'all' || (collectionFilter === 'owned' ? owned : !owned);
  });

  const shownInbox = showAllClaims ? data.inbox : data.inbox.slice(0, 1);

  const now = new Date();
  const today = localDateString(now);
  const currentStreak = effectiveCurrent(data.streakState, today);
  const streakStatus = (() => {
    const { lastActiveDate, atRisk } = data.streakState;
    if (lastActiveDate === today) {
      return {
        label: "Active today",
        dotColor: b.mint,
        textColor: b.mintText,
      };
    }
    if (atRisk) {
      return {
        label: "At risk — freeze or shield available",
        dotColor: b.amber,
        textColor: b.amberText,
      };
    }
    if (lastActiveDate !== null) {
      const missedDays = daysBetween(today, lastActiveDate) - 1;
      if (missedDays >= 1 && missedDays <= RECOVERY_MAX_STREAK_RESTORE_DAYS) {
        return {
          label: "Missed — recovery available",
          dotColor: b.coral,
          textColor: b.coralText,
        };
      }
    }
    return {
      label: "No active streak",
      dotColor: b.inkMuted,
      textColor: b.inkSecondary,
    };
  })();

  return (
    <ScreenShell>
      <View style={styles.column}>
        <BackLink testID="rewards-back" onPress={goBack} />

      {/* BRIO Calm Editorial Rewards Hero */}
      <Entrance index={0}>
        <View
          style={[
            styles.vaultBanner,
            {
              backgroundColor: b.surface,
              borderColor: b.border,
            },
          ]}>
          <View style={styles.vaultMainRow}>
            <View
              style={[
                styles.heroEmblem,
                {
                  borderColor: b.border,
                  backgroundColor: b.surfaceAlt,
                },
              ]}>
              <Image
                source={BRIO_ART.heroVictoryChest}
                style={styles.heroEmblemImage}
                resizeMode="cover"
                accessibilityIgnoresInvertColors
              />
            </View>

            <View style={styles.vaultTitleCol}>
              <Text
                testID="rewards-title"
                style={{
                  color: b.ink,
                  fontFamily: BrioFonts.display,
                  fontSize: 28,
                  fontWeight: "800",
                  letterSpacing: -0.6,
                }}>
                Rewards
              </Text>
              <Text
                style={[
                  styles.vaultSubtitle,
                  { color: b.inkSecondary, fontFamily: BrioFonts.sans },
                ]}>
                Claims, streak protection & collectibles
              </Text>
            </View>
          </View>
        </View>
      </Entrance>

      {!loaded ? (
        <StateCard variant="loading" title="Loading…" message="Fetching your rewards." testID="rewards-loading" />
      ) : error ? (
        <StateCard variant="error" title="Couldn't load rewards"
          message="Your rewards data is unavailable right now." testID="rewards-error"
          action={{ label: "Try again", onPress: refresh }} />
      ) : (
        <>
          <View
            testID="rewards-hero"
            style={[
              styles.treasuryCard,
              {
                backgroundColor: b.surface,
                borderColor: b.border,
              },
            ]}>
            <View style={[styles.summaryRow, rowCollection && styles.stack]}>
              <View
                style={[
                  styles.treasuryBadge,
                  {
                    backgroundColor: b.surfaceAlt,
                    borderColor: b.border,
                  },
                ]}>
                <Coins size={18} color={b.inkSecondary} strokeWidth={2} />
                <View style={styles.flexText}>
                  <Text
                    style={{
                      color: b.inkMuted,
                      fontFamily: BrioFonts.sans,
                      fontSize: 10,
                      fontWeight: "700",
                      letterSpacing: 0.7,
                    }}>
                    BALANCE
                  </Text>
                  <Text
                    testID="rewards-balance"
                    style={[
                      styles.balanceReadout,
                      { color: b.ink, fontFamily: BrioFonts.mono },
                    ]}>
                    {data.balance + " coins"}
                  </Text>
                </View>
              </View>
              {hasInbox ? (
                <View style={styles.claimSummary}>
                  <ThemedText type="bodyLarge" themeColor="warningText">
                    {data.inbox.length + (data.inbox.length === 1 ? " reward ready to claim" : " rewards ready to claim")}
                  </ThemedText>
                  {data.inbox.length > 1 ? (
                    <Button label={"Claim all " + data.inbox.length} size="md" variant="primary"
                      fullWidth={rowCollection} testID="rewards-claim-all"
                      accessibilityLabel={"Claim all " + data.inbox.length + " available rewards"}
                      onPress={() => void onClaimAll()} />
                  ) : null}
                </View>
              ) : (
                <ThemedText type="bodySmall" themeColor="textSecondary">No rewards waiting</ThemedText>
              )}
            </View>
            {equippedNames.length > 0 ? (
              <ThemedText type="caption" themeColor="textSecondary">{"Equipped · " + equippedNames.join(" · ")}</ThemedText>
            ) : null}
          </View>

          <Section title="Ready to claim" testID="rewards-inbox">
            {data.inbox.length === 0 ? (
              <View
                testID="rewards-inbox-empty"
                style={[
                  styles.compactEmptyCard,
                  {
                    backgroundColor: b.surface,
                    borderColor: b.border,
                  },
                ]}>
                <AppIcon name="target" size={20} tone="textSecondary" />
                <View style={styles.flexText}>
                  <ThemedText type="bodyLarge">All caught up</ThemedText>
                  <ThemedText type="caption" themeColor="textSecondary">
                    Play, complete quests and keep your streak alive.
                  </ThemedText>
                </View>
              </View>
            ) : shownInbox.map((item, index) => (
              <View key={item.key}
                style={[styles.itemRow, rowCollection && styles.stack,
                  index < shownInbox.length - 1 ? { borderBottomWidth: HAIRLINE, borderBottomColor: theme.border } : null]}
                testID={"rewards-item-" + inboxTestId(item)}>
                <View style={styles.itemHeading}>
                  <View style={[styles.itemIcon, { backgroundColor: theme.successSoft }]}>
                    <AppIcon name={item.kind === "milestone" ? "streak" : "award"} tone="successText" />
                  </View>
                  <View style={styles.flexText}>
                    <ThemedText type="bodyLarge">{item.title}</ThemedText>
                    <ThemedText type="caption" themeColor="textSecondary">{item.description}</ThemedText>
                    <View style={styles.rewardPills}>
                      <Badge tone="xp" label={"+" + item.rewardXp + " XP"} size="sm" />
                      <Badge tone="currency" label={"+" + item.rewardCurrency + " coins"} size="sm" />
                    </View>
                  </View>
                </View>
                <Button label="Claim" size="sm" variant={data.inbox.length > 1 ? 'secondary' : 'primary'} fullWidth={rowCollection}
                  testID={"reward-claim-" + inboxTestId(item)}
                  accessibilityLabel={"Claim " + item.title}
                  onPress={() => void onClaim(item)} />
              </View>
            ))}
            {data.inbox.length > 1 ? (
              <Button label={showAllClaims ? "Show fewer rewards" : "Show all " + data.inbox.length + " rewards"}
                variant="ghost" size="sm" fullWidth={false} testID="rewards-inbox-toggle"
                accessibilityLabel={showAllClaims ? "Show fewer claimable rewards" : "Show all claimable rewards"}
                onPress={() => setShowAllClaims((shown) => !shown)} />
            ) : null}
          </Section>

          <Section title="Streak protection" testID="rewards-streak-protection">
            <View
              testID="rewards-streak-status"
              style={[
                styles.streakStatusBanner,
                {
                  backgroundColor: b.surface,
                  borderColor: b.border,
                },
              ]}>
              <View
                style={[
                  styles.streakStatusDot,
                  { backgroundColor: streakStatus.dotColor },
                ]}
              />
              <View style={styles.flexText}>
                <Text
                  testID="rewards-streak-count"
                  style={[
                    styles.streakCountText,
                    { color: b.ink, fontFamily: BrioFonts.sans },
                  ]}>
                  {`${currentStreak} day streak`}
                </Text>
                <Text
                  testID="rewards-streak-state"
                  style={[
                    styles.streakStateText,
                    { color: streakStatus.textColor, fontFamily: BrioFonts.sans },
                  ]}>
                  {streakStatus.label}
                </Text>
              </View>
            </View>
            <Card variant="outlined" padding="md" style={styles.protectionCard}>
              {STREAK_ITEMS.map((item, index) => {
                const itemTone = STREAK_ITEM_TONES[item.kind];
                const ownedCount = data.inventory[item.kind];
                const canApply =
                  item.kind === "freeze"
                    ? canApplyFreeze(data.streakState, data.profileSettings, now)
                    : item.kind === "shield"
                      ? canApplyShield(data.streakState, data.profileSettings, now)
                      : canApplyRecovery(data.streakState, data.profileSettings, now);
                const applyHint =
                  item.kind === "recovery"
                    ? "Available after a missed streak"
                    : "Available when your streak is at risk";
                return (
                  <View
                    key={item.kind}
                    style={[
                      styles.streakItemBlock,
                      index < STREAK_ITEMS.length - 1
                        ? { borderBottomWidth: HAIRLINE, borderBottomColor: theme.border }
                        : null,
                    ]}
                    testID={"rewards-streak-item-" + item.kind}>
                    <View style={styles.itemHeading}>
                      <View style={[styles.itemIcon, { backgroundColor: theme[itemTone.soft] }]}>
                        <AppIcon name={item.kind === "recovery" ? "retry" : "shield"} size={18} tone={itemTone.ink} />
                      </View>
                      <View style={styles.flexText}>
                        <ThemedText type="bodyLarge">{item.label + " × " + ownedCount}</ThemedText>
                        <ThemedText type="caption" themeColor="textSecondary">{item.caption}</ThemedText>
                      </View>
                    </View>
                    <View style={[styles.streakActionRow, rowCollection && styles.stack]}>
                      <Button
                        label="Apply"
                        size="sm"
                        variant={canApply ? "primary" : "secondary"}
                        fullWidth={rowCollection}
                        style={!rowCollection ? styles.streakActionBtn : undefined}
                        testID={`streak-apply-${item.kind}`}
                        accessibilityLabel={`Apply ${item.label}`}
                        accessibilityHint={
                          canApply
                            ? `Uses one owned ${item.label.toLowerCase()} to protect your streak.`
                            : ownedCount > 0
                              ? applyHint
                              : `Buy a ${item.label.toLowerCase()} first. ${applyHint}.`
                        }
                        disabled={!canApply}
                        onPress={() => { void onApplyStreakItem(item.kind); }}
                      />
                      <Button
                        label={ITEM_COSTS[item.kind] + " coins"}
                        size="sm"
                        variant="secondary"
                        fullWidth={rowCollection}
                        style={!rowCollection ? styles.streakActionBtn : undefined}
                        testID={"rewards-streak-buy-" + item.kind}
                        accessibilityLabel={"Buy " + item.label + " for " + ITEM_COSTS[item.kind] + " coins"}
                        disabled={!canPurchase(data.balance, item.kind, data.profileSettings, now)}
                        onPress={() => { void onBuyStreakItem(item.kind); }}
                      />
                    </View>
                  </View>
                );
              })}
            </Card>
          </Section>

          <View style={styles.section} testID="rewards-collection">
            <View style={styles.collectionHeading}>
              <AppIcon name="layers" tone="accentText" />
              <ThemedText type="headline" accessibilityRole="header">Your collection</ThemedText>
            </View>
            <ThemedText type="bodySmall" themeColor="textSecondary" testID="rewards-collection-intro">
              The starter set is included. Earn more through play or use earned coins for new looks.
            </ThemedText>
            <View style={styles.collectionProgress}>
              <ThemedText type="caption" themeColor="textSecondary" testID="rewards-collection-total">
                {formatGoalProgress(collection.ownedTotal, collection.total) + " owned"}
              </ThemedText>
              <ProgressBar value={collection.total > 0 ? collection.ownedTotal / collection.total : 0}
                tone="accent"
                accessibilityLabel={"Collection, " + formatGoalProgress(collection.ownedTotal, collection.total) + " owned"} />
            </View>
            <View style={styles.collectionFilters}>
              {(["all", "owned", "locked"] as const).map((filter) => {
                const selected = collectionFilter === filter;
                const label = filter === "all" ? "All items" : filter === "owned" ? "Owned" : "Locked";
                return (
                  <Tappable key={filter} testID={"rewards-filter-" + filter}
                    accessibilityLabel={label + " cosmetics"} accessibilityState={{ selected }}
                    onPress={() => {
                      if (collectionFilter !== filter) {
                        disarmBuy();
                        setCollectionFilter(filter);
                      }
                    }}
                    style={[styles.collectionFilter, { backgroundColor: selected ? theme.accent : theme.surface,
                      borderColor: selected ? theme.accent : theme.border }]}
                    pressedStyle={{ opacity: 0.8 }}>
                    <ThemedText type="label" themeColor={selected ? "accentOn" : "text"}>{label}</ThemedText>
                  </Tappable>
                );
              })}
            </View>
          </View>

          {visibleCosmetics.length === 0 ? (
            <EmptyState icon={<AppIcon name="layers" size={22} />}
              title={collectionFilter === "locked" ? "Collection complete" : "No items in this view"}
              message={collectionFilter === "locked" ? "You own every item in this collection." : "Choose All items to browse the collection."}
              testID="rewards-collection-empty" />
          ) : COSMETIC_SLOTS.map((slot) => {
            const allDefs = COSMETIC_DEFINITIONS.filter((definition) => definition.slot === slot);
            const defs = visibleCosmetics.filter((definition) => definition.slot === slot);
            if (defs.length === 0) return null;
            const ownedCount = allDefs.filter((definition) =>
              isCosmeticOwned(definition, data.cosmeticProgression, data.profileSettings)).length;
            const readout = formatGoalProgress(ownedCount, allDefs.length);
            return (
              <Section key={slot} title={SLOT_LABELS[slot]} testID={"rewards-slot-" + slot}>
                <View testID={"rewards-collection-slot-" + slot}>
                  <ProgressBar value={allDefs.length > 0 ? ownedCount / allDefs.length : 0}
                    valueLabel={readout + " owned"} tone="accent"
                    accessibilityLabel={SLOT_LABELS[slot] + ", " + readout + " owned"} />
                </View>
                <View style={styles.tileGrid} testID={"rewards-grid-" + slot}>
                  {defs.map((def) => {
                    const owned = isCosmeticOwned(def, data.cosmeticProgression, data.profileSettings);
                    const equipped = data.equippedIds[slot] === def.id;
                    const earned = owned && def.unlock.type !== "default" && def.unlock.type !== "purchase";
                    const armed = armedBuyId === def.id;
                    const state: CollectibleState = equipped ? "equipped" : owned ? "owned" : "locked";
                    const detail = owned ? def.unlock.type === "default" ? "Included" : earned ? "Earned" : "Owned" : unlockHint(def);
                    return (
                      <View key={def.id} testID={"rewards-cosmetic-" + def.id}
                        accessibilityLabel={def.name + ". " + (equipped ? "Equipped" : owned ? earned ? "Earned and owned" : "Owned" : "Locked. " + unlockHint(def))}
                        style={[styles.tileCell, cellWidth]}>
                        <View style={styles.tileWrap}>
                          <CollectibleTile name={def.name} slot={slot} preview={def.preview} state={state}
                            detail={detail} layout={rowCollection ? "row" : "grid"} identityKey={def.id} />
                        </View>
                        <View style={styles.tileAction}>
                          {owned && !equipped ? (
                            <Button label="Equip" size="sm" variant="secondary" fullWidth={rowCollection}
                              testID={"cosmetic-equip-" + def.id} accessibilityLabel={"Equip " + def.name}
                              onPress={() => void onEquip(def)} />
                          ) : null}
                          {!owned && def.unlock.type === "purchase" ? (
                            <Button label={armed ? "Confirm" : (def.price ?? 0) + " coins"} size="sm"
                              variant={armed ? "danger" : "secondary"} fullWidth={rowCollection}
                              testID={"cosmetic-buy-" + def.id}
                              accessibilityLabel={armed ? "Confirm purchase of " + def.name + " for " + (def.price ?? 0) + " coins"
                                : "Buy " + def.name + " for " + (def.price ?? 0) + " coins"}
                              accessibilityHint={armed ? "Confirmation armed. Tap again to spend coins."
                                : "Requires a confirming second tap. Spends earned coins."}
                              disabled={data.balance < (def.price ?? 0)} onPress={() => onBuyPress(def)} />
                          ) : null}
                        </View>
                      </View>
                    );
                  })}
                </View>
              </Section>
            );
          })}

          <Section title="Recent rewards" testID="rewards-history">
            {data.history.length === 0 ? (
              <EmptyState icon={<AppIcon name="time" size={20} />} title="No rewards yet"
                message="Complete a session to earn your first XP and coins." testID="rewards-history-empty" />
            ) : data.history.map((entry, index) => {
              const xpEntry = (entry.xp ?? 0) !== 0;
              const negativeCoins = (entry.coins ?? 0) < 0;
              const tone = xpEntry ? "xpText" : negativeCoins ? "dangerText" : "currencyText";
              return (
                <ReportRow key={entry.id} label={entry.label}
                  hint={entry.detail ? formatHistoryDate(entry.at) + " · " + entry.detail : formatHistoryDate(entry.at)}
                  icon={<AppIcon name={xpEntry ? "star" : "coins"} size={18} tone={tone} />}
                  trailing={<ThemedText type="bodyLarge" themeColor={tone}>{formatHistoryAmount(entry)}</ThemedText>}
                  testID={"rewards-history-" + entry.id.replace(/[^a-zA-Z0-9]+/g, "-")}
                  divider={index < data.history.length - 1} />
              );
            })}
          </Section>
          <Button label="Done" size="md" variant="ghost" fullWidth={false} testID="rewards-done"
            accessibilityLabel="Done" onPress={goBack}
            style={styles.doneButton} />
        </>
      )}
      </View>
    </ScreenShell>
  );
}

function Section({ title, testID, children }: { title: string; testID: string; children: ReactNode }) {
  return (
    <View style={styles.section} testID={testID}>
      <ThemedText type="headline" accessibilityRole="header">{title}</ThemedText>
      {children}
    </View>
  );
}

/** Short local date for history rows (display only). */
function formatHistoryDate(at: number): string {
  const date = new Date(at);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate(),
  ).padStart(2, "0")}`;
}

/** "+10 XP" / "+25 coins" / "-150 coins" summary for one history row. */
function formatHistoryAmount(entry: RewardHistoryEntry): string {
  if (entry.xp != null && entry.xp !== 0) {
    return `+${entry.xp} XP`;
  }
  if (entry.coins != null) {
    return `${entry.coins >= 0 ? "+" : ""}${entry.coins} coins`;
  }
  return "";
}

const styles = StyleSheet.create({
  column: {
    maxWidth: REWARDS_MAX_WIDTH,
    width: "100%",
    alignSelf: "center",
    gap: Spacing.three,
  },
  compactEmptyCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  vaultBanner: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 18,
    overflow: "hidden",
  },
  vaultMainRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
  },
  heroEmblem: {
    width: 60,
    height: 60,
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
  },
  heroEmblemImage: {
    width: "100%",
    height: "100%",
  },
  vaultTitleCol: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  vaultSubtitle: {
    fontSize: 13,
    lineHeight: 18,
  },
  treasuryCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    gap: Spacing.two,
  },
  treasuryBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    flex: 1,
  },
  balanceReadout: {
    fontSize: 18,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  streakStatusBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  streakStatusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  streakCountText: {
    fontSize: 15,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  streakStateText: {
    fontSize: 13,
    fontWeight: "500",
    lineHeight: 18,
  },
  streakItemBlock: {
    gap: Spacing.oneHalf,
    paddingVertical: Spacing.two,
  },
  streakActionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.oneHalf,
  },
  streakActionBtn: {
    flex: 1,
  },
  flexText: { flex: 1, minWidth: 0, gap: Spacing.half },
  summary: { gap: Spacing.two },
  summaryRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: Spacing.two },
  summaryText: { flexDirection: "row", alignItems: "center", gap: Spacing.one, flex: 1 },
  claimSummary: { flex: 1, gap: Spacing.one },
  stack: { flexDirection: "column", alignItems: "stretch" },
  section: { gap: Spacing.two },
  protectionCard: { gap: Spacing.one },
  itemRow: { flexDirection: "row", alignItems: "center", gap: Spacing.two, minHeight: MIN_TOUCH_TARGET, paddingVertical: Spacing.two },
  itemHeading: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.oneHalf, flex: 1 },
  itemIcon: { width: 36, height: 36, borderRadius: Radii.medium, alignItems: "center", justifyContent: "center" },
  rewardPills: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.one },
  collectionHeading: { flexDirection: "row", alignItems: "center", gap: Spacing.oneHalf },
  collectionProgress: { gap: Spacing.one },
  collectionFilters: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.one },
  collectionFilter: { minHeight: MIN_TOUCH_TARGET, paddingHorizontal: Spacing.two, paddingVertical: Spacing.one,
    borderRadius: Radii.pill, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  tileGrid: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  tileCell: { gap: Spacing.one },
  // The tile's flex resolves width in this row; its native content owns height.
  tileWrap: { flexDirection: "row" },
  tileAction: { gap: Spacing.one },
  doneButton: { alignSelf: "center" },
});
