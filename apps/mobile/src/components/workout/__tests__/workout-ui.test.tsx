/**
 * Workout V2 home-surface component contracts (campaign 012 / W07).
 *
 * Covers the pieces W08 will drive on-device through stable testIDs:
 * length/template chip selection (+ resume-aware "2 of 4 done"/Completed
 * markers), the selected-template detail panel, the focus-workout
 * explanation, the extended completion card (avg % + per-game outcomes),
 * and length-labelled history rows. All components are purely
 * presentational — every fixture is built by hand, no db/clock/registry.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { fireEvent, render } from "@testing-library/react-native";
import { Animated } from "react-native";

import { SettingsProvider } from "@/components/settings/settings-provider";
import {
  LegCompleteBeat,
  WorkoutCompletionCard,
  WorkoutFocusExplanation,
  WorkoutHistoryRow,
  WorkoutLengthChips,
  WorkoutStepper,
  WorkoutTemplateChips,
  WorkoutTemplateDetails,
} from "@/components/workout";
import { liveAudioHaptics } from "@/sdk";
import type { WorkoutSelectionReason } from "@/workout/personalize";
import type {
  WorkoutCompletionSummary,
  WorkoutGameOutcome,
} from "@/workout/summary";
import type { WorkoutLength } from "@/workout/metadata";
import type { WorkoutTemplate } from "@/workout/templates";

/** Flatten a rendered element's React children into plain text. */
function textOf(element: { props: { children?: unknown } }): string {
  const walk = (value: unknown): string => {
    if (value == null || typeof value === "boolean") return "";
    if (typeof value === "string" || typeof value === "number") {
      return String(value);
    }
    if (Array.isArray(value)) return value.map(walk).join("");
    return "";
  };
  return walk(element.props.children);
}

const MEMORY_FOCUS: WorkoutTemplate = {
  id: "focus-memory",
  name: "Memory Focus",
  description: "A targeted workout training Memory games.",
  kind: "template",
  focus: "Memory",
  lengths: ["short", "standard", "extended"],
};

const NOW_MS = 1_787_391_306_144;

function makeSummary(
  overrides: Partial<WorkoutCompletionSummary> = {},
): WorkoutCompletionSummary {
  return {
    key: "2026-08-22",
    date: "2026-08-22",
    status: "completed",
    metadata: null,
    totalGames: 2,
    completedGames: 2,
    skippedGames: 0,
    completionRatio: 1,
    totalXp: 90,
    avgNormalized: 0.86,
    totalDurationMs: 105_000,
    finishedAt: NOW_MS - 60_000,
    outcomes: [],
    reasons: null,
    ...overrides,
  };
}

function makeOutcome(overrides: Partial<WorkoutGameOutcome> = {}): WorkoutGameOutcome {
  return {
    gameId: "memory-match",
    position: 0,
    played: true,
    skipped: false,
    session: {
      gameId: "memory-match",
      normalizedResult: 0.92,
      xp: 50,
      durationMs: 60_000,
      completedAt: NOW_MS - 60_000,
    },
    ...overrides,
  };
}

describe("WorkoutLengthChips", () => {
  it("renders one selectable chip per length with game counts", async () => {
    const { getByTestId } = await render(
      <WorkoutLengthChips
        selected="standard"
        onSelect={() => undefined}
        testIDPrefix="home-workout-length"
      />,
    );

    expect(getByTestId("home-workout-length-short")).toBeTruthy();
    expect(getByTestId("home-workout-length-standard")).toBeTruthy();
    expect(getByTestId("home-workout-length-extended")).toBeTruthy();
    // Selected state is exposed for screen readers / automation.
    expect(
      getByTestId("home-workout-length-standard").props.accessibilityState,
    ).toMatchObject({ selected: true });
    expect(
      getByTestId("home-workout-length-short").props.accessibilityState,
    ).toMatchObject({ selected: false });
    // Labels announce the variant + its game count (short/standard/extended
    // distinction is legible without seeing the screen).
    expect(
      getByTestId("home-workout-length-extended").props.accessibilityLabel,
    ).toBe("Extended workout, 6 games");
  });

  it("reports taps through onSelect", async () => {
    let picked: WorkoutLength | null = null;
    const { getByTestId } = await render(
      <WorkoutLengthChips
        selected="standard"
        onSelect={(length) => {
          picked = length;
        }}
        testIDPrefix="t"
      />,
    );
    await fireEvent.press(getByTestId("t-short"));
    expect(picked).toBe("short");
  });
});

