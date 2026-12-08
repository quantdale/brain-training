/**
 * PR-20 regression — `/results?id=` invalid/missing session handling (change 083, task 1.5).
 *
 * When an explicit `?id=` query parameter is malformed (e.g. `!!!invalid!!!`)
 * or does not match any persisted session, `/results` MUST render the
 * recoverable `results-invalid-id` state with a "Back to Home" CTA and MUST
 * NEVER silently fall back to loading or advancing the most recent session.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { act, fireEvent, renderRouter, screen } from "expo-router/testing-library";
import { Text } from "react-native";

import ResultsScreen from "@/app/results";
import type { AppDatabase, GameSessionRecord, WorkoutInstance } from "@/db";
import { registerGameDefinitions } from "@/registry/registry";
import { registry as generatedRegistry } from "@/registry/registry.generated";

const mockDbState: { db: AppDatabase | null } = { db: null };

jest.mock("@/db", () => {
  const actual = jest.requireActual("@/db") as Record<string, unknown>;
  return {
    ...actual,
    getDb: () => mockDbState.db,
    initDatabase: jest.fn(async () => undefined),
  };
});

const GAME_ID = "language-context-fit";
const COMPLETED_AT = 1_787_391_306_144;

function makeSession(id: string, workoutKey: string): GameSessionRecord {
  return {
    id,
    gameId: GAME_ID,
    gameVersion: 1,
    generatorVersion: 1,
    scoringVersion: 1,
    seed: 7,
    difficulty: { level: "normal" },
    rawResult: { score: 250, accuracy: 0.9 },
    normalizedResult: 0.9,
    xp: 45,
    startedAt: COMPLETED_AT - 40_000,
    completedAt: COMPLETED_AT,
    durationMs: 40_000,
    forced: false,
    workoutProvenance: {
      instanceKey: workoutKey,
      legIndex: 0,
      gameId: GAME_ID,
    },
  } as unknown as GameSessionRecord;
}

function makeFakeDb() {
  const workout: WorkoutInstance = {
    date: "2026-12-08",
    gameIds: [GAME_ID, "speed-color-match"],
    status: "active",
    currentIndex: 0,
    rerollAttempt: 0,
    seedVersion: 1,
    createdAt: COMPLETED_AT - 100_000,
    updatedAt: COMPLETED_AT - 100_000,
    skippedIndices: [],
  };
  const latestSession = makeSession("latest-valid-session", workout.date);
  const getById = jest.fn(async (id: string) =>
    id === latestSession.id ? latestSession : null,
  );
  const listRecent = jest.fn(async () => [latestSession]);
  const advanceForSession = jest.fn(async () => ({
    advanced: true,
    instance: { ...workout, currentIndex: 1 },
  }));

  const db = {
    sessions: {
      getById,
      listRecent,
      countSessions: async () => 1,
      findSessionOwningWorkoutProvenance: async () => latestSession,
    },
    ratings: { getHistoryForSession: async () => [] },
    workouts: {
      findActiveInstanceForSession: async () => workout,
      advanceForSession,
      reconcile: async () => workout,
    },
    ledger: { getBalance: async () => 0 },
    xpAwards: { getTotalAwardedXp: async () => 0 },
  } as unknown as AppDatabase;

  return { db, latestSession, getById, listRecent, advanceForSession };
}

beforeEach(() => {
  registerGameDefinitions(generatedRegistry);
  mockDbState.db = null;
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("PR-20: /results explicit invalid or missing ?id=", () => {
  it("renders results-invalid-id for malformed ?id= and never loads or advances the latest session", async () => {
    const { db, getById, listRecent, advanceForSession } = makeFakeDb();
    mockDbState.db = db;

    const rendered = renderRouter(
      {
        index: () => <Text testID="home-landing">Home</Text>,
        results: ResultsScreen,
      },
      { initialUrl: "/results?id=!!!invalid!!!" },
    );
    await rendered;
    jest.useRealTimers();

    expect(
      await screen.findByTestId("results-invalid-id", {}, { timeout: 5000 }),
    ).toBeOnTheScreen();
    expect(screen.queryByTestId("results-summary")).toBeNull();
    expect(screen.queryByTestId("results-score")).toBeNull();
    expect(screen.queryByTestId("results-empty")).toBeNull();
    expect(getById).not.toHaveBeenCalled();
    expect(listRecent).not.toHaveBeenCalled();
    expect(advanceForSession).not.toHaveBeenCalled();

    const backHomeBtn = screen.getByRole("button", { name: "Back to Home" });
    await fireEvent.press(backHomeBtn);
    expect(await screen.findByTestId("home-landing")).toBeOnTheScreen();
  });

  it("renders results-invalid-id for a well-formed but nonexistent ?id= without falling back to latest", async () => {
    const { db, getById, listRecent, advanceForSession } = makeFakeDb();
    mockDbState.db = db;

    await act(async () => {
      renderRouter(
        {
          index: () => <Text testID="home-landing">Home</Text>,
          results: ResultsScreen,
        },
        { initialUrl: "/results?id=missing-session-999" },
      );
    });
    jest.useRealTimers();

    expect(
      await screen.findByTestId("results-invalid-id", {}, { timeout: 5000 }),
    ).toBeOnTheScreen();
    expect(screen.queryByTestId("results-summary")).toBeNull();
    expect(screen.queryByTestId("results-score")).toBeNull();
    expect(getById).toHaveBeenCalledWith("missing-session-999");
    expect(listRecent).not.toHaveBeenCalled();
    expect(advanceForSession).not.toHaveBeenCalled();
  });

  it("still loads the latest session when ?id= is omitted", async () => {
    const { db } = makeFakeDb();
    mockDbState.db = db;

    await act(async () => {
      renderRouter(
        {
          index: () => <Text testID="home-landing">Home</Text>,
          results: ResultsScreen,
        },
        { initialUrl: "/results" },
      );
    });
    jest.useRealTimers();

    expect(
      await screen.findByTestId("results-score", {}, { timeout: 5000 }),
    ).toHaveTextContent("90%");
    expect(screen.queryByTestId("results-invalid-id")).toBeNull();
  });
});
