/**
 * Campaign 032 Game Detail contract.
 *
 * These tests deliberately render the real Game Detail route through
 * expo-router's in-memory router and provide only the existing database
 * facade seam. The identity assertions are the integration contract for the
 * Campaign 032 identity implementation:
 * `game-detail-identity`, `game-detail-identity-verb`, and
 * `game-detail-mechanic`.
 */

import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { act, fireEvent, renderRouter, screen } from "expo-router/testing-library";
import { userEvent } from '@testing-library/react-native';
import { Stack, router } from 'expo-router';
import { StyleSheet, Text } from "react-native";

import GameDetailScreen from "@/app/game-detail/[id]";
import { getBrioWorldByCategory } from "@/brio/artwork";
import { hexAlpha } from "@/brio/theme";
import { MIN_TOUCH_TARGET } from "@/components/a11y";
import type {
  AppDatabase,
  GameAggregate,
  GameSessionRecord,
} from "@/db";
import { type MasteryInput } from "@/mastery";
import { registerGameDefinitions } from "@/registry/registry";
import { registry } from "@/registry/registry.generated";
import type { GameDefinition } from "@/sdk";

const mockDbState: { db: AppDatabase | null } = { db: null };

jest.mock("@/db", () => {
  const actual = jest.requireActual("@/db") as Record<string, unknown>;
  return {
    ...actual,
    getDb: () => mockDbState.db,
    initDatabase: jest.fn(async () => undefined),
  };
});

const MEMORY_GAME = registry.find(
  (game) => game.id === "memory-grid-recall",
) as GameDefinition;

const NOW = 1_700_000_000_000;

function makeMasteryInput(overrides: Partial<MasteryInput> = {}): MasteryInput {
  return {
    gameId: MEMORY_GAME.id,
    sessions: 0,
    bestNormalized: 0,
    avgNormalized: 0,
    hardStrong: 0,
    expertStrong: 0,
    lastCompletedAt: 0,
    ...overrides,
  };
}

function makeSession(overrides: Partial<GameSessionRecord> = {}): GameSessionRecord {
  return {
    id: "session-1",
    gameId: MEMORY_GAME.id,
    gameVersion: 1_000_000,
    generatorVersion: 1_000_000,
    scoringVersion: 1_000_000,
    seed: 42,
    difficulty: { level: "normal" },
    rawResult: {},
    normalizedResult: 0.84,
    xp: 48,
    startedAt: NOW - 90_000,
    completedAt: NOW - 30_000,
    durationMs: 60_000,
    ...overrides,
  };
}

function makeFakeDb(overrides: {
  favorite?: boolean;
  aggregate?: GameAggregate | null;
  recent?: GameSessionRecord[];
  masteryInput?: MasteryInput | null;
} = {}): AppDatabase {
  const aggregate = overrides.aggregate ?? null;
  const recent = overrides.recent ?? [];
  const masteryInput = overrides.masteryInput ?? makeMasteryInput();

  return {
    sessions: {
      getGameAggregate: async () => aggregate,
      listByGame: async () => recent,
      getMasteryInputByGame: async () => masteryInput,
    },
    favorites: {
      isFavorite: async () => overrides.favorite ?? false,
      setFavorite: async () => undefined,
      removeFavorite: async () => undefined,
    },
  } as unknown as AppDatabase;
}

async function renderDetail(id: string) {
  const result = renderRouter(
    { "game-detail/[id]": GameDetailScreen },
    { initialUrl: `/game-detail/${id}` },
  );
  await result;
  // renderRouter installs fake timers internally; switch back before using
  // async Testing Library queries, matching the neighboring route tests.
  jest.useRealTimers();
  await act(async () => {});
  return result;
}

function collectTestIds(node: unknown, ids: string[] = []): string[] {
  if (Array.isArray(node)) {
    for (const child of node) collectTestIds(child, ids);
    return ids;
  }
  if (node === null || typeof node !== "object") return ids;

  const candidate = node as {
    props?: { testID?: unknown };
    children?: unknown;
  };
  if (typeof candidate.props?.testID === "string") {
    ids.push(candidate.props.testID);
  }
  collectTestIds(candidate.children, ids);
  return ids;
}

function expectBefore(ids: string[], before: string, after: string): void {
  const beforeIndex = ids.indexOf(before);
  const afterIndex = ids.indexOf(after);
  expect(beforeIndex).toBeGreaterThanOrEqual(0);
  expect(afterIndex).toBeGreaterThanOrEqual(0);
  expect(beforeIndex).toBeLessThan(afterIndex);
}