describe("WorkoutTemplateChips resume markers", () => {
  it("marks started templates with durable progress or completed state", async () => {
    const { getByTestId } = await render(
      <WorkoutTemplateChips
        templates={[MEMORY_FOCUS]}
        selectedId="focus-memory"
        startedIds={new Set(["focus-memory"])}
        resumeById={
          new Map([
            [
              "focus-memory",
              { completedGames: 2, totalGames: 4, status: "active" as const },
            ],
          ])
        }
        onSelect={() => {}}
        testIDPrefix="home-workout-template"
      />,
    );

    const chip = getByTestId("home-workout-template-focus-memory");
    expect(chip.props.accessibilityLabel).toBe(
      "Memory Focus · 2 of 4 done",
    );
    expect(chip.props.accessibilityState).toMatchObject({ selected: true });
  });

  it("falls back to Started / Completed markers", async () => {
    const { getByTestId, rerender } = await render(
      <WorkoutTemplateChips
        templates={[MEMORY_FOCUS]}
        selectedId={null}
        startedIds={new Set(["focus-memory"])}
        onSelect={() => {}}
        testIDPrefix="t"
      />,
    );
    expect(getByTestId("t-focus-memory").props.accessibilityLabel).toBe(
      "Memory Focus · Started",
    );

    await rerender(
      <WorkoutTemplateChips
        templates={[MEMORY_FOCUS]}
        selectedId={null}
        startedIds={new Set(["focus-memory"])}
        resumeById={
          new Map([
            [
              "focus-memory",
              { completedGames: 3, totalGames: 3, status: "completed" as const },
            ],
          ])
        }
        onSelect={() => {}}
        testIDPrefix="t"
      />,
    );
    expect(getByTestId("t-focus-memory").props.accessibilityLabel).toBe(
      "Memory Focus · Completed",
    );
  });
});

describe("WorkoutTemplateDetails", () => {
  it("shows the explicit length line and description for a fresh pick", async () => {
    const { getByTestId, queryByTestId } = await render(
      <WorkoutTemplateDetails
        template={MEMORY_FOCUS}
        lengthSpec={{ id: "standard", gameCount: 4, label: "Standard" }}
        resume={null}
        testID="home-workout-selected"
      />,
    );

    expect(getByTestId("home-workout-selected-heading").props.accessibilityLabel).toBe(
      "Memory Focus, Standard workout, 4 games",
    );
    expect(queryByTestId("home-workout-selected-resume")).toBeNull();
    expect(queryByTestId("home-workout-selected-done")).toBeNull();
  });

  it("surfaces the resumable position (2 of 4 done)", async () => {
    const { getByText, getByTestId } = await render(
      <WorkoutTemplateDetails
        template={MEMORY_FOCUS}
        lengthSpec={{ id: "standard", gameCount: 4, label: "Standard" }}
        resume={{ completedGames: 2, totalGames: 4, status: "active" }}
        testID="sel"
      />,
    );
    expect(getByTestId("sel-resume")).toBeTruthy();
    expect(getByText(/In progress — 2 of 4 done/)).toBeTruthy();
  });

  it("hides the resume block before the first game and shows completed state", async () => {
    const zero = await render(
      <WorkoutTemplateDetails
        template={MEMORY_FOCUS}
        lengthSpec={{ id: "short", gameCount: 2, label: "Short" }}
        resume={{ completedGames: 0, totalGames: 2, status: "active" }}
        testID="zero"
      />,
    );
    expect(zero.queryByTestId("zero-resume")).toBeNull();

    const done = await render(
      <WorkoutTemplateDetails
        template={MEMORY_FOCUS}
        lengthSpec={{ id: "short", gameCount: 2, label: "Short" }}
        resume={{ completedGames: 2, totalGames: 2, status: "completed" }}
        testID="done"
      />,
    );
    expect(done.getByTestId("done-done")).toBeTruthy();
  });
});

describe("WorkoutFocusExplanation", () => {
  it("summarizes personalization reasons into human lines", async () => {
    const reasons: WorkoutSelectionReason[] = [
      { gameId: "a", kind: "weak-domain", detail: "weak Memory domain" },
      { gameId: "b", kind: "weak-domain", detail: "weak Logic domain" },
      { gameId: "c", kind: "stale-domain", detail: "rusty Attention domain" },
      { gameId: "d", kind: "recency-avoided", detail: "recently played" },
    ];
    const { getByText, getByTestId } = await render(
      <WorkoutFocusExplanation
        template={MEMORY_FOCUS}
        reasons={reasons}
        testID="home-workout-focus"
      />,
    );
    expect(getByTestId("home-workout-focus-reasons")).toBeTruthy();
    expect(getByText("Why Memory focus?")).toBeTruthy();
    expect(getByText("· 2 games target your weaker domains first.")).toBeTruthy();
    expect(
      getByText("· 1 game revisits skills you haven't trained lately."),
    ).toBeTruthy();
    expect(getByText("· Recently played games move later in the order.")).toBeTruthy();
  });

  it("degrades to static copy when reasons are unavailable", async () => {
    const { queryByTestId } = await render(
      <WorkoutFocusExplanation
        template={MEMORY_FOCUS}
        reasons={null}
        testID="f"
      />,
    );
    expect(queryByTestId("f-reasons")).toBeNull();
  });
});

