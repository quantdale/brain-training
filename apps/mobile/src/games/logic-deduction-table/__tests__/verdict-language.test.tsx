import { statusIconNames } from '@/test-utils/status-icons';
/**
 * DeductionTable verdict-language tests.
 *
 * The shared verdict vocabulary on the option board and the round-result
 * panel: correct/wrong/timeout map onto fill + glyph + accessible wording,
 * the stem stays mounted while feedback shows, and the score reads out
 * through the animated counter.
 */
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import {
  createFakeClock,
  createInMemoryTutorialStore,
  createRng,
  testId,
} from "@/sdk";
import type { FakeClock } from "@/sdk";
import type { CompleteSessionInput } from "@/db";

import { LOGIC_DEDUCTION_DIFFICULTY_PARAMS } from "../difficulty";
import { generateRound } from "../generator";
import LogicDeductionScreen from "../screen";
import type { SessionPersistence } from "../session";
import { GAME_ID } from "../types";

jest.mock("expo-router", () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

const NORMAL = LOGIC_DEDUCTION_DIFFICULTY_PARAMS.normal;

function completedStore() {
  const store = createInMemoryTutorialStore();
  store.setTutorialState(GAME_ID, {
    completed: true,
    replayRequested: false,
    version: "1.0.0",
  });
  return store;
}

function makePersister(): SessionPersistence & { completeSession: jest.Mock } {
  const completeSession = jest.fn(async (input: CompleteSessionInput) => ({
    session: input.session,
    ledgerEntry: null,
    balance: 0,
  }));
  return { completeSession } as SessionPersistence & {
    completeSession: jest.Mock;
  };
}

async function renderScreen(seed: string) {
  const clock = createFakeClock(0);
  await render(
    <LogicDeductionScreen
      clock={clock}
      tutorialStore={completedStore()}
      sessionSeed={seed}
      persistSession={makePersister()}
    />,
  );
  return { clock };
}

async function advanceTime(clock: FakeClock, ms: number) {
  await act(async () => {
    clock.advance(ms);
    jest.advanceTimersByTime(ms);
  });
}

function firstRound(seed: string) {
  return generateRound({
    rng: createRng(seed),
    roundIndex: 0,
    params: NORMAL,
    prevRound: null,
  });
}

describe("LogicDeductionScreen verdict language", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("marks the true answer correct (fill + glyph + words) on a hit", async () => {
    const seed = "verdict-correct";
    await renderScreen(seed);
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, "start")));
    const first = firstRound(seed);

    await fireEvent.press(
      screen.getByTestId(testId(GAME_ID, "option", String(first.correctIndex))),
    );

    const panel = screen.getByTestId(testId(GAME_ID, "round-verdict"));
    expect(panel).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, "round-correct"))).toBeOnTheScreen();
    expect(statusIconNames(screen.getByTestId(testId(GAME_ID, "round-verdict-glyph"), {
        includeHiddenElements: true,
      }))[0]).toBe('check');
    // The verdict is in the accessible name, not colour alone.
    expect(
      screen.getByLabelText(`Correct: ${first.options[first.correctIndex]}`),
    ).toBeOnTheScreen();
    // The stem stays mounted while feedback shows.
    expect(screen.getByTestId(testId(GAME_ID, "clue-table"))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, "question"))).toHaveTextContent(
      first.question.text,
    );
  });

  it("marks the wrong pick alongside the correct answer on a miss", async () => {
    const seed = "verdict-wrong";
    await renderScreen(seed);
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, "start")));
    const first = firstRound(seed);
    const wrongIndex = first.options.findIndex((_, i) => i !== first.correctIndex);

    await fireEvent.press(
      screen.getByTestId(testId(GAME_ID, "option", String(wrongIndex))),
    );

    const panel = screen.getByTestId(testId(GAME_ID, "round-verdict"));
    expect(panel).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, "round-wrong"))).toBeOnTheScreen();
    expect(statusIconNames(screen.getByTestId(testId(GAME_ID, "round-verdict-glyph"), {
        includeHiddenElements: true,
      }))[0]).toBe('close');
    expect(
      screen.getByLabelText(`Wrong pick: ${first.options[wrongIndex]}`),
    ).toBeOnTheScreen();
    expect(
      screen.getByLabelText(`Correct: ${first.options[first.correctIndex]}`),
    ).toBeOnTheScreen();
    expect(
      screen.getByTestId(testId(GAME_ID, "round-answer-reveal")),
    ).toHaveTextContent(`The answer was ${first.answer}`);
    // Untouched options read as locked.
    const mutedIndex = first.options.findIndex(
      (_, i) => i !== first.correctIndex && i !== wrongIndex,
    );
    expect(
      screen.getByLabelText(`${first.options[mutedIndex]}, locked`),
    ).toBeOnTheScreen();
  });

  it("uses the timeout verdict when the deadline wins", async () => {
    const seed = "verdict-timeout";
    const { clock } = await renderScreen(seed);
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, "start")));
    const first = firstRound(seed);

    await advanceTime(clock, NORMAL.roundTimeMs);

    const panel = screen.getByTestId(testId(GAME_ID, "round-verdict"));
    expect(panel).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, "round-timeout"))).toBeOnTheScreen();
    expect(statusIconNames(screen.getByTestId(testId(GAME_ID, "round-verdict-glyph"), {
        includeHiddenElements: true,
      }))[0]).toBe('time');
    // The answer is still revealed and marked correct.
    expect(
      screen.getByLabelText(`Correct: ${first.options[first.correctIndex]}`),
    ).toBeOnTheScreen();
  });

  it("shows live score in the session header without a duplicate stage strip", async () => {
    await renderScreen("verdict-score");
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, "start")));
    const headerScore = screen.getByTestId(testId(GAME_ID, "score"));
    expect(headerScore).toBeOnTheScreen();
    expect(headerScore).toHaveTextContent("Score 0");
    expect(screen.queryByTestId(testId(GAME_ID, "score-live"))).toBeNull();
  });

  it("cycles interactive pencil-grid cells blank -> eliminated -> confirmed -> blank", async () => {
    const seed = "verdict-pencil";
    await renderScreen(seed);
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, "start")));
    const first = firstRound(seed);
    const attr = first.attributes.find((a) => a.id === first.question.attribute)!;
    const entity = first.entities[0];
    const val = attr.values[0];
    const cellId = testId(GAME_ID, "grid-cell", `${attr.id}-${entity}-${val}`);

    const cell = screen.getByTestId(cellId);
    expect(cell).toHaveProp(
      "accessibilityLabel",
      `${entity} ${attr.label} ${val}: blank`,
    );

    await fireEvent.press(cell);
    expect(screen.getByTestId(cellId)).toHaveProp(
      "accessibilityLabel",
      `${entity} ${attr.label} ${val}: eliminated`,
    );
    expect(screen.getByTestId(cellId)).toHaveTextContent("✗");

    await fireEvent.press(screen.getByTestId(cellId));
    expect(screen.getByTestId(cellId)).toHaveProp(
      "accessibilityLabel",
      `${entity} ${attr.label} ${val}: confirmed`,
    );
    expect(screen.getByTestId(cellId)).toHaveTextContent("✓");

    await fireEvent.press(screen.getByTestId(cellId));
    expect(screen.getByTestId(cellId)).toHaveProp(
      "accessibilityLabel",
      `${entity} ${attr.label} ${val}: blank`,
    );
  });

  it("preserves scratchpad marks and keeps clues visible across question -> roundResult verdict", async () => {
    const seed = "verdict-preserve-marks";
    await renderScreen(seed);
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, "start")));
    const first = firstRound(seed);
    const attr = first.attributes.find((a) => a.id === first.question.attribute)!;
    const entity = first.entities[0];
    const val = attr.values[0];
    const cellId = testId(GAME_ID, "grid-cell", `${attr.id}-${entity}-${val}`);

    // Mark a cell as eliminated during the question phase.
    await fireEvent.press(screen.getByTestId(cellId));
    expect(screen.getByTestId(cellId)).toHaveProp(
      "accessibilityLabel",
      `${entity} ${attr.label} ${val}: eliminated`,
    );

    // Answer the round to transition to roundResult.
    await fireEvent.press(
      screen.getByTestId(testId(GAME_ID, "option", String(first.correctIndex))),
    );
    expect(screen.getByTestId(testId(GAME_ID, "round-verdict"))).toBeOnTheScreen();

    // Scratchpad mark survives (ClueTable was NOT remounted) and clues remain visible.
    expect(screen.getByTestId(cellId)).toHaveProp(
      "accessibilityLabel",
      `${entity} ${attr.label} ${val}: eliminated`,
    );
    expect(screen.getByTestId(testId(GAME_ID, "clue", "0"))).toBeOnTheScreen();
  });
});
