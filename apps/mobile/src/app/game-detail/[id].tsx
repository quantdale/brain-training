/**
 * Game detail — `/game-detail/[id]` (Living Painted Realm Chapter Page).
 *
 * Wrapped in `<BrioScreen scene="realm" realmArt={world.art}>` so the game's
 * painted Monument Valley biome fills the atmosphere, topped by a full-bleed
 * realm chapter banner (`world.art`), sculpted realm title badge
 * (`world.realmTitle`), gleaming mastery stars, frosted `<TactileCard>` panels
 * for Personal Best / Sessions / Accuracy / Mastery / History, and a bold
 * physical 3D `<TactileButton label="Play Game" />` tinted in `world.accent` /
 * `world.lip` (single-step launch with `skipIntro=1`).
 *
 * Preserves all DB queries, favorite reconciliation, hooks above the
 * unknown-game early return, accessibility contracts, and `game-detail-*`
 * testIDs.
 */

import {
  ArrowLeft,
  ChevronRight,
  Flame,
  Heart,
  Play,
  Star,
  Target,
  TrendingUp,
  Trophy,
} from "lucide-react-native";
import {
  Link,
  router,
  useFocusEffect,
  useLocalSearchParams,
} from "expo-router";
import { memo, useCallback, useLayoutEffect, useRef, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { getBrioWorldByCategory } from "@/brio/artwork";
import { BrioScreen, TactileButton, TactileCard } from "@/brio/components";
import {
  BrioFonts,
  domainKeyForCategory,
  hexAlpha,
  useBrioTheme,
} from "@/brio/theme";
import { MinTouchTarget, MIN_TOUCH_TARGET } from "@/components/a11y";
import { masteryTierLabel } from "@/components/discovery/game-card";
import {
  IdentityMark,
  getGameIdentity,
} from "@/components/discovery/game-identity";
import { DifficultySelector } from "@/components/game-ui";
import { StateCard } from "@/components/shell";
import { formatRelativeDay } from "@/components/shell/format";
import { ThemedText } from "@/components/themed-text";
import {
  AppIcon,
  BackLink,
  Button,
  EmptyState,
  HAIRLINE,
  ProgressRing,
  Tappable,
  useSafeBackAffordance,
} from "@/components/ui";
import { Spacing } from "@/constants/theme";
import { getDb, type AppDatabase } from "@/db";
import { useDbData } from "@/hooks/use-db-data";
import { useTheme } from "@/hooks/use-theme";
import { computeMastery, MASTERY_TIERS, type MasteryInput } from "@/mastery";
import { getGameDefinition, getRetiredGameMetadata } from "@/registry/registry";
import { parseCanonicalGameId } from "@/routing/route-params";
import { isDifficultyLevel, type DifficultyLevel } from "@/sdk";
import { gameHref } from "@/workout/routing";

interface DetailData {
  /** Load-time clock for relative-day formatting (set outside render). */
  nowMs: number;
  favorite: boolean;
  aggregate: {
    count: number;
    avgNormalized: number;
    bestNormalized: number;
    lastCompletedAt: number;
  } | null;
  recent: readonly unknown[];
  /** Campaign 014: mastery evidence for this game (null ⇒ unplayed). */
  masteryInput: MasteryInput | null;
}

function loadDetail(db: AppDatabase, id: string): Promise<DetailData> {
  return (async () => {
    const nowMs = Date.now();
    const [favorite, aggregate, recent, masteryInput] = await Promise.all([
      db.favorites.isFavorite(id),
      db.sessions.getGameAggregate(id, nowMs),
      db.sessions.listByGame(id, 10, nowMs),
      db.sessions.getMasteryInputByGame(id, nowMs),
    ]);
    return { nowMs, favorite, aggregate, recent, masteryInput };
  })();
}

const EMPTY_DETAIL: DetailData = {
  nowMs: 0,
  favorite: false,
  aggregate: null,
  recent: [],
  masteryInput: null,
};

function lookupRetiredGame(gameId: string | null) {
  if (gameId === null || typeof getRetiredGameMetadata !== "function") {
    return undefined;
  }
  return getRetiredGameMetadata(gameId);
}

export default function GameDetailScreen() {
  const theme = useTheme();
  const t = useBrioTheme();
  const { id, difficulty: rawDifficulty } = useLocalSearchParams<{
    id: string;
    difficulty?: string | string[];
  }>();
  const rawDiff = Array.isArray(rawDifficulty) ? rawDifficulty[0] : rawDifficulty;
  const initialDifficulty: DifficultyLevel =
    typeof rawDiff === "string" && isDifficultyLevel(rawDiff) ? rawDiff : "normal";
  // App-owned input envelope (Campaign 053): malformed or oversized ids never
  // reach catalog lookup or persistence and fall through to the unknown-game
  // fallback below.
  const routeGameId = parseCanonicalGameId(id);
  const game =
    routeGameId === null ? undefined : getGameDefinition(routeGameId);

  // Reload persisted data whenever the screen regains focus (e.g. after a
  // played session pops back from the game route).
  const [refreshKey, setRefreshKey] = useState(0);
  useFocusEffect(
    useCallback(() => {
      setRefreshKey((k) => k + 1);
    }, []),
  );

  const { data, loaded, error } = useDbData(
    (db) => loadDetail(db, routeGameId ?? ""),
    [routeGameId, refreshKey],
    EMPTY_DETAIL,
  );
  const [favoriteOverride, setFavoriteOverride] = useState<{ gameId: string; value: boolean } | null>(null);
  const [toggleError, setToggleError] = useState<string | null>(null);
  const [selectedDifficulty, setSelectedDifficulty] = useState<DifficultyLevel>(initialDifficulty);
  const [favoriteIdentity, setFavoriteIdentity] = useState(routeGameId);
  const routeDifficultyKey = `${routeGameId ?? ""}:${initialDifficulty}`;
  const [difficultyIdentity, setDifficultyIdentity] = useState(routeDifficultyKey);
  if (favoriteIdentity !== routeGameId) {
    // Drop old identity state in this render, including A → B → A navigation
    // while A's write is still pending. Its eventual callback is invalidated below.
    setFavoriteIdentity(routeGameId);
    setFavoriteOverride(null);
    setToggleError(null);
  }
  if (difficultyIdentity !== routeDifficultyKey) {
    setDifficultyIdentity(routeDifficultyKey);
    setSelectedDifficulty(initialDifficulty);
  }
  const favoriteGeneration = useRef(0);
  useLayoutEffect(() => () => {
    // Route parameter changes and unmount invalidate deferred mutation callbacks.
    favoriteGeneration.current += 1;
  }, [routeGameId]);
  const [showInformation, setShowInformation] = useState(false);

  const currentFavorite = favoriteOverride?.gameId === routeGameId
    ? favoriteOverride.value
    : (loaded ? data.favorite : false);
  const retryLoad = useCallback(() => setRefreshKey((k) => k + 1), []);

  // Hooks stay above the unknown-game early return so the hook count cannot
  // change across navigations between valid and invalid ids.
  const backAffordance = useSafeBackAffordance('/games', {
    back: 'Back',
    fallback: 'Games',
  });
  const onToggleFavorite = useCallback(async () => {
    if (!game) return;
    const generation = ++favoriteGeneration.current;
    try {
      const db = getDb();
      const next = !currentFavorite;
      setFavoriteOverride({ gameId: game.id, value: next });
      if (next) {
        await db.favorites.setFavorite(game.id);
      } else {
        await db.favorites.removeFavorite(game.id);
      }
      if (generation !== favoriteGeneration.current) return;
      setFavoriteOverride(null);
      setToggleError(null);
      setRefreshKey((k) => k + 1);
    } catch {
      if (generation !== favoriteGeneration.current) return;
      setFavoriteOverride(null);
      setToggleError(game.id);
    }
  }, [currentFavorite, game]);

  if (!game) {
    const retiredGame = lookupRetiredGame(routeGameId);
    if (retiredGame) {
      const successorGame = retiredGame.supersededByGameId
        ? getGameDefinition(retiredGame.supersededByGameId)
        : undefined;
      const retiredWorld = getBrioWorldByCategory(retiredGame.primaryCategory);
      const retiredSwatch =
        t.domains[domainKeyForCategory(retiredGame.primaryCategory)];
      const retiredNote =
        retiredGame.reason ??
        (successorGame
          ? `${retiredGame.name} has been merged into ${successorGame.name}. Your saved history and ratings stay intact.`
          : `${retiredGame.name} has been retired from the library. Your saved history and ratings stay intact.`);

      return (
        <BrioScreen
          scene="realm"
          realmArt={retiredWorld.art}
          veilOpacity={t.dark ? 0.52 : 0.38}>
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}>
            <View style={[styles.column, styles.unknownColumn]}>
              <TactileCard
                padding={22}
                radius={24}
                backgroundColor={t.cardGlassStrong}
                style={styles.retiredCard}
                testID="game-detail-retired">
                <View
                  style={[
                    styles.domainBadge,
                    {
                      backgroundColor: retiredSwatch.soft,
                      borderColor: retiredSwatch.softBorder,
                      alignSelf: "flex-start",
                    },
                  ]}>
                  <View
                    style={[
                      styles.domainDot,
                      { backgroundColor: retiredSwatch.accent },
                    ]}
                  />
                  <Text
                    style={[
                      styles.domainBadgeText,
                      { color: retiredSwatch.softText, fontFamily: BrioFonts.display },
                    ]}>
                    Retired · {retiredGame.primaryCategory}
                  </Text>
                </View>
                <ThemedText type="title" testID="game-detail-title">
                  {retiredGame.name}
                </ThemedText>
                <Text
                  testID="game-detail-retired-note"
                  style={[
                    styles.mechanicCopy,
                    { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                  ]}>
                  {retiredNote}
                </Text>
                <View style={styles.retiredActions}>
                  {successorGame ? (
                    <TactileButton
                      testID="game-detail-retired-successor"
                      label={`Play ${successorGame.name}`}
                      tone="primary"
                      onPress={() => router.push(gameHref(successorGame.id))}
                    />
                  ) : null}
                  <TactileButton
                    testID="game-detail-retired-browse"
                    label="Browse Games"
                    tone={successorGame ? "surface" : "primary"}
                    onPress={() => router.replace("/games")}
                  />
                </View>
              </TactileCard>
              <BackLink
                testID="game-detail-back"
                onPress={backAffordance.onPress}
                label={backAffordance.label}
                accessibilityLabel={backAffordance.accessibilityLabel}
              />
            </View>
          </ScrollView>
        </BrioScreen>
      );
    }
    return (
      <BrioScreen scene="observatory">
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}>
          <View style={[styles.column, styles.unknownColumn]}>
            <ThemedText type="title" testID="game-detail-title">
              Game
            </ThemedText>
            <TactileCard padding={18} radius={22} testID="game-detail-unknown">
              <EmptyState
                icon={<AppIcon name="sparkles" size={36} color={theme.textMuted} />}
                title="Unknown game"
                message="This game is not in your library. It may have been renamed or removed — browse the library to find something to play."
              />
              <View style={styles.unknownAction}>
                <Link href="/games" asChild>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Browse the game library"
                    testID="game-detail-unknown-browse"
                  >
                    <ThemedText type="label" themeColor="accentText" style={MinTouchTarget}>
                      Browse games ›
                    </ThemedText>
                  </Pressable>
                </Link>
              </View>
            </TactileCard>
            <BackLink
              testID="game-detail-back"
              onPress={backAffordance.onPress}
              label={backAffordance.label}
              accessibilityLabel={backAffordance.accessibilityLabel}
            />
          </View>
        </ScrollView>
      </BrioScreen>
    );
  }

  const nowMs = data.nowMs;
  const summary = computeMastery(
    data.masteryInput ?? {
      gameId: game.id,
      sessions: 0,
      bestNormalized: 0,
      avgNormalized: 0,
      hardStrong: 0,
      expertStrong: 0,
      lastCompletedAt: 0,
    },
  );
  const tierName = masteryTierLabel(summary.tier);
  const tierMax = MASTERY_TIERS.length - 1;
  const starSlots = Math.max(1, tierMax);
  const identity = getGameIdentity(game);
  const world = getBrioWorldByCategory(game.primaryCategory);
  const domainSwatch = t.domains[domainKeyForCategory(game.primaryCategory)];
  const unplayed = !data.aggregate && data.recent.length === 0 && (data.masteryInput?.sessions ?? 0) === 0;
  const showPlayedRecords = loaded && !error && !unplayed;
  const hasAggregateStats = showPlayedRecords && data.aggregate !== null;

  const bestLabel = data.aggregate
    ? `${Math.round(data.aggregate.bestNormalized * 100)}%`
    : "—";
  const sessionsLabel = data.aggregate ? String(data.aggregate.count) : "0";
  const accuracyLabel = data.aggregate
    ? `${Math.round(data.aggregate.avgNormalized * 100)}%`
    : "—";

  return (
    <BrioScreen
      scene="realm"
      realmArt={world.art}
      veilOpacity={t.dark ? 0.56 : 0.40}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.scrollContent}>
        <View style={styles.column}>
          {/* Full-Bleed Painted Realm Chapter Banner */}
          <View
            testID="game-detail-mastery"
            style={[
              styles.chapterBanner,
              {
                backgroundColor: t.dark ? world.darkBg : world.pastelBg,
                borderColor: hexAlpha(world.accent, t.dark ? 0.45 : 0.34),
                borderBottomColor: world.lip,
              },
            ]}>
            <Image
              source={world.art}
              style={styles.chapterArt}
              resizeMode="cover"
              accessibilityIgnoresInvertColors
              testID="game-detail-world"
            />
            {/* Soft dark bottom veil for crisp white realm title & star readability */}
            <View style={styles.chapterTopScrim} />
            <View style={styles.chapterBottomScrim} />

            <View style={styles.heroTopBar}>
              <Pressable
                testID="game-detail-back"
                accessibilityRole="button"
                accessibilityLabel={backAffordance.accessibilityLabel}
                onPress={backAffordance.onPress}
                style={({ pressed }) => [
                  styles.floatingOrb,
                  {
                    backgroundColor: pressed
                      ? "rgba(18, 24, 48, 0.86)"
                      : "rgba(16, 22, 46, 0.68)",
                    borderColor: "rgba(255, 255, 255, 0.24)",
                  },
                ]}>
                <ArrowLeft size={18} color="#FFFFFF" strokeWidth={2.4} />
              </Pressable>

              <Pressable
                testID="game-detail-favorite"
                accessibilityRole="button"
                accessibilityLabel={
                  currentFavorite ? "Remove from favorites" : "Add to favorites"
                }
                accessibilityState={{ selected: currentFavorite }}
                disabled={!loaded || favoriteOverride?.gameId === routeGameId}
                onPress={onToggleFavorite}
                style={({ pressed }) => [
                  styles.floatingOrb,
                  {
                    backgroundColor: currentFavorite
                      ? t.coral
                      : pressed
                        ? "rgba(18, 24, 48, 0.86)"
                        : "rgba(16, 22, 46, 0.68)",
                    borderColor: currentFavorite
                      ? "rgba(255, 255, 255, 0.36)"
                      : "rgba(255, 255, 255, 0.24)",
                    opacity:
                      !loaded || favoriteOverride?.gameId === routeGameId
                        ? 0.45
                        : 1,
                  },
                ]}>
                <Heart
                  size={17}
                  color="#FFFFFF"
                  fill={currentFavorite ? "#FFFFFF" : "transparent"}
                  strokeWidth={2.2}
                />
              </Pressable>
            </View>

            <View style={styles.chapterFooter}>
              <View
                style={[
                  styles.realmChapterPill,
                  {
                    backgroundColor: "rgba(12, 18, 40, 0.72)",
                    borderColor: hexAlpha(world.glowHex, 0.55),
                  },
                ]}>
                <View
                  style={[
                    styles.realmGlowDot,
                    { backgroundColor: world.glowHex },
                  ]}
                />
                <Text
                  numberOfLines={1}
                  style={[
                    styles.realmChapterText,
                    { fontFamily: BrioFonts.display },
                  ]}>
                  {world.realmTitle}
                </Text>
              </View>

              <View
                style={[
                  styles.starsPill,
                  {
                    backgroundColor: "rgba(12, 18, 40, 0.72)",
                    borderColor: "rgba(255, 214, 130, 0.38)",
                  },
                ]}
                accessibilityLabel={`Mastery ${summary.rank} of ${starSlots} stars`}>
                {Array.from({ length: starSlots }, (_, i) => {
                  const earned = i < summary.rank;
                  return (
                    <Star
                      key={i}
                      size={13}
                      color={earned ? "#FFD166" : "rgba(255, 255, 255, 0.35)"}
                      fill={earned ? "#FFD166" : "transparent"}
                      strokeWidth={2.2}
                    />
                  );
                })}
              </View>
            </View>
          </View>

          {/* Frosted Identity, Bento Stats, Difficulty & Realm-Tinted 3D Play CTA */}
          <TactileCard
            padding={20}
            radius={24}
            backgroundColor={t.cardGlassStrong}
            style={styles.heroCard}>
            <View style={styles.identityRow} testID="game-detail-identity">
              {game.primaryCategory !== game.name ? (
                <View
                  style={[
                    styles.domainBadge,
                    {
                      backgroundColor: domainSwatch.soft,
                      borderColor: domainSwatch.softBorder,
                    },
                  ]}
                  testID="game-detail-category">
                  <View
                    style={[
                      styles.domainDot,
                      { backgroundColor: domainSwatch.accent },
                    ]}
                  />
                  <Text
                    style={[
                      styles.domainBadgeText,
                      {
                        color: domainSwatch.softText,
                        fontFamily: BrioFonts.display,
                      },
                    ]}>
                    {game.primaryCategory}
                  </Text>
                </View>
              ) : null}

              <View style={styles.verbChip}>
                <IdentityMark
                  family={identity.family}
                  size={17}
                  color={domainSwatch.accent}
                  testID="game-detail-identity-mark"
                />
                <Text
                  testID="game-detail-identity-verb"
                  numberOfLines={1}
                  style={[
                    styles.identityVerbText,
                    { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                  ]}>
                  {identity.verb}
                </Text>
              </View>
            </View>

            <Text
              testID="game-detail-title"
              style={[
                styles.gameTitle,
                { color: t.ink, fontFamily: BrioFonts.display },
              ]}>
              {game.name}
            </Text>

            {identity.interaction ? (
              <Text
                testID="game-detail-mechanic"
                style={[
                  styles.mechanicCopy,
                  { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                ]}>
                {identity.interaction}
              </Text>
            ) : null}

            {/* 3-Tile Personal Best / Sessions / Accuracy Bento Strip */}
            <View
              style={styles.bentoStrip}
              testID={showPlayedRecords ? "game-detail-records" : undefined}>
              <TactileCard
                padding={12}
                radius={16}
                backgroundColor={t.surfaceAlt}
                style={styles.bentoTile}
                testID={hasAggregateStats ? "game-detail-stat-best" : undefined}>
                <View
                  style={[
                    styles.bentoIconWrap,
                    { backgroundColor: t.amberSoft },
                  ]}>
                  <Trophy size={15} color={t.amberText} strokeWidth={2.2} />
                </View>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.bentoValue,
                    { color: t.ink, fontFamily: BrioFonts.mono },
                  ]}>
                  {bestLabel}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.bentoLabel,
                    { color: t.inkMuted, fontFamily: BrioFonts.display },
                  ]}>
                  Personal Best
                </Text>
              </TactileCard>

              <TactileCard
                padding={12}
                radius={16}
                backgroundColor={t.surfaceAlt}
                style={styles.bentoTile}
                testID={hasAggregateStats ? "game-detail-stat-sessions" : undefined}>
                <View
                  style={[
                    styles.bentoIconWrap,
                    { backgroundColor: domainSwatch.soft },
                  ]}>
                  <Flame size={15} color={domainSwatch.softText} strokeWidth={2.2} />
                </View>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.bentoValue,
                    { color: t.ink, fontFamily: BrioFonts.mono },
                  ]}>
                  {sessionsLabel}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.bentoLabel,
                    { color: t.inkMuted, fontFamily: BrioFonts.display },
                  ]}>
                  Sessions
                </Text>
              </TactileCard>

              <TactileCard
                padding={12}
                radius={16}
                backgroundColor={t.surfaceAlt}
                style={styles.bentoTile}
                testID={hasAggregateStats ? "game-detail-stat-average" : undefined}>
                <View
                  style={[
                    styles.bentoIconWrap,
                    { backgroundColor: t.mintSoft },
                  ]}>
                  <Target size={15} color={t.mintText} strokeWidth={2.2} />
                </View>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.bentoValue,
                    { color: t.ink, fontFamily: BrioFonts.mono },
                  ]}>
                  {accuracyLabel}
                </Text>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.bentoLabel,
                    { color: t.inkMuted, fontFamily: BrioFonts.display },
                  ]}>
                  Accuracy
                </Text>
              </TactileCard>
            </View>

            {/* Single-step standalone launch: difficulty chosen once here and
                forwarded via ?difficulty=&skipIntro=1 */}
            <View style={styles.difficultyBlock} testID="game-detail-difficulty">
              <Text
                style={[
                  styles.sectionEyebrow,
                  { color: t.inkMuted, fontFamily: BrioFonts.display },
                ]}>
                DIFFICULTY
              </Text>
              <DifficultySelector
                gameId={game.id}
                selected={selectedDifficulty}
                onSelect={setSelectedDifficulty}
              />
            </View>

            <TactileButton
              label="Play Game"
              tone="custom"
              fillColor={world.accent}
              lipColor={world.lip}
              inkColor="#FFFFFF"
              leftIcon={
                <Play
                  size={18}
                  color="#FFFFFF"
                  fill="#FFFFFF"
                  strokeWidth={2.2}
                />
              }
              testID="game-detail-play"
              onPress={() =>
                router.push(
                  `/game/${encodeURIComponent(game.id)}?difficulty=${encodeURIComponent(selectedDifficulty)}&skipIntro=1`,
                )
              }
              style={styles.playButton}
            />
          </TactileCard>

          {toggleError === routeGameId ? (
            <ThemedText
              type="caption"
              themeColor="dangerText"
              testID="game-detail-fav-error"
              accessibilityLiveRegion="polite"
            >
              Could not update favorites.
            </ThemedText>
          ) : null}

          <View style={styles.belowFoldWrap}>
            {!loaded ? (
              <StateCard
                variant="loading"
                title="Loading…"
                message="Fetching your records for this game."
                testID="game-detail-loading"
              />
            ) : error ? (
              <StateCard
                variant="error"
                title="Couldn't load records"
                message="Your history for this game is unavailable right now."
                testID="game-detail-error"
                action={{ label: "Try again", onPress: retryLoad }}
              />
            ) : unplayed ? (
              <View testID="game-detail-first-play">
                <StateCard
                  variant="empty"
                  title="Make your first run"
                  message="Complete a game to start your records and mastery. Your results stay saved on this device."
                  testID="game-detail-records"
                />
              </View>
            ) : (
              <View style={styles.belowFold}>
                <TactileCard padding={18} radius={22}>
                  <Text
                    style={[
                      styles.sectionEyebrow,
                      styles.sectionHeading,
                      { color: t.inkMuted, fontFamily: BrioFonts.display },
                    ]}>
                    MASTERY
                  </Text>
                  <View style={styles.masteryRow}>
                    <ProgressRing
                      value={tierMax > 0 ? summary.rank / tierMax : 0}
                      size={62}
                      tone="xp"
                      label={`Mastery ${summary.rank} of ${tierMax}, ${tierName}`}
                      testID="game-detail-mastery-ring">
                      <Text
                        style={[
                          styles.ringNumber,
                          { color: t.ink, fontFamily: BrioFonts.mono },
                        ]}>
                        {String(summary.rank)}
                      </Text>
                    </ProgressRing>
                    <View style={styles.masteryTexts}>
                      <View style={styles.masteryTitleRow}>
                        <Text
                          style={[
                            styles.masteryTitle,
                            { color: t.ink, fontFamily: BrioFonts.display },
                          ]}>
                          {tierName}
                        </Text>
                        <View style={styles.masteryInlineStars}>
                          {Array.from({ length: starSlots }, (_, i) => {
                            const earned = i < summary.rank;
                            return (
                              <Star
                                key={i}
                                size={13}
                                color={earned ? t.amber : t.track}
                                fill={earned ? t.amber : "transparent"}
                                strokeWidth={2.1}
                              />
                            );
                          })}
                        </View>
                      </View>
                      <Text
                        style={[
                          styles.masteryHint,
                          { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                        ]}>
                        {summary.nextMilestone ?? "Mastered — the top tier."}
                      </Text>
                    </View>
                  </View>
                </TactileCard>

                {data.aggregate ? (
                  <TactileCard
                    padding={16}
                    radius={20}
                    testID="game-detail-stats-link"
                    accessibilityLabel="View detailed trends for this game"
                    onPress={() => router.push(`/progress-game?gameId=${game.id}`)}
                    style={styles.trendsLinkCard}>
                    <View
                      style={[
                        styles.trendsIconWrap,
                        { backgroundColor: domainSwatch.soft },
                      ]}>
                      <TrendingUp size={18} color={domainSwatch.softText} strokeWidth={2.4} />
                    </View>
                    <View style={styles.trendsCopy}>
                      <Text
                        style={[
                          styles.trendsTitle,
                          { color: t.ink, fontFamily: BrioFonts.display },
                        ]}>
                        View detailed trends
                      </Text>
                      <Text
                        style={[
                          styles.trendsHint,
                          { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                        ]}>
                        Last played {formatRelativeDay(data.aggregate.lastCompletedAt, nowMs)}
                      </Text>
                    </View>
                    <ChevronRight size={19} color={t.inkMuted} strokeWidth={2.4} />
                  </TactileCard>
                ) : null}

                <TactileCard padding={18} radius={22} testID="game-detail-recent">
                  <Text
                    style={[
                      styles.sectionEyebrow,
                      styles.sectionHeading,
                      { color: t.inkMuted, fontFamily: BrioFonts.display },
                    ]}>
                    RECENT SESSIONS
                  </Text>
                  {data.recent.length > 0 ? (
                    data.recent.map((session, index) => (
                      <SessionRow
                        key={(session as { id: string }).id}
                        session={session}
                        nowMs={nowMs}
                        divider={index < data.recent.length - 1}
                      />
                    ))
                  ) : (
                    <Text
                      style={[
                        styles.emptyNote,
                        { color: t.inkSecondary, fontFamily: BrioFonts.sans },
                      ]}>
                      Nothing here yet.
                    </Text>
                  )}
                </TactileCard>
              </View>
            )}
          </View>

          <View style={styles.infoFooter}>
            <Button
              testID="game-detail-information-toggle"
              label={showInformation ? "Hide game information" : "Game information"}
              variant="ghost"
              size="sm"
              fullWidth={false}
              accessibilityState={{ expanded: showInformation }}
              onPress={() => setShowInformation((value) => !value)}
            />
            {showInformation ? (
              <View
                style={[
                  styles.versionsPill,
                  {
                    backgroundColor: t.cardGlass,
                    borderColor: t.border,
                  },
                ]}>
                <Text
                  testID="game-detail-versions"
                  style={[
                    styles.versionsText,
                    { color: t.inkSecondary, fontFamily: BrioFonts.mono },
                  ]}>
                  game v{game.gameVersion} · sdk {game.sdkVersion}
                  {game.generatorVersion
                    ? ` · generator v${game.generatorVersion}`
                    : " · curated content"}
                </Text>
              </View>
            ) : null}
          </View>
        </View>
      </ScrollView>
    </BrioScreen>
  );
}

