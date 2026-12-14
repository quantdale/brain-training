/**
 * Game detail — `/game-detail/[id]` (PRISM Opal-style Showcase).
 *
 * Pure obsidian top hero vitrine floating the domain's 3D optical glass
 * sculpture with radial AuraHalo, clean floating back arrow & favorite heart
 * orbs, monumental Instrument Serif title, crisp 1-line mechanic description,
 * sleek DifficultySelector, and LuminousButton ("Begin Session" -> single-step
 * launch with `skipIntro=1`). Below the fold: airy, quiet hairline rows for
 * Mastery, Records, and Recent Sessions.
 *
 * Preserves all DB queries, favorite reconciliation, hooks above the
 * unknown-game early return, accessibility contracts, and `game-detail-*`
 * testIDs.
 */

import { ArrowLeft, ArrowRight, Heart } from "lucide-react-native";
import {
  Link,
  router,
  useFocusEffect,
  useLocalSearchParams,
} from "expo-router";
import { memo, useCallback, useLayoutEffect, useRef, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { MinTouchTarget, MIN_TOUCH_TARGET } from "@/components/a11y";
import {
  masteryTierLabel,
  useDomainHue,
} from "@/components/discovery/game-card";
import {
  IdentityMark,
  getGameIdentity,
} from "@/components/discovery/game-identity";
import { DifficultySelector } from "@/components/game-ui";
import { ScreenShell } from "@/components/screen-shell";
import { StateCard } from "@/components/shell";
import { formatRelativeDay } from "@/components/shell/format";
import { ThemedText } from "@/components/themed-text";
import {
  AppIcon,
  BackLink,
  Button,
  Card,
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
import { getPrismWorldByCategory } from "@/prism/artwork";
import { AuraHalo, LevitatingFloat } from "@/prism/juice";
import { LuminousButton, PrismRule, QuietLabel, SerifHeading } from "@/prism/primitives";
import { PrismFonts, hexAlpha, usePrismTheme } from "@/prism/theme";
import { getGameDefinition } from "@/registry/registry";
import { parseCanonicalGameId } from "@/routing/route-params";
import { isDifficultyLevel, type DifficultyLevel } from "@/sdk";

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

export default function GameDetailScreen() {
  const theme = useTheme();
  const p = usePrismTheme();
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
  const hue = useDomainHue(game?.primaryCategory ?? "");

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
    return (
      <ScreenShell>
        <ThemedText type="title" testID="game-detail-title">
          Game
        </ThemedText>
        <Card variant="outlined" testID="game-detail-unknown">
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
        </Card>
        <BackLink
          testID="game-detail-back"
          onPress={backAffordance.onPress}
          label={backAffordance.label}
          accessibilityLabel={backAffordance.accessibilityLabel}
        />
      </ScreenShell>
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
  const identity = getGameIdentity(game);
  const world = getPrismWorldByCategory(game.primaryCategory);
  const unplayed = !data.aggregate && data.recent.length === 0 && (data.masteryInput?.sessions ?? 0) === 0;

  return (
    <SafeAreaView edges={["top", "left", "right"]} style={{ flex: 1, backgroundColor: p.canvas }}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.scrollContent}>
        <View style={styles.column}>
          {/* PRISM Opal-style Obsidian Hero Vitrine */}
          <View
            testID="game-detail-mastery"
            style={[
              styles.heroVitrine,
              {
                backgroundColor: "#000000",
                borderColor: p.dark ? "transparent" : "rgba(12, 13, 17, 0.08)",
                borderWidth: p.dark ? 0 : 1,
              },
            ]}>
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
                      ? "rgba(255, 255, 255, 0.16)"
                      : "rgba(255, 255, 255, 0.08)",
                    borderColor: "rgba(255, 255, 255, 0.14)",
                  },
                ]}>
                <ArrowLeft size={18} color="#F7F8FA" strokeWidth={2.2} />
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
                      ? hexAlpha(p.coral, 0.92)
                      : pressed
                        ? "rgba(255, 255, 255, 0.16)"
                        : "rgba(255, 255, 255, 0.08)",
                    borderColor: currentFavorite
                      ? p.coral
                      : "rgba(255, 255, 255, 0.14)",
                    opacity:
                      !loaded || favoriteOverride?.gameId === routeGameId
                        ? 0.45
                        : 1,
                  },
                ]}>
                <Heart
                  size={18}
                  color="#FFFFFF"
                  fill={currentFavorite ? "#FFFFFF" : "transparent"}
                  strokeWidth={2.1}
                />
              </Pressable>
            </View>

            <View style={styles.sculptureStage}>
              <AuraHalo
                color={world.glow}
                secondaryColor={world.secondaryGlow}
                size={270}
                intensity={0.44}
                style={StyleSheet.absoluteFill}
              />
              <LevitatingFloat amplitude={6} duration={3600}>
                <Image
                  source={world.artwork}
                  style={styles.sculptureImage}
                  resizeMode="contain"
                  accessibilityIgnoresInvertColors
                  testID="game-detail-world"
                />
              </LevitatingFloat>
            </View>
          </View>

          {/* Editorial Title, Mechanic, Difficulty & Luminous Launch CTA */}
          <View style={styles.editorialBody}>
            <View style={styles.identityRow} testID="game-detail-identity">
              <IdentityMark
                family={identity.family}
                size={20}
                color={world.glow ?? hue?.softText ?? p.ink}
                testID="game-detail-identity-mark"
              />
              <Text
                testID="game-detail-identity-verb"
                style={[
                  styles.identityVerbText,
                  { color: p.inkSecondary, fontFamily: PrismFonts.sans },
                ]}>
                {identity.verb}
              </Text>
              {game.primaryCategory !== game.name ? (
                <View
                  style={[
                    styles.domainPill,
                    {
                      backgroundColor: p.dark
                        ? hexAlpha(world.glow, 0.14)
                        : hexAlpha(world.secondaryGlow, 0.12),
                    },
                  ]}
                  testID="game-detail-category">
                  <Text
                    style={[
                      styles.domainPillText,
                      {
                        color: p.dark ? world.glow : world.secondaryGlow,
                        fontFamily: PrismFonts.sans,
                      },
                    ]}>
                    {game.primaryCategory}
                  </Text>
                </View>
              ) : null}
            </View>

            <SerifHeading size={36} color={p.ink}>
              <Text testID="game-detail-title">{game.name}</Text>
            </SerifHeading>

            {identity.interaction ? (
              <Text
                testID="game-detail-mechanic"
                style={[
                  styles.mechanicCopy,
                  { color: p.inkSecondary, fontFamily: PrismFonts.sans },
                ]}>
                {identity.interaction}
              </Text>
            ) : null}

            {/* Single-step standalone launch: difficulty chosen once here and
                forwarded via ?difficulty=&skipIntro=1 */}
            <View style={styles.difficultyBlock} testID="game-detail-difficulty">
              <QuietLabel color={p.inkMuted} size={11}>
                Difficulty
              </QuietLabel>
              <DifficultySelector
                gameId={game.id}
                selected={selectedDifficulty}
                onSelect={setSelectedDifficulty}
              />
            </View>

            <LuminousButton
              label="Begin Session"
              variant="luminous"
              trailing={<ArrowRight size={18} color={p.ctaInk} strokeWidth={2.2} />}
              testID="game-detail-play"
              onPress={() =>
                router.push(
                  `/game/${encodeURIComponent(game.id)}?difficulty=${encodeURIComponent(selectedDifficulty)}&skipIntro=1`,
                )
              }
              style={styles.playButton}
            />
          </View>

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

          <PrismRule vertical={24} />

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
              <QuietSection title="Mastery">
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
                        { color: p.ink, fontFamily: PrismFonts.mono },
                      ]}>
                      {String(summary.rank)}
                    </Text>
                  </ProgressRing>
                  <View style={styles.masteryTexts}>
                    <Text
                      style={[
                        styles.masteryTitle,
                        { color: p.ink, fontFamily: PrismFonts.sans },
                      ]}>
                      {tierName}
                    </Text>
                    <Text
                      style={[
                        styles.masteryHint,
                        { color: p.inkSecondary, fontFamily: PrismFonts.sans },
                      ]}>
                      {summary.nextMilestone ?? "Mastered — the top tier."}
                    </Text>
                  </View>
                </View>
              </QuietSection>

              <QuietSection title="Records" testID="game-detail-records">
                {data.aggregate ? (
                  <>
                    <FactRow
                      label="Sessions"
                      value={String(data.aggregate.count)}
                      hint={`Last played ${formatRelativeDay(data.aggregate.lastCompletedAt, nowMs)}`}
                      testID="game-detail-stat-sessions"
                    />
                    <FactRow
                      label="Best"
                      value={`${Math.round(data.aggregate.bestNormalized * 100)}%`}
                      testID="game-detail-stat-best"
                    />
                    <FactRow
                      label="Average"
                      value={`${Math.round(data.aggregate.avgNormalized * 100)}%`}
                      testID="game-detail-stat-average"
                    />
                    <FactRow
                      label="View detailed trends"
                      testID="game-detail-stats-link"
                      accessibilityLabel="View detailed trends for this game"
                      onPress={() => router.push(`/progress-game?gameId=${game.id}`)}
                      divider={false}
                    />
                  </>
                ) : (
                  <Text
                    style={[
                      styles.emptyNote,
                      { color: p.inkSecondary, fontFamily: PrismFonts.sans },
                    ]}>
                    No sessions yet — play once to see records.
                  </Text>
                )}
              </QuietSection>

              <QuietSection title="Recent sessions" testID="game-detail-recent">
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
                      { color: p.inkSecondary, fontFamily: PrismFonts.sans },
                    ]}>
                    Nothing here yet.
                  </Text>
                )}
              </QuietSection>
            </View>
          )}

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
              <ThemedText
                type="caption"
                themeColor="textSecondary"
                testID="game-detail-versions"
              >
                game v{game.gameVersion} · sdk {game.sdkVersion}
                {game.generatorVersion
                  ? ` · generator v${game.generatorVersion}`
                  : " · curated content"}
              </ThemedText>
            ) : null}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

