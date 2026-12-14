/**
 * Rewards & Streak Vault — `/rewards`
 *
 * Wrapped in `<BrioScreen scene="observatory">` so the Starlight Observatory
 * (dark) / Sunlit Sanctuary (light) surrounds the vault. Showcases the
 * handcrafted `BRIO_ART.heroVictoryChest` inside a sculpted vault header with
 * a gleaming coin balance crystal and `<FloatingBob>`. Claimable rewards,
 * Streak Protection shields (Freeze / Shield / Recovery), cosmetics shop &
 * collection, and history rest inside frosted `<TactileCard>` containers with
 * physical 3D `<TactileButton>` Claim / Buy / Apply controls.
 *
 * Preserves the exact `applyOwnedStreakItem` Streak Protection Apply workflow,
 * coin purchase flow, claim flow, centered max-width `560px`, and all testIDs.
 */
import {
  ArrowLeft,
  Award,
  Coins,
  Flame,
  Layers,
  RotateCcw,
  Shield,
  Snowflake,
  Sparkles,
} from "lucide-react-native";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type ViewStyle,
} from "react-native";

import { ACHIEVEMENT_DEFINITIONS_V1 } from "@/achievements";
import { BRIO_ART } from "@/brio/artwork";
import {
  BrioScreen,
  FloatingBob,
  ShinyProgressBar,
  TactileButton,
  TactileCard,
} from "@/brio/components";
import { BrioFonts, hexAlpha, useBrioTheme } from "@/brio/theme";
import { MIN_TOUCH_TARGET } from "@/components/a11y";
import { CollectibleTile, type CollectibleState } from "@/components/rewards/collectible-tile";
import { StateCard } from "@/components/shell";
import { formatGoalProgress } from "@/components/shell/format";
import { ThemedText } from "@/components/themed-text";
import {
  AppIcon,
  Badge,
  Button,
  EmptyState,
  Entrance,
  HAIRLINE,
  ReportRow,
  showToast,
  Tappable,
  useSafeBack,
} from "@/components/ui";
import { Radii, Spacing } from "@/constants/theme";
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
import type { AppDatabase } from "@/db";
import { getDb, InsufficientFundsError, purchaseStreakItem } from "@/db";
import { useDbData } from "@/hooks/use-db-data";
import { useContentMaxWidth, useScreenGutter } from "@/platform/layout";
import { refreshProgression } from "@/progression";
import {
  progressionFocusSyncDue,
  progressionInputFingerprint,
  readNewestProgressionInput,
  runProgressionSync,
} from "@/progression/focus-sync";
import { QUEST_DEFINITIONS_V1 } from "@/quests";
import { celebrateReward } from "@/rewards/celebration";
import {
  loadRewardHistory,
  type RewardHistoryEntry,
} from "@/rewards/history";
import {
  claimAllRewards,
  claimReward,
  collectClaimableRewards,
  type RewardInboxItem,
} from "@/rewards/inbox";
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
  const newest = await readNewestProgressionInput(db, now.getTime());
  const fingerprint = progressionInputFingerprint(newest);
  if (progressionFocusSyncDue(now.getTime(), fingerprint)) {
    try {
      await runProgressionSync((syncNow) => refreshProgression(db, syncNow), now, fingerprint);
    } catch (error) {
      console.error("[rewards] progression refresh failed", error);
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
  const b = useBrioTheme();
  const goBack = useSafeBack("/(tabs)/profile");
  const { width, fontScale } = useWindowDimensions();
  const gutter = useScreenGutter();
  const availableWidth = Math.min(useContentMaxWidth() - 2 * gutter, REWARDS_MAX_WIDTH);
  const rowCollection = width < 360 || fontScale >= 1.5;
  const columns = rowCollection
    ? 1
    : Math.max(1, Math.min(4, Math.floor((availableWidth + Spacing.two) / (164 + Spacing.two))));
  const [collectionFilter, setCollectionFilter] = useState<"all" | "owned" | "locked">("all");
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
        showToast({
          title: "Couldn't equip that",
          detail: "This item is no longer owned — try again.",
          tone: "danger",
        });
      }
    } catch (error) {
      console.error("[rewards] equip failed", error);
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
        refresh();
      }
    } catch (error) {
      console.error("[rewards] claim failed", error);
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
        refresh();
      }
    } catch (error) {
      console.error("[rewards] claim-all failed", error);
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

  // Equipped set identity for the hero summary (names only; the collection
  // grid below owns the objects).
  const equippedNames = COSMETIC_SLOTS.map((slot) => {
    const id = data.equippedIds[slot];
    const name = id ? COSMETIC_DEFINITIONS.find((def) => def.id === id)?.name : undefined;
    const label = slot === "avatarFrame" ? "Frame" : slot === "accent" ? "Color" : "Effect";
    return name ? `${label}: ${name}` : undefined;
  }).filter((name): name is string => name !== undefined);

  // Use rows for enlarged text and narrow viewports. Otherwise, derive grid
  // columns from the actual shell width with a readable minimum cell size.
  const cellWidth: ViewStyle = {
    width: columns === 1 ? "100%" : Math.floor((availableWidth - (columns - 1) * Spacing.two) / columns),
  };
  const visibleCosmetics = COSMETIC_DEFINITIONS.filter((definition) => {
    const owned = isCosmeticOwned(definition, data.cosmeticProgression, data.profileSettings);
    return collectionFilter === "all" || (collectionFilter === "owned" ? owned : !owned);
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

  const streakItemPalette = (kind: StreakItemKind) => {
    switch (kind) {
      case "freeze":
        return {
          bg: b.skySoft,
          border: hexAlpha(b.sky, 0.34),
          ink: b.skyText,
          icon: <Snowflake size={18} color={b.skyText} strokeWidth={2.2} />,
        };
      case "shield":
        return {
          bg: b.violetSoft,
          border: hexAlpha(b.violet, 0.34),
          ink: b.violetText,
          icon: <Shield size={18} color={b.violetText} strokeWidth={2.2} />,
        };
      case "recovery":
        return {
          bg: b.mintSoft,
          border: hexAlpha(b.mint, 0.34),
          ink: b.mintText,
          icon: <RotateCcw size={18} color={b.mintText} strokeWidth={2.2} />,
        };
    }
  };

  return (
    <BrioScreen scene="observatory">
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.scrollContent,
          { paddingHorizontal: gutter },
        ]}>
        <View style={styles.column}>
          <View style={styles.topNav}>
            <Pressable
              testID="rewards-back"
              accessibilityRole="button"
              accessibilityLabel="Back"
              onPress={goBack}
              style={({ pressed }) => [
                styles.backPill,
                {
                  backgroundColor: pressed ? b.surfaceAlt : b.cardGlassStrong,
                  borderColor: b.border,
                  borderBottomColor: b.cardLip,
                },
              ]}>
              <ArrowLeft size={16} color={b.ink} strokeWidth={2.4} />
              <Text
                style={[
                  styles.backLabel,
                  { color: b.ink, fontFamily: BrioFonts.display },
                ]}>
                Back
              </Text>
            </Pressable>
          </View>

          {/* Sculpted Relic Vault Hero Header */}
          <Entrance index={0}>
            <TactileCard
              padding={0}
              radius={26}
              backgroundColor={b.cardGlassStrong}
              style={styles.vaultCard}>
              <View style={styles.vaultBanner}>
                <Image
                  source={BRIO_ART.heroVictoryChest}
                  blurRadius={Platform.OS === "web" ? 4 : 6}
                  style={styles.vaultBackdropImg}
                  resizeMode="cover"
                  accessibilityIgnoresInvertColors
                />
                <View
                  style={[
                    styles.vaultBackdropVeil,
                    {
                      backgroundColor: b.dark
                        ? "rgba(10, 16, 40, 0.72)"
                        : "rgba(255, 249, 239, 0.78)",
                    },
                  ]}
                />

                <View style={styles.vaultMainRow}>
                  <View style={styles.chestOrbWrap}>
                    <View
                      style={[
                        styles.chestOrbGlow,
                        {
                          backgroundColor: hexAlpha(b.amber, b.dark ? 0.30 : 0.22),
                        },
                      ]}
                    />
                    <FloatingBob amplitude={3} duration={3400}>
                      <View
                        style={[
                          styles.heroEmblem,
                          {
                            borderColor: hexAlpha(b.amber, b.dark ? 0.65 : 0.55),
                            backgroundColor: b.surface,
                          },
                        ]}>
                        <Image
                          source={BRIO_ART.heroVictoryChest}
                          style={styles.heroEmblemImage}
                          resizeMode="cover"
                          accessibilityIgnoresInvertColors
                        />
                      </View>
                    </FloatingBob>
                  </View>

                  <View style={styles.vaultTitleCol}>
                    <View
                      style={[
                        styles.vaultEyebrowPill,
                        {
                          backgroundColor: b.amberSoft,
                          borderColor: hexAlpha(b.amber, b.dark ? 0.45 : 0.32),
                        },
                      ]}>
                      <Sparkles size={11} color={b.amberText} strokeWidth={2.4} />
                      <Text
                        style={[
                          styles.vaultEyebrowText,
                          { color: b.amberText, fontFamily: BrioFonts.display },
                        ]}>
                        TREASURE VAULT
                      </Text>
                    </View>
                    <Text
                      testID="rewards-title"
                      style={[
                        styles.vaultTitle,
                        { color: b.ink, fontFamily: BrioFonts.display },
                      ]}>
                      Rewards
                    </Text>
                    <Text
                      style={[
                        styles.vaultSubtitle,
                        { color: b.inkSecondary, fontFamily: BrioFonts.sans },
                      ]}>
                      Claims, streak shields & collectibles
                    </Text>
                  </View>
                </View>
              </View>

              {loaded && !error ? (
                <View
                  testID="rewards-hero"
                  style={[
                    styles.treasuryFooter,
                    { borderTopColor: b.border },
                  ]}>
                  <View style={[styles.summaryRow, rowCollection && styles.stack]}>
                    {/* Gleaming Coin Balance Crystal */}
                    <View
                      style={[
                        styles.coinCrystal,
                        {
                          backgroundColor: b.amberSoft,
                          borderColor: hexAlpha(b.amber, b.dark ? 0.48 : 0.36),
                          borderBottomColor: hexAlpha(b.amberLip, 0.55),
                        },
                      ]}>
                      <View
                        style={[
                          styles.coinIconOrb,
                          { backgroundColor: b.amber },
                        ]}>
                        <Coins size={16} color={b.amberOn} strokeWidth={2.4} />
                      </View>
                      <View style={styles.flexText}>
                        <Text
                          style={[
                            styles.coinCaption,
                            { color: b.amberText, fontFamily: BrioFonts.display },
                          ]}>
                          VAULT BALANCE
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
                        <Text
                          style={[
                            styles.claimSummaryText,
                            { color: b.amberText, fontFamily: BrioFonts.display },
                          ]}>
                          {data.inbox.length + (data.inbox.length === 1 ? " reward ready to claim" : " rewards ready to claim")}
                        </Text>
                        {data.inbox.length > 1 ? (
                          <TactileButton
                            compact
                            tone="amber"
                            label={"Claim all " + data.inbox.length}
                            testID="rewards-claim-all"
                            accessibilityLabel={"Claim all " + data.inbox.length + " available rewards"}
                            onPress={() => void onClaimAll()}
                          />
                        ) : null}
                      </View>
                    ) : (
                      <Text
                        style={[
                          styles.noRewardsText,
                          { color: b.inkSecondary, fontFamily: BrioFonts.sans },
                        ]}>
                        No rewards waiting
                      </Text>
                    )}
                  </View>
                  {equippedNames.length > 0 ? (
                    <Text
                      style={[
                        styles.equippedReadout,
                        { color: b.inkSecondary, fontFamily: BrioFonts.sans },
                      ]}>
                      {"Equipped · " + equippedNames.join(" · ")}
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </TactileCard>
          </Entrance>

          {!loaded ? (
            <StateCard variant="loading" title="Loading…" message="Fetching your rewards." testID="rewards-loading" />
          ) : error ? (
            <StateCard variant="error" title="Couldn't load rewards"
              message="Your rewards data is unavailable right now." testID="rewards-error"
              action={{ label: "Try again", onPress: refresh }} />
          ) : (
            <>
              <Section title="Ready to claim" testID="rewards-inbox">
                <TactileCard padding={16} radius={22}>
                  {data.inbox.length === 0 ? (
                    <View
                      testID="rewards-inbox-empty"
                      style={styles.compactEmptyRow}>
                      <View
                        style={[
                          styles.emptyIconTile,
                          {
                            backgroundColor: b.surfaceAlt,
                            borderColor: b.border,
                          },
                        ]}>
                        <Award size={18} color={b.inkSecondary} strokeWidth={2.2} />
                      </View>
                      <View style={styles.flexText}>
                        <Text
                          style={[
                            styles.itemTitle,
                            { color: b.ink, fontFamily: BrioFonts.display },
                          ]}>
                          All caught up
                        </Text>
                        <Text
                          style={[
                            styles.itemCaption,
                            { color: b.inkSecondary, fontFamily: BrioFonts.sans },
                          ]}>
                          Play, complete quests and keep your streak alive.
                        </Text>
                      </View>
                    </View>
                  ) : shownInbox.map((item, index) => (
                    <View
                      key={item.key}
                      style={[
                        styles.itemRow,
                        rowCollection && styles.stack,
                        index < shownInbox.length - 1
                          ? { borderBottomWidth: HAIRLINE, borderBottomColor: b.border }
                          : null,
                      ]}
                      testID={"rewards-item-" + inboxTestId(item)}>
                      <View style={styles.itemHeading}>
                        <View
                          style={[
                            styles.itemIcon,
                            {
                              backgroundColor: b.mintSoft,
                              borderColor: hexAlpha(b.mint, 0.34),
                            },
                          ]}>
                          {item.kind === "milestone" ? (
                            <Flame size={18} color={b.mintText} strokeWidth={2.2} />
                          ) : (
                            <Award size={18} color={b.mintText} strokeWidth={2.2} />
                          )}
                        </View>
                        <View style={styles.flexText}>
                          <Text
                            style={[
                              styles.itemTitle,
                              { color: b.ink, fontFamily: BrioFonts.display },
                            ]}>
                            {item.title}
                          </Text>
                          <Text
                            style={[
                              styles.itemCaption,
                              { color: b.inkSecondary, fontFamily: BrioFonts.sans },
                            ]}>
                            {item.description}
                          </Text>
                          <View style={styles.rewardPills}>
                            <Badge tone="xp" label={"+" + item.rewardXp + " XP"} size="sm" />
                            <Badge tone="currency" label={"+" + item.rewardCurrency + " coins"} size="sm" />
                          </View>
                        </View>
                      </View>
                      <TactileButton
                        compact
                        label="Claim"
                        tone={data.inbox.length > 1 ? "surface" : "primary"}
                        testID={"reward-claim-" + inboxTestId(item)}
                        accessibilityLabel={"Claim " + item.title}
                        onPress={() => void onClaim(item)}
                      />
                    </View>
                  ))}
                  {data.inbox.length > 1 ? (
                    <View style={styles.inboxToggleWrap}>
                      <Button
                        label={showAllClaims ? "Show fewer rewards" : "Show all " + data.inbox.length + " rewards"}
                        variant="ghost"
                        size="sm"
                        fullWidth={false}
                        testID="rewards-inbox-toggle"
                        accessibilityLabel={showAllClaims ? "Show fewer claimable rewards" : "Show all claimable rewards"}
                        onPress={() => setShowAllClaims((shown) => !shown)}
                      />
                    </View>
                  ) : null}
                </TactileCard>
              </Section>

              <Section title="Streak protection" testID="rewards-streak-protection">
                <TactileCard
                  testID="rewards-streak-status"
                  padding={14}
                  radius={20}
                  style={styles.streakStatusBanner}>
                  <View
                    style={[
                      styles.streakFlameTile,
                      {
                        backgroundColor: hexAlpha(streakStatus.dotColor, b.dark ? 0.22 : 0.14),
                        borderColor: hexAlpha(streakStatus.dotColor, 0.36),
                      },
                    ]}>
                    <Flame size={18} color={streakStatus.dotColor} strokeWidth={2.3} />
                  </View>
                  <View style={styles.flexText}>
                    <Text
                      testID="rewards-streak-count"
                      style={[
                        styles.streakCountText,
                        { color: b.ink, fontFamily: BrioFonts.display },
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
                </TactileCard>

                <TactileCard padding={16} radius={22} style={styles.protectionCard}>
                  {STREAK_ITEMS.map((item, index) => {
                    const palette = streakItemPalette(item.kind);
                    const ownedCount = data.inventory[item.kind];
                    const canApply =
                      item.kind === "freeze"
                        ? canApplyFreeze(data.streakState, data.profileSettings, now)
                        : item.kind === "shield"
                          ? canApplyShield(data.streakState, data.profileSettings, now)
                          : canApplyRecovery(data.streakState, data.profileSettings, now);
                    const canBuy = canPurchase(data.balance, item.kind, data.profileSettings, now);
                    return (
                      <View
                        key={item.kind}
                        style={[
                          styles.streakItemBlock,
                          index < STREAK_ITEMS.length - 1
                            ? { borderBottomWidth: HAIRLINE, borderBottomColor: b.border }
                            : null,
                        ]}
                        testID={"rewards-streak-item-" + item.kind}>
                        <View style={styles.itemHeading}>
                          <View
                            style={[
                              styles.itemIcon,
                              {
                                backgroundColor: palette.bg,
                                borderColor: palette.border,
                              },
                            ]}>
                            {palette.icon}
                          </View>
                          <View style={styles.flexText}>
                            <Text
                              style={[
                                styles.itemTitle,
                                { color: b.ink, fontFamily: BrioFonts.display },
                              ]}>
                              {item.label + " × " + ownedCount}
                            </Text>
                            <Text
                              style={[
                                styles.itemCaption,
                                { color: b.inkSecondary, fontFamily: BrioFonts.sans },
                              ]}>
                              {item.caption}
                            </Text>
                          </View>
                        </View>
                        <View style={[styles.streakActionRow, rowCollection && styles.stack]}>
                          <TactileButton
                            compact
                            label="Apply"
                            tone={canApply ? "mint" : "surface"}
                            style={!rowCollection ? styles.streakActionBtn : undefined}
                            testID={`streak-apply-${item.kind}`}
                            accessibilityLabel={`Apply ${item.label}`}
                            disabled={!canApply}
                            onPress={() => { void onApplyStreakItem(item.kind); }}
                          />
                          <TactileButton
                            compact
                            label={ITEM_COSTS[item.kind] + " coins"}
                            tone={canBuy ? "amber" : "surface"}
                            style={!rowCollection ? styles.streakActionBtn : undefined}
                            testID={"rewards-streak-buy-" + item.kind}
                            accessibilityLabel={"Buy " + item.label + " for " + ITEM_COSTS[item.kind] + " coins"}
                            disabled={!canBuy}
                            onPress={() => { void onBuyStreakItem(item.kind); }}
                          />
                        </View>
                      </View>
                    );
                  })}
                </TactileCard>
              </Section>

              <TactileCard
                padding={18}
                radius={22}
                style={styles.section}
                testID="rewards-collection">
                <View style={styles.collectionHeading}>
                  <View
                    style={[
                      styles.collectionIconTile,
                      {
                        backgroundColor: b.primarySoft,
                        borderColor: hexAlpha(b.primary, 0.3),
                      },
                    ]}>
                    <Layers size={16} color={b.primarySoftText} strokeWidth={2.3} />
                  </View>
                  <Text
                    accessibilityRole="header"
                    style={[
                      styles.sectionHeadingText,
                      { color: b.ink, fontFamily: BrioFonts.display },
                    ]}>
                    Your collection
                  </Text>
                </View>
                <Text
                  testID="rewards-collection-intro"
                  style={[
                    styles.itemCaption,
                    { color: b.inkSecondary, fontFamily: BrioFonts.sans },
                  ]}>
                  The starter set is included. Earn more through play or use earned coins for new looks.
                </Text>
                <View
                  style={styles.collectionProgress}
                  accessibilityLabel={"Collection, " + formatGoalProgress(collection.ownedTotal, collection.total) + " owned"}>
                  <Text
                    testID="rewards-collection-total"
                    style={[
                      styles.progressReadout,
                      { color: b.inkSecondary, fontFamily: BrioFonts.mono },
                    ]}>
                    {formatGoalProgress(collection.ownedTotal, collection.total) + " owned"}
                  </Text>
                  <ShinyProgressBar
                    progress={collection.total > 0 ? collection.ownedTotal / collection.total : 0}
                    color={b.primary}
                    height={8}
                  />
                </View>
                <View style={styles.collectionFilters}>
                  {(["all", "owned", "locked"] as const).map((filter) => {
                    const selected = collectionFilter === filter;
                    const label = filter === "all" ? "All items" : filter === "owned" ? "Owned" : "Locked";
                    return (
                      <Tappable
                        key={filter}
                        testID={"rewards-filter-" + filter}
                        accessibilityLabel={label + " cosmetics"}
                        accessibilityState={{ selected }}
                        onPress={() => {
                          if (collectionFilter !== filter) {
                            disarmBuy();
                            setCollectionFilter(filter);
                          }
                        }}
                        style={[
                          styles.collectionFilter,
                          {
                            backgroundColor: selected ? b.primary : b.surfaceAlt,
                            borderColor: selected ? b.primary : b.border,
                            borderBottomColor: selected ? b.primaryLip : b.cardLip,
                          },
                        ]}
                        pressedStyle={{ opacity: 0.85 }}>
                        <Text
                          style={[
                            styles.filterLabel,
                            {
                              color: selected ? b.primaryOn : b.ink,
                              fontFamily: BrioFonts.display,
                            },
                          ]}>
                          {label}
                        </Text>
                      </Tappable>
                    );
                  })}
                </View>
              </TactileCard>

              {visibleCosmetics.length === 0 ? (
                <TactileCard padding={18} radius={22}>
                  <EmptyState
                    icon={<AppIcon name="layers" size={22} />}
                    title={collectionFilter === "locked" ? "Collection complete" : "No items in this view"}
                    message={collectionFilter === "locked" ? "You own every item in this collection." : "Choose All items to browse the collection."}
                    testID="rewards-collection-empty"
                  />
                </TactileCard>
              ) : COSMETIC_SLOTS.map((slot) => {
                const allDefs = COSMETIC_DEFINITIONS.filter((definition) => definition.slot === slot);
                const defs = visibleCosmetics.filter((definition) => definition.slot === slot);
                if (defs.length === 0) return null;
                const ownedCount = allDefs.filter((definition) =>
                  isCosmeticOwned(definition, data.cosmeticProgression, data.profileSettings)).length;
                const readout = formatGoalProgress(ownedCount, allDefs.length);
                return (
                  <Section key={slot} title={SLOT_LABELS[slot]} testID={"rewards-slot-" + slot}>
                    <View
                      testID={"rewards-collection-slot-" + slot}
                      accessibilityLabel={SLOT_LABELS[slot] + ", " + readout + " owned"}
                      style={styles.slotProgressWrap}>
                      <Text
                        style={[
                          styles.progressReadout,
                          { color: b.inkSecondary, fontFamily: BrioFonts.mono },
                        ]}>
                        {readout + " owned"}
                      </Text>
                      <ShinyProgressBar
                        progress={allDefs.length > 0 ? ownedCount / allDefs.length : 0}
                        color={b.primary}
                        height={6}
                      />
                    </View>
                    <View style={styles.tileGrid} testID={"rewards-grid-" + slot}>
                      {defs.map((def) => {
                        const owned = isCosmeticOwned(def, data.cosmeticProgression, data.profileSettings);
                        const equipped = data.equippedIds[slot] === def.id;
                        const earned = owned && def.unlock.type !== "default" && def.unlock.type !== "purchase";
                        const armed = armedBuyId === def.id;
                        const state: CollectibleState = equipped ? "equipped" : owned ? "owned" : "locked";
                        const detail = owned
                          ? def.unlock.type === "default"
                            ? "Included"
                            : earned
                              ? "Earned"
                              : "Owned"
                          : unlockHint(def);
                        const canAffordCosmetic = data.balance >= (def.price ?? 0);
                        return (
                          <View
                            key={def.id}
                            testID={"rewards-cosmetic-" + def.id}
                            accessibilityLabel={
                              def.name +
                              ". " +
                              (equipped
                                ? "Equipped"
                                : owned
                                  ? earned
                                    ? "Earned and owned"
                                    : "Owned"
                                  : "Locked. " + unlockHint(def))
                            }
                            style={cellWidth}>
                            <TactileCard
                              padding={10}
                              radius={18}
                              style={styles.tileCell}>
                              <View style={styles.tileWrap}>
                                <CollectibleTile
                                  name={def.name}
                                  slot={slot}
                                  preview={def.preview}
                                  state={state}
                                  detail={detail}
                                  layout={rowCollection ? "row" : "grid"}
                                  identityKey={def.id}
                                />
                              </View>
                              <View style={styles.tileAction}>
                                {owned && !equipped ? (
                                  <TactileButton
                                    compact
                                    label="Equip"
                                    tone="surface"
                                    testID={"cosmetic-equip-" + def.id}
                                    accessibilityLabel={"Equip " + def.name}
                                    onPress={() => void onEquip(def)}
                                  />
                                ) : null}
                                {!owned && def.unlock.type === "purchase" ? (
                                  <TactileButton
                                    compact
                                    label={armed ? "Confirm" : (def.price ?? 0) + " coins"}
                                    tone={armed ? "coral" : canAffordCosmetic ? "amber" : "surface"}
                                    testID={"cosmetic-buy-" + def.id}
                                    accessibilityLabel={
                                      armed
                                        ? "Confirm purchase of " + def.name + " for " + (def.price ?? 0) + " coins"
                                        : "Buy " + def.name + " for " + (def.price ?? 0) + " coins"
                                    }
                                    disabled={!canAffordCosmetic}
                                    onPress={() => onBuyPress(def)}
                                  />
                                ) : null}
                              </View>
                            </TactileCard>
                          </View>
                        );
                      })}
                    </View>
                  </Section>
                );
              })}

              <Section title="Recent rewards" testID="rewards-history">
                <TactileCard padding={16} radius={22}>
                  {data.history.length === 0 ? (
                    <EmptyState
                      icon={<AppIcon name="time" size={20} />}
                      title="No rewards yet"
                      message="Complete a session to earn your first XP and coins."
                      testID="rewards-history-empty"
                    />
                  ) : data.history.map((entry, index) => {
                    const xpEntry = (entry.xp ?? 0) !== 0;
                    const negativeCoins = (entry.coins ?? 0) < 0;
                    const tone = xpEntry ? "xpText" : negativeCoins ? "dangerText" : "currencyText";
                    return (
                      <ReportRow
                        key={entry.id}
                        label={entry.label}
                        hint={entry.detail ? formatHistoryDate(entry.at) + " · " + entry.detail : formatHistoryDate(entry.at)}
                        icon={<AppIcon name={xpEntry ? "star" : "coins"} size={18} tone={tone} />}
                        trailing={<ThemedText type="bodyLarge" themeColor={tone}>{formatHistoryAmount(entry)}</ThemedText>}
                        testID={"rewards-history-" + entry.id.replace(/[^a-zA-Z0-9]+/g, "-")}
                        divider={index < data.history.length - 1}
                      />
                    );
                  })}
                </TactileCard>
              </Section>

              <TactileButton
                compact
                tone="surface"
                label="Done"
                testID="rewards-done"
                accessibilityLabel="Done"
                onPress={goBack}
                style={styles.doneButton}
              />
            </>
          )}
        </View>
      </ScrollView>
    </BrioScreen>
  );
}

function Section({ title, testID, children }: { title: string; testID: string; children: ReactNode }) {
  const b = useBrioTheme();
  return (
    <View style={styles.section} testID={testID}>
      <Text
        accessibilityRole="header"
        style={[
          styles.sectionHeadingText,
          { color: b.ink, fontFamily: BrioFonts.display },
        ]}>
        {title}
      </Text>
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
  scrollContent: {
    paddingTop: 10,
    paddingBottom: 68,
  },
  column: {
    maxWidth: REWARDS_MAX_WIDTH,
    width: "100%",
    alignSelf: "center",
    gap: Spacing.three,
  },
  topNav: {
    flexDirection: "row",
    alignItems: "center",
  },
  backPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderBottomWidth: 2.5,
  },
  backLabel: {
    fontSize: 14,
    fontWeight: "700",
  },
  vaultCard: {
    overflow: "hidden",
  },
  vaultBanner: {
    padding: 20,
    position: "relative",
    overflow: "hidden",
  },
  vaultBackdropImg: {
    ...StyleSheet.absoluteFillObject,
    width: "100%",
    height: "100%",
  },
  vaultBackdropVeil: {
    ...StyleSheet.absoluteFillObject,
  },
  vaultMainRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
  },
  chestOrbWrap: {
    width: 82,
    height: 82,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  chestOrbGlow: {
    position: "absolute",
    width: 78,
    height: 78,
    borderRadius: 39,
  },
  heroEmblem: {
    width: 72,
    height: 72,
    borderRadius: 20,
    borderWidth: 2,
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
    alignItems: "flex-start",
  },
  vaultEyebrowPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  vaultEyebrowText: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.8,
  },
  vaultTitle: {
    fontSize: 29,
    lineHeight: 33,
    fontWeight: "800",
    letterSpacing: -0.6,
  },
  vaultSubtitle: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: "500",
  },
  treasuryFooter: {
    padding: 16,
    borderTopWidth: 1,
    gap: Spacing.two,
  },
  coinCrystal: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderBottomWidth: 2.5,
    flex: 1,
  },
  coinIconOrb: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  coinCaption: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.7,
  },
  balanceReadout: {
    fontSize: 18,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  claimSummaryText: {
    fontSize: 13.5,
    fontWeight: "700",
  },
  noRewardsText: {
    fontSize: 13,
    fontWeight: "500",
  },
  equippedReadout: {
    fontSize: 12.5,
    fontWeight: "500",
  },
  sectionHeadingText: {
    fontSize: 19,
    fontWeight: "800",
    letterSpacing: -0.3,
  },
  compactEmptyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  emptyIconTile: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  itemTitle: {
    fontSize: 15.5,
    fontWeight: "700",
    letterSpacing: -0.15,
  },
  itemCaption: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "500",
  },
  inboxToggleWrap: {
    marginTop: 8,
    alignItems: "flex-start",
  },
  streakStatusBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  streakFlameTile: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  streakCountText: {
    fontSize: 16,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  streakStateText: {
    fontSize: 13,
    fontWeight: "600",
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
  flexText: { flex: 1, minWidth: 0, gap: 2 },
  summaryRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: Spacing.two },
  claimSummary: { flex: 1, gap: Spacing.one },
  stack: { flexDirection: "column", alignItems: "stretch" },
  section: { gap: Spacing.two },
  protectionCard: { gap: Spacing.one },
  itemRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    minHeight: MIN_TOUCH_TARGET,
    paddingVertical: Spacing.two,
  },
  itemHeading: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.oneHalf, flex: 1 },
  itemIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  rewardPills: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.one, marginTop: 4 },
  collectionHeading: { flexDirection: "row", alignItems: "center", gap: 10 },
  collectionIconTile: {
    width: 34,
    height: 34,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  collectionProgress: { gap: 6 },
  slotProgressWrap: { gap: 6 },
  progressReadout: {
    fontSize: 12,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  collectionFilters: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.one },
  collectionFilter: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
    borderRadius: Radii.pill,
    borderWidth: 1,
    borderBottomWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  filterLabel: {
    fontSize: 13.5,
    fontWeight: "700",
  },
  tileGrid: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  tileCell: { gap: Spacing.one },
  // The tile's flex resolves width in this row; its native content owns height.
  tileWrap: { flexDirection: "row" },
  tileAction: { gap: Spacing.one },
  doneButton: { alignSelf: "center", minWidth: 140 },
});