/** One clean tactile list row with tabular numeral right value. */
function FactRow({
  label,
  value,
  hint,
  onPress,
  testID,
  accessibilityLabel,
  divider = true,
}: {
  label: string;
  value?: string;
  hint?: string;
  onPress?: () => void;
  testID?: string;
  accessibilityLabel?: string;
  divider?: boolean;
}) {
  const t = useBrioTheme();
  const rowStyle = [
    styles.factRow,
    divider ? { borderBottomWidth: HAIRLINE, borderBottomColor: t.border } : null,
  ];
  const content = (
    <>
      <View style={styles.factLabels}>
        <Text
          style={[
            styles.factLabel,
            { color: t.ink, fontFamily: BrioFonts.sans },
          ]}>
          {label}
        </Text>
        {hint ? (
          <Text
            numberOfLines={2}
            style={[
              styles.factHint,
              { color: t.inkMuted, fontFamily: BrioFonts.sans },
            ]}>
            {hint}
          </Text>
        ) : null}
      </View>
      {value !== undefined ? (
        <Text
          numberOfLines={1}
          style={[
            styles.factValue,
            { color: t.ink, fontFamily: BrioFonts.mono },
          ]}>
          {value}
        </Text>
      ) : null}
      {onPress ? (
        <ChevronRight size={17} color={t.inkMuted} strokeWidth={2.4} />
      ) : null}
    </>
  );
  if (onPress) {
    return (
      <Tappable
        testID={testID}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        style={rowStyle}
        pressedStyle={{ backgroundColor: t.surfaceAlt }}>
        {content}
      </Tappable>
    );
  }
  return (
    <View testID={testID} style={rowStyle}>
      {content}
    </View>
  );
}