describe("WorkoutCompletionCard extension", () => {
  it("lists per-game outcomes with resolved names and results", async () => {
    const summary = makeSummary({
      outcomes: [
        makeOutcome(),
        makeOutcome({
          gameId: "unknown-game",
          position: 1,
          session: {
            gameId: "unknown-game",
            normalizedResult: 0.5,
            xp: 40,
            durationMs: 45_000,
            completedAt: NOW_MS - 30_000,
          },
        }),
      ],
    });
    const { getByTestId } = await render(
      <WorkoutCompletionCard
        summary={summary}
        resolveGameName={(id) => (id === "memory-match" ? "Memory Match" : null)}
        testID="card"
      />,
    );

    expect(getByTestId("card-outcomes")).toBeTruthy();
    expect(getByTestId("card-outcome-memory-match")).toBeTruthy();
    expect(textOf(getByTestId("card-outcome-result-memory-match"))).toBe(
      "92% · +50 XP",
    );
    // Unknown ids degrade to their raw id instead of disappearing.
    expect(getByTestId("card-outcome-unknown-game")).toBeTruthy();
    // Band carries the performance label; summary strip shows the 86% average.
    expect(textOf(getByTestId("card-band"))).toBe("Strong run");
    expect(getByTestId("card-stats")).toHaveTextContent(/86%/);
  });

  it("omits the outcome feed when no resolver is injected", async () => {
    const { queryByTestId } = await render(
      <WorkoutCompletionCard summary={makeSummary()} testID="plain" />,
    );
    expect(queryByTestId("plain-outcomes")).toBeNull();
  });
});

describe("WorkoutHistoryRow readability", () => {
  it("suffixes template rows with their length variant", async () => {
    const { getByTestId } = await render(
      <WorkoutHistoryRow
        summary={makeSummary({ key: "2026-08-22::focus-memory::short" })}
        nowMs={NOW_MS}
        testID="hist-t"
      />,
    );
    expect(getByTestId("hist-t-name").props.children).toBe(
      "Memory Focus · Short",
    );
  });

  it("keeps daily rows unsuffixed and marks in-progress workouts", async () => {
    const { getByTestId } = await render(
      <WorkoutHistoryRow
        summary={makeSummary({
          status: "active",
          completedGames: 1,
          completionRatio: 0.5,
          avgNormalized: null,
        })}
        nowMs={NOW_MS}
        testID="hist-d"
      />,
    );
    expect(getByTestId("hist-d-name").props.children).toBe("Today's Workout");
    expect(textOf(getByTestId("hist-d-detail"))).toContain("In progress");
  });
});

describe("WorkoutStepper", () => {
  it("renders exit button, N segments with statuses, and tabular leg label", async () => {
    const onExit = jest.fn();
    const { getByTestId } = await render(
      <WorkoutStepper
        segments={[
          { status: "completed", domain: "memory", label: "Order Path" },
          { status: "skipped", domain: "math", label: "Number Line" },
          { status: "current", domain: "logic", label: "Rule Grid" },
          { status: "upcoming", domain: "speed", label: "Quick Compare" },
        ]}
        currentLegNumber={3}
        totalLegs={4}
        onExit={onExit}
      />,
    );

    expect(getByTestId("workout-stepper")).toBeTruthy();
    expect(getByTestId("workout-stepper").props.accessibilityLabel).toBe(
      "Workout progress, Leg 3 of 4",
    );
    expect(textOf(getByTestId("workout-leg-label"))).toBe("3 / 4");
    expect(getByTestId("workout-stepper-segment-1-skipped")).toBeTruthy();

    await fireEvent.press(getByTestId("workout-exit-button"));
    expect(onExit).toHaveBeenCalledTimes(1);
  });
});