/** Airy, quiet secondary section with clean sans caption and hairline rows. */
function QuietSection({
  title,
  testID,
  children,
}: {
  title: string;
  testID?: string;
  children: React.ReactNode;
}) {
  const p = usePrismTheme();
  return (
    <View testID={testID} style={styles.sectionBlock}>
      <QuietLabel color={p.inkMuted} size={11} style={styles.sectionHeading}>
        {title}
      </QuietLabel>
      <View>{children}</View>
    </View>
  );
}

/** One quiet hairline row with tabular numeral right value. */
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
  const p = usePrismTheme();
  const rowStyle = [
    styles.factRow,
    divider ? { borderBottomWidth: HAIRLINE, borderBottomColor: p.hairline } : null,
  ];
  const content = (
    <>
      <View style={styles.factLabels}>
        <Text
          style={[
            styles.factLabel,
            { color: p.ink, fontFamily: PrismFonts.sans },
          ]}>
          {label}
        </Text>
        {hint ? (
          <Text
            numberOfLines={2}
            style={[
              styles.factHint,
              { color: p.inkMuted, fontFamily: PrismFonts.sans },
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
            { color: p.ink, fontFamily: PrismFonts.mono },
          ]}>
          {value}
        </Text>
      ) : null}
      {onPress ? (
        <Text
          aria-hidden
          style={[
            styles.factChevron,
            { color: p.inkMuted },
          ]}>
          ›
        </Text>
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
        pressedStyle={{ backgroundColor: p.surfaceRaised }}>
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
  },
  heroVitrine: {
    borderRadius: 34,
    paddingTop: 16,
    paddingHorizontal: 16,
    paddingBottom: 20,
    alignItems: "center",
    overflow: "hidden",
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
    borderRadius: 999,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  sculptureStage: {
    width: 224,
    height: 224,
    alignItems: "center",
    justifyContent: "center",
    marginTop: -6,
  },
  sculptureImage: {
    width: 200,
    height: 200,
  },
  editorialBody: {
    paddingTop: 22,
    gap: 14,
  },
  identityRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 10,
  },
  identityVerbText: {
    flex: 1,
    fontSize: 13,
    fontWeight: "600",
    letterSpacing: 0.1,
  },
  domainPill: {
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 4,
  },
  domainPillText: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.3,
  },
  mechanicCopy: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: "400",
  },
  difficultyBlock: {
    gap: 10,
    paddingTop: 4,
  },
  playButton: {
    marginTop: 6,
  },
  belowFold: {
    gap: 28,
  },
  sectionBlock: {
    gap: 8,
  },
  sectionHeading: {
    marginBottom: 4,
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
    fontSize: 15,
    fontWeight: "500",
  },
  factHint: {
    fontSize: 12,
    fontWeight: "500",
  },
  factValue: {
    flexShrink: 0,
    fontSize: 14,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  factChevron: {
    fontSize: 20,
    lineHeight: 20,
    marginLeft: 2,
  },
  masteryRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    paddingVertical: 6,
  },
  ringNumber: {
    fontSize: 18,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  masteryTexts: {
    flex: 1,
    flexShrink: 1,
    gap: 4,
  },
  masteryTitle: {
    fontSize: 17,
    fontWeight: "700",
    letterSpacing: -0.2,
  },
  masteryHint: {
    fontSize: 13,
    lineHeight: 19,
  },
  emptyNote: {
    fontSize: 14,
    lineHeight: 20,
  },
  infoFooter: {
    marginTop: 28,
    alignItems: "flex-start",
    gap: 8,
  },
  unknownAction: {
    alignItems: "center",
    paddingBottom: Spacing.two,
  },
});