const SessionRow = memo(function SessionRow({
  session,
  nowMs,
  divider,
}: {
  session: unknown;
  nowMs: number;
  divider: boolean;
}) {
  const s = session as {
    id: string;
    normalizedResult: number;
    xp: number;
    completedAt: number;
    difficulty?: { level?: string } | null;
  };
  const day = formatRelativeDay(s.completedAt, nowMs);
  const percent = Math.round(s.normalizedResult * 100);
  return (
    <FactRow
      testID={`game-detail-session-${s.id}`}
      label={`${day} · ${s.difficulty?.level ?? "?"}`}
      value={`${percent}% · +${s.xp} XP`}
      onPress={() => router.push(`/results?id=${s.id}`)}
      accessibilityLabel={`Open result from ${day}, ${percent} percent`}
      divider={divider}
    />
  );
});

const styles = StyleSheet.create({
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 64,
  },
  column: {
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
    gap: 16,
  },
  unknownColumn: {
    gap: 16,
  },
  chapterBanner: {
    height: 232,
    borderRadius: 26,
    borderWidth: 1,
    borderBottomWidth: 3,
    padding: 14,
    justifyContent: "space-between",
    overflow: "hidden",
    position: "relative",
  },
  chapterArt: {
    ...StyleSheet.absoluteFill,
    width: "100%",
    height: "100%",
  },
  chapterTopScrim: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 74,
    backgroundColor: "rgba(10, 14, 34, 0.24)",
  },
  chapterBottomScrim: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 82,
    backgroundColor: "rgba(10, 14, 34, 0.42)",
  },
  heroTopBar: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    zIndex: 4,
  },
  floatingOrb: {
    width: MIN_TOUCH_TARGET,
    height: MIN_TOUCH_TARGET,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  chapterFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
    zIndex: 4,
  },
  realmChapterPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  realmGlowDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  realmChapterText: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
  starsPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  heroCard: {
    gap: 14,
  },
  identityRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 10,
  },
  domainBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 11,
    paddingVertical: 4,
  },
  domainDot: {
    width: 7,
    height: 7,
    borderRadius: 999,
  },
  domainBadgeText: {
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
  verbChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexShrink: 1,
  },
  identityVerbText: {
    fontSize: 13,
    fontWeight: "600",
    letterSpacing: 0.1,
  },
  gameTitle: {
    fontSize: 31,
    lineHeight: 36,
    fontWeight: "800",
    letterSpacing: -0.8,
  },
  mechanicCopy: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: "400",
  },
  bentoStrip: {
    flexDirection: "row",
    gap: 10,
    marginTop: 2,
  },
  bentoTile: {
    flex: 1,
    alignItems: "center",
    gap: 6,
  },
  bentoIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  bentoValue: {
    fontSize: 19,
    fontWeight: "800",
    letterSpacing: -0.4,
    fontVariant: ["tabular-nums"],
  },
  bentoLabel: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.1,
    textAlign: "center",
  },
  difficultyBlock: {
    gap: 9,
    paddingTop: 2,
  },
  sectionEyebrow: {
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.9,
  },
  playButton: {
    marginTop: 4,
  },
  belowFoldWrap: {
    marginTop: 2,
  },
  belowFold: {
    gap: 16,
  },
  sectionHeading: {
    marginBottom: 8,
  },
  trendsLinkCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  trendsIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  trendsCopy: {
    flex: 1,
    gap: 2,
  },
  trendsTitle: {
    fontSize: 15,
    fontWeight: "800",
    letterSpacing: -0.2,
  },
  trendsHint: {
    fontSize: 12.5,
    fontWeight: "400",
  },
  factRow: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 11,
  },
  factLabels: {
    flex: 1,
    gap: 2,
  },
  factLabel: {
    fontSize: 14.5,
    fontWeight: "600",
  },
  factHint: {
    fontSize: 12,
    fontWeight: "400",
  },
  factValue: {
    flexShrink: 0,
    fontSize: 14,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  masteryRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    paddingVertical: 4,
  },
  ringNumber: {
    fontSize: 18,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  masteryTexts: {
    flex: 1,
    flexShrink: 1,
    gap: 4,
  },
  masteryTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  masteryTitle: {
    fontSize: 17,
    fontWeight: "800",
    letterSpacing: -0.2,
  },
  masteryInlineStars: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  masteryHint: {
    fontSize: 13,
    lineHeight: 19,
    fontWeight: "400",
  },
  emptyNote: {
    fontSize: 14,
    lineHeight: 20,
  },
  infoFooter: {
    marginTop: 4,
    alignItems: "flex-start",
    gap: 8,
  },
  versionsPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
  },
  versionsText: {
    fontSize: 11.5,
    fontWeight: "400",
  },
  unknownAction: {
    alignItems: "center",
    paddingBottom: Spacing.two,
  },
  retiredCard: {
    gap: Spacing.three,
  },
  retiredActions: {
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
});