describe("LegCompleteBeat", () => {
  it("renders completed game stats, Up Next preview, Continue and Take a break actions", async () => {
    const onContinue = jest.fn();
    const onExit = jest.fn();
    const { getByTestId } = await render(
      <LegCompleteBeat
        completedGameName="Order Path"
        accuracyPercent={92}
        xp={25}
        currency={5}
        nextGameName="Number Line"
        nextDomainLabel="Math"
        nextDomainTone="math"
        onContinue={onContinue}
        onExit={onExit}
      />,
    );

    expect(getByTestId("workout-leg-complete-beat")).toBeTruthy();
    expect(textOf(getByTestId("workout-beat-game-name"))).toBe("Order Path");
    expect(textOf(getByTestId("workout-beat-score"))).toBe("92%");
    expect(getByTestId("workout-beat-xp")).toBeTruthy();
    expect(getByTestId("workout-beat-coins")).toBeTruthy();
    expect(getByTestId("workout-beat-next-domain")).toBeTruthy();

    await fireEvent.press(getByTestId("workout-continue-next-leg"));
    expect(onContinue).toHaveBeenCalledTimes(1);

    await fireEvent.press(getByTestId("workout-beat-exit"));
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(textOf(getByTestId("workout-beat-headline"))).toBe("Nice work!");
  });

  it("gates confetti and replaces 'Nice work!' with warm encouragement on 0% / low scores", async () => {
    const { getByTestId, queryByText } = await render(
      <LegCompleteBeat
        completedGameName="Beacon Drift"
        normalizedResult={0}
        accuracyPercent={null}
        xp={10}
        currency={0}
        nextGameName="Grid Recall"
        nextDomainLabel="Memory"
        nextDomainTone="memory"
        onContinue={jest.fn()}
        onExit={jest.fn()}
      />,
    );

    expect(textOf(getByTestId("workout-beat-headline"))).toBe(
      "Stage complete — warmed up for the next one",
    );
    expect(queryByText("Nice work!")).toBeNull();
    expect(textOf(getByTestId("workout-beat-score"))).toBe("Score 0%");
  });
});

describe("WorkoutCompletionCard unified mode", () => {
  it("shows emblem, coins, streak, expandable breakdown, and Done CTA", async () => {
    const onDone = jest.fn();
    const summary = makeSummary({
      key: "2026-12-08-unified",
      outcomes: [makeOutcome()],
    });
    const { getByTestId, queryByTestId } = await render(
      <WorkoutCompletionCard
        mode="unified"
        summary={summary}
        totalCoins={30}
        streakDays={5}
        resolveGameName={() => "Memory Match"}
        resolveGameDomain={() => ({ label: "Memory", tone: "memory" })}
        onDone={onDone}
        testID="unified"
      />,
    );

    expect(getByTestId("unified-emblem")).toBeTruthy();
    expect(getByTestId("unified-streak")).toBeTruthy();
    expect(getByTestId("unified-coins")).toBeTruthy();
    expect(queryByTestId("unified-outcomes")).toBeNull();

    await fireEvent.press(getByTestId("unified-breakdown-toggle"));
    expect(getByTestId("unified-outcomes")).toBeTruthy();
    expect(getByTestId("unified-outcome-memory-match")).toBeTruthy();

    await fireEvent.press(getByTestId("workout-summary-done"));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("displays Quest Pack packTitle and re-celebrates on replay with per-run celebrationKey", async () => {
    const feedbackSpy = jest.spyOn(liveAudioHaptics, "feedback");
    const summary = makeSummary({
      key: "pack-morning-spark-ui",
      outcomes: [makeOutcome()],
    });

    const first = await render(
      <WorkoutCompletionCard
        mode="unified"
        summary={summary}
        packTitle="Morning Spark"
        celebrationKey={`${summary.key}:1`}
        testID="pack-ui"
      />,
    );
    expect(first.getByText("Morning Spark · Summit Cleared")).toBeTruthy();
    expect(first.queryByText("Daily Workout · Summit Cleared")).toBeNull();
    const afterFirst = feedbackSpy.mock.calls.filter(([c]) => c === "success").length;
    expect(afterFirst).toBe(1);
    await first.unmount();

    await render(
      <WorkoutCompletionCard
        mode="unified"
        summary={summary}
        packTitle="Morning Spark"
        celebrationKey={`${summary.key}:2`}
        testID="pack-ui-replay"
      />,
    );
    const afterReplay = feedbackSpy.mock.calls.filter(([c]) => c === "success").length;
    expect(afterReplay).toBe(2);
    feedbackSpy.mockRestore();
  });

  it("honors Camp's in-app reduceAnimations override in WorkoutCompletionCard and LegCompleteBeat", async () => {
    const timingSpy = jest.spyOn(Animated, "timing");
    timingSpy.mockClear();

    await render(
      <SettingsProvider initialReduceAnimations={true}>
        <WorkoutCompletionCard
          mode="unified"
          summary={makeSummary({ key: "reduced-motion-summary-key" })}
          testID="rm-summary"
        />
        <LegCompleteBeat
          completedGameName="Beacon Drift"
          normalizedResult={0.9}
          xp={25}
          nextGameName="Grid Recall"
          onContinue={jest.fn()}
          onExit={jest.fn()}
        />
      </SettingsProvider>,
    );

    // Neither entrance animation launches Animated.timing when reduceAnimations=true.
    expect(timingSpy).not.toHaveBeenCalled();
    timingSpy.mockRestore();
  });
});