describe('Game Detail favorite reconciliation in a retained Stack', () => {
  const OTHER_GAME = registry.find((game) => game.id !== MEMORY_GAME.id)!;
  let canonical: Map<string, boolean>;
  let finishWrite: (() => void) | undefined;

  beforeEach(() => {
    registerGameDefinitions([MEMORY_GAME, OTHER_GAME]);
    canonical = new Map();
    finishWrite = undefined;
    const db = makeFakeDb();
    db.favorites.isFavorite = async (id) => canonical.get(id) ?? false;
    db.favorites.setFavorite = async (id) => { canonical.set(id, true); };
    mockDbState.db = db;
  });

  async function open() {
    await renderRouter({
      _layout: () => <Stack screenOptions={{ headerShown: false, animation: 'none' }} />,
      'game-detail/[id]': GameDetailScreen,
      about: () => <Text>About</Text>,
    }, { initialUrl: `/game-detail/${MEMORY_GAME.id}` });
    jest.useRealTimers();
    await act(async () => {});
  }

  it('retires the optimistic favorite before a retained-route authoritative reload', async () => {
    await open();
    await fireEvent.press(screen.getByTestId('game-detail-favorite'));
    expect(screen.getByTestId('game-detail-favorite')).toBeSelected();
    await act(async () => { router.push('/about'); });
    canonical.set(MEMORY_GAME.id, false); // canonical restore while the detail stays mounted
    await act(async () => { router.back(); });
    expect(screen.getByTestId('game-detail-favorite')).not.toBeSelected();
  });

  it.each(['success', 'failure'] as const)('ignores deferred old-game %s after same-instance parameter change', async (outcome) => {
    let failWrite!: (error: Error) => void;
    mockDbState.db!.favorites.setFavorite = () => new Promise<void>((resolve, reject) => {
      finishWrite = resolve;
      failWrite = reject;
    });
    await open();
    await userEvent.press(screen.getByTestId('game-detail-favorite'));
    expect(finishWrite).toBeDefined();
    await act(async () => { router.setParams({ id: OTHER_GAME.id }); });
    expect(screen.getByTestId('game-detail-title')).toHaveTextContent(OTHER_GAME.name);
    expect(screen.getByTestId('game-detail-favorite')).not.toBeSelected();
    await act(async () => {
      if (outcome === 'success') finishWrite?.();
      else failWrite(new Error('old-game write failed'));
    });
    expect(screen.getByTestId('game-detail-favorite')).not.toBeSelected();
    expect(screen.queryByTestId('game-detail-fav-error')).toBeNull();
    await act(async () => { router.setParams({ id: MEMORY_GAME.id }); });
    expect(screen.getByTestId('game-detail-favorite')).not.toBeSelected();
    expect(screen.getByTestId('game-detail-favorite')).toBeEnabled();
    expect(screen.queryByTestId('game-detail-fav-error')).toBeNull();
  });

  it('does not resurrect an abandoned optimistic override on A → B → A while A is pending', async () => {
    mockDbState.db!.favorites.setFavorite = () => new Promise<void>((resolve) => { finishWrite = resolve; });
    await open();
    await userEvent.press(screen.getByTestId('game-detail-favorite'));
    await act(async () => { router.setParams({ id: OTHER_GAME.id }); });
    await act(async () => { router.setParams({ id: MEMORY_GAME.id }); });
    expect(screen.getByTestId('game-detail-favorite')).not.toBeSelected();
    expect(screen.getByTestId('game-detail-favorite')).toBeEnabled();
    await act(async () => { finishWrite?.(); });
    expect(screen.getByTestId('game-detail-favorite')).not.toBeSelected();
    expect(screen.getByTestId('game-detail-favorite')).toBeEnabled();
  });
});

