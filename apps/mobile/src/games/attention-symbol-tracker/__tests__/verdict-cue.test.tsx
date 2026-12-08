/**
 * Verdict-cue contract (PATTERNS-PLAY 6, FEEDBACK-CHOREOGRAPHY).
 *
 * After a wrong submission the round-result board must mark the wrong tap AND
 * the tracked cells with distinct fill + glyph cues, and the wrong cell must
 * never read as correct.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { createFakeClock, createInMemoryTutorialStore, createRng, testId } from '@/sdk';
import type { CompleteSessionInput } from '@/db';
import type { FakeClock } from '@/sdk';
import { MIN_TOUCH_TARGET } from '@/components/a11y';

import SymbolTrackerScreen from '../screen';
import { EMPTY, generateRound } from '../generator';
import { SYMBOL_TRACKER_DIFFICULTY_PARAMS } from '../difficulty';
import { GAME_ID } from '../types';
import type { SessionPersistence } from '../session';

/** Identify the actual decorative vector, while spoken verdicts stay on its owner. */
function statusIcon(element: ReturnType<typeof screen.getByTestId>, name: 'check' | 'close' | 'time') {
  const path = { check: 'M20 6 9 17l-5-5', close: 'M18 6 6 18', time: 'M12 6v6h4' }[name];
  return element.queryAll((node) => node.type.startsWith('RNSVGSvgView')).find((svg) =>
    svg.queryAll((node) => node.type === 'RNSVGPath' && node.props.d === path).length > 0,
  ) ?? null;
}

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

const NORMAL = SYMBOL_TRACKER_DIFFICULTY_PARAMS.normal;

/** Tutorial store that already completed the tutorial (skips first-play). */
function completedStore() {
  const store = createInMemoryTutorialStore();
  store.setTutorialState(GAME_ID, { completed: true, replayRequested: false, version: '1.0.0' });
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

async function advanceTime(clock: FakeClock, ms: number) {
  await act(async () => {
    clock.advance(ms);
    jest.advanceTimersByTime(ms);
  });
}

/** Flatten a (possibly press-state function) style to its resolved object. */
function flatStyle(element: { props: { style?: unknown } }) {
  const { style } = element.props;
  const resolved = typeof style === 'function' ? style({ pressed: false }) : style;
  return StyleSheet.flatten(resolved);
}

describe('SymbolTrackerScreen verdict cue', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('marks the wrong tap and the tracked cells with distinct fill + glyph cues', async () => {
    const seed = 'verdict-cue';
    const clock = createFakeClock(0);
    await render(
      <SymbolTrackerScreen
        clock={clock}
        tutorialStore={completedStore()}
        sessionSeed={seed}
        persistSession={makePersister()}
      />,
    );

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    await advanceTime(clock, NORMAL.observeMs);
    expect(screen.getByTestId(testId(GAME_ID, 'respond-board'))).toBeOnTheScreen();

    const round = generateRound({
      rng: createRng(seed),
      roundIndex: 0,
      gridSize: NORMAL.gridSize,
      tokenCount: NORMAL.tokenCount,
      trackCount: NORMAL.initialTrackCount,
      distractors: NORMAL.distractors,
      prevTracked: null,
    });
    const trackedIds = round.trackedSymbolIds;
    expect(trackedIds.length).toBeGreaterThanOrEqual(2);
    const wrongCell = round.respondBoard.findIndex((id) => id !== EMPTY && !trackedIds.includes(id));
    expect(wrongCell).toBeGreaterThanOrEqual(0);
    const foundCell = round.respondBoard.findIndex((id) => id === trackedIds[0]);
    const missedCell = round.respondBoard.findIndex((id) => id === trackedIds[1]);
    expect(foundCell).toBeGreaterThanOrEqual(0);
    expect(missedCell).toBeGreaterThanOrEqual(0);
    expect(foundCell).not.toBe(missedCell);
    expect(foundCell).not.toBe(wrongCell);

    // Select one tracked target (found) and one wrong distractor (extra),
    // leaving the other tracked target unselected (missed).
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'cell', String(foundCell))));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'cell', String(wrongCell))));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'submit')));

    expect(screen.getByTestId(testId(GAME_ID, 'round-failed'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'round-result'))).toBeOnTheScreen();
    expect(screen.getByTestId(testId(GAME_ID, 'round-result-board'))).toBeOnTheScreen();

    const wrongBadge = screen.getByTestId(testId(GAME_ID, 'cell-verdict', String(wrongCell)), {
      includeHiddenElements: true,
    });
    const foundBadge = screen.getByTestId(testId(GAME_ID, 'cell-verdict', String(foundCell)), {
      includeHiddenElements: true,
    });
    const missedBadge = screen.getByTestId(testId(GAME_ID, 'cell-verdict', String(missedCell)), {
      includeHiddenElements: true,
    });
    // Extra pick: crimson ✕ (never ✓).
    expect(statusIcon(wrongBadge, 'close')).not.toBeNull();
    expect(statusIcon(wrongBadge, 'check')).toBeNull();
    // Found target: emerald ✓ (never ✕).
    expect(statusIcon(foundBadge, 'check')).not.toBeNull();
    expect(statusIcon(foundBadge, 'close')).toBeNull();
    // Missed target (AT-07): amber dashed ring ○ — NEVER green ✓ or ✕!
    expect(statusIcon(missedBadge, 'check')).toBeNull();
    expect(statusIcon(missedBadge, 'close')).toBeNull();
    expect(
      missedBadge.queryAll((node) => node.type === 'RNSVGCircle').length,
    ).toBeGreaterThan(0);

    // Distinct fills & dashed border for missed target.
    const wrongCellEl = screen.getByTestId(testId(GAME_ID, 'cell', String(wrongCell)));
    const foundCellEl = screen.getByTestId(testId(GAME_ID, 'cell', String(foundCell)));
    const missedCellEl = screen.getByTestId(testId(GAME_ID, 'cell', String(missedCell)));
    expect(flatStyle(wrongCellEl).backgroundColor).not.toBe(flatStyle(foundCellEl).backgroundColor);
    expect(flatStyle(missedCellEl).backgroundColor).not.toBe(flatStyle(foundCellEl).backgroundColor);
    expect(flatStyle(missedCellEl).backgroundColor).not.toBe(flatStyle(wrongCellEl).backgroundColor);
    expect(flatStyle(missedCellEl).borderStyle).toBe('dashed');

    // Distinct accessibility labels for all three verdict states.
    const wrongLabel = String(wrongCellEl.props.accessibilityLabel);
    const foundLabel = String(foundCellEl.props.accessibilityLabel);
    const missedLabel = String(missedCellEl.props.accessibilityLabel);
    expect(wrongLabel).toMatch(/^Wrong pick:/);
    expect(foundLabel).toMatch(/^Correct:/);
    expect(missedLabel).toMatch(/^Missed target:/);
    expect(missedLabel).not.toMatch(/^Correct/);

    // Duplicate in-stage score-live strip is removed (SessionHeader owns Score).
    expect(screen.queryByTestId(testId(GAME_ID, 'score-live'))).toBeNull();

    // Board cells meet the touch-target floor.
    expect(flatStyle(wrongCellEl)).toMatchObject({ minHeight: MIN_TOUCH_TARGET });
  });
});