describe("Game Detail — Campaign 032 identity-first contract", () => {
  beforeEach(() => {
    registerGameDefinitions([MEMORY_GAME]);
    mockDbState.db = null;
  });

  it("puts identity, mechanic, mastery context, and Play before history", async () => {
    mockDbState.db = makeFakeDb({
      masteryInput: makeMasteryInput({ sessions: 2, bestNormalized: 0.78 }),
    });

    await renderDetail(MEMORY_GAME.id);

    expect(screen.getByTestId("game-detail-identity")).toBeOnTheScreen();
    expect(screen.getByTestId("game-detail-identity-verb")).toBeOnTheScreen();
    expect(screen.getByTestId("game-detail-mechanic")).toHaveTextContent(
      /pattern|memory|recall|cell/i,
    );
    expect(screen.getByTestId("game-detail-title")).toHaveTextContent(
      MEMORY_GAME.name,
    );
    expect(screen.getByTestId("game-detail-mastery-ring")).toBeOnTheScreen();
    expect(screen.getByTestId("game-detail-play")).toHaveTextContent("Play Game");
    expect(screen.getByTestId("game-detail-records")).toBeOnTheScreen();
    expect(screen.getByTestId("game-detail-recent")).toBeOnTheScreen();

    const ids = collectTestIds(screen.toJSON());
    expectBefore(ids, "game-detail-identity", "game-detail-play");
    expectBefore(ids, "game-detail-mechanic", "game-detail-play");
    expectBefore(ids, "game-detail-records", "game-detail-play");
    expectBefore(ids, "game-detail-play", "game-detail-mastery-ring");
    expectBefore(ids, "game-detail-play", "game-detail-recent");
  }, 30_000);

  it("hosts the introduction in a painted realm chapter banner with domain identity", async () => {
    mockDbState.db = makeFakeDb();

    await renderDetail(MEMORY_GAME.id);

    const world = getBrioWorldByCategory(MEMORY_GAME.primaryCategory);
    const heroStyle = StyleSheet.flatten(
      screen.getByTestId("game-detail-mastery").props.style,
    );
    expect([world.pastelBg, world.darkBg]).toContain(heroStyle.backgroundColor);
    expect([
      hexAlpha(world.accent, 0.34),
      hexAlpha(world.accent, 0.45),
    ]).toContain(heroStyle.borderColor);
    expect(screen.getByTestId("game-detail-world")).toBeOnTheScreen();
    expect(collectTestIds(screen.toJSON())).toContain("game-detail-identity-mark");
    expect(screen.getByTestId("game-detail-play")).toHaveTextContent("Play Game");
  }, 30_000);

  it("keeps favorite, mastery, aggregate, and recent-session evidence intact", async () => {
    const session = makeSession();
    mockDbState.db = makeFakeDb({
      favorite: true,
      aggregate: {
        gameId: MEMORY_GAME.id,
        count: 3,
        avgNormalized: 0.72,
        bestNormalized: 0.84,
        lastCompletedAt: session.completedAt,
      },
      recent: [session],
      masteryInput: makeMasteryInput({
        sessions: 3,
        bestNormalized: 0.84,
        avgNormalized: 0.72,
        lastCompletedAt: session.completedAt,
      }),
    });

    await renderDetail(MEMORY_GAME.id);

    const favoriteButton = screen.getByTestId("game-detail-favorite");
    expect(favoriteButton).toBeSelected();
    expect(favoriteButton.props.accessibilityLabel).toBe("Remove from favorites");
    const favoriteStyle = StyleSheet.flatten(favoriteButton.props.style) as {
      width?: number;
      height?: number;
    };
    expect(favoriteStyle.height).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET);
    expect(screen.getByTestId("game-detail-mastery-ring")).toBeOnTheScreen();
    expect(screen.getByTestId("game-detail-stat-sessions")).toHaveTextContent(/3/);
    expect(screen.getByTestId("game-detail-stat-best")).toHaveTextContent(/84%/);
    expect(screen.getByTestId("game-detail-session-session-1")).toHaveTextContent(/84%/);

    const trendsLink = screen.getByTestId("game-detail-stats-link");
    expect(trendsLink).toBeOnTheScreen();
    expect(trendsLink.props.accessibilityRole).toBe("button");
    expect(trendsLink.props.accessibilityLabel).toBe(
      "View detailed trends for this game",
    );

    const ids = collectTestIds(screen.toJSON());
    expectBefore(ids, "game-detail-records", "game-detail-play");
    expectBefore(ids, "game-detail-play", "game-detail-recent");
  }, 30_000);

  it("keeps unknown-game fallback safe and free of a Play action", async () => {
    registerGameDefinitions([]);
    mockDbState.db = makeFakeDb();

    await renderDetail("does-not-exist");

    expect(screen.getByTestId("game-detail-unknown")).toBeOnTheScreen();
    expect(screen.getByTestId("game-detail-unknown-browse")).toBeOnTheScreen();
    // 058: the 44dp floor lives on the visible label child (Link-asChild
    // hides the Pressable's own style — game-not-ready pattern).
    const browseLabelStyle = StyleSheet.flatten(
      screen.getByText("Browse games ›").props.style,
    ) as { minHeight?: number };
    expect(browseLabelStyle.minHeight).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET);
    expect(screen.getByTestId("game-detail-back")).toBeOnTheScreen();
    expect(screen.queryByTestId("game-detail-play")).toBeNull();
    expect(screen.queryByTestId("game-detail-records")).toBeNull();
    expect(screen.queryByTestId("game-detail-identity")).toBeNull();
  }, 30_000);

  it("renders a friendly retired-game card with 1-tap successor CTA for merged retired games", async () => {
    const visualSearch = registry.find((game) => game.id === "attention-visual-search")!;
    registerGameDefinitions([MEMORY_GAME, visualSearch]);
    mockDbState.db = makeFakeDb();
    const pushSpy = jest.spyOn(router, "push");

    await renderDetail("attention-odd-one-out");

    expect(screen.getByTestId("game-detail-retired")).toBeOnTheScreen();
    expect(screen.getByTestId("game-detail-title")).toHaveTextContent("Odd One Out");
    expect(screen.getByTestId("game-detail-retired-note")).toHaveTextContent(
      /Visual Search/i,
    );
    const successorBtn = screen.getByTestId("game-detail-retired-successor");
    expect(successorBtn).toHaveTextContent("Play Visual Search");
    expect(screen.getByTestId("game-detail-retired-browse")).toHaveTextContent("Browse Games");

    await fireEvent.press(successorBtn);
    expect(pushSpy).toHaveBeenCalledWith("/game/attention-visual-search");
    pushSpy.mockRestore();
  }, 30_000);
});
