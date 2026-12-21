/**
 * AT-09 regressions for Value Order:
 * 1. Matched numeric bands across all tiers (no Expert scale separation where
 *    plain tiles are hundreds and expression tiles are single digits).
 * 2. Strict expression-count preservation and tiered expression forms
 *    (fractions/decimals/% on Hard, powers/roots on Expert).
 * 3. Flip-to-reveal evaluated answers on round verdict (never spoiled live).
 * 4. Interactive ordering tutorial practice.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { createFakeClock, createInMemoryTutorialStore, createRng, testId } from '@/sdk';
import type { CompleteSessionInput } from '@/db';

import { VALUE_ORDERING_DIFFICULTY_PARAMS } from '../difficulty';
import {
  evaluateTileExpression,
  generateRound,
  generateSessionRounds,
  sortedValuesOf,
} from '../generator';
import { Tutorial } from '../components/tutorial';
import { resolveValueGridColumns, tileFontSizeFor } from '../components/value-grid';
import ValueOrderingScreen, { sortedTilesOf } from '../screen';
import type { SessionPersistence } from '../session';
import { GAME_ID } from '../types';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }),
}));

function completedStore() {
  const store = createInMemoryTutorialStore();
  store.setTutorialState(GAME_ID, {
    completed: true,
    replayRequested: false,
    version: '1.0.0',
  });
  return store;
}

function makePersister(): SessionPersistence & { completeSession: jest.Mock } {
  const completeSession = jest.fn(async (input: CompleteSessionInput) => ({
    session: input.session,
    ledgerEntry: null,
    balance: 0,
  }));
  return { completeSession } as unknown as SessionPersistence & { completeSession: jest.Mock };
}

describe('AT-09: Value Order matched bands, flip-to-reveal, and interactive tutorial', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('eliminates Expert scale separation with matched numeric bands and strict expression count', () => {
    const expert = VALUE_ORDERING_DIFFICULTY_PARAMS.expert;
    let sawPowerOrRoot = false;
    let sawFractionOrPct = false;

    for (let seed = 0; seed < 30; seed += 1) {
      const rounds = generateSessionRounds(createRng(`at09-expert-${seed}`), expert);
      for (const round of rounds) {
        const sorted = sortedValuesOf(round);
        const min = sorted[0];
        const max = sorted[sorted.length - 1];
        // Matched numeric band: spread <= 56 and ratio < 5 (never an order of magnitude).
        expect(max - min).toBeLessThanOrEqual(56);
        expect(min).toBeGreaterThanOrEqual(16);
        expect(max / min).toBeLessThan(5);

        const expressions = round.tiles.filter((tile) => tile.kind === 'expression');
        expect(expressions).toHaveLength(expert.expressionTiles);
        for (const expr of expressions) {
          expect(evaluateTileExpression(expr.display)).toBe(expr.value);
          if (/[²³⁴⁵⁶⁷√]/.test(expr.display)) sawPowerOrRoot = true;
          if (/%|\/|0\.5|1\.5/.test(expr.display)) sawFractionOrPct = true;
        }
      }
    }

    expect(sawPowerOrRoot).toBe(true);
    expect(sawFractionOrPct).toBe(true);
  });

  it('generates matched bands with fractions/decimals/% on Hard', () => {
    const hard = VALUE_ORDERING_DIFFICULTY_PARAMS.hard;
    let sawFractionOrPct = false;

    for (let seed = 0; seed < 20; seed += 1) {
      const rounds = generateSessionRounds(createRng(`at09-hard-${seed}`), hard);
      for (const round of rounds) {
        const sorted = sortedValuesOf(round);
        expect(sorted[sorted.length - 1] - sorted[0]).toBeLessThanOrEqual(48);
        const expressions = round.tiles.filter((tile) => tile.kind === 'expression');
        expect(expressions).toHaveLength(hard.expressionTiles);
        for (const expr of expressions) {
          expect(evaluateTileExpression(expr.display)).toBe(expr.value);
          if (/%|\/|0\.5|1\.5/.test(expr.display)) sawFractionOrPct = true;
        }
      }
    }

    expect(sawFractionOrPct).toBe(true);
  });

  it('reveals evaluated answers on expression tiles only on verdict, never live', async () => {
    const seed = 'at09-reveal';
    const normal = VALUE_ORDERING_DIFFICULTY_PARAMS.normal;
    const round = generateRound(createRng(seed), 0, normal, normal.tiles, null);
    const exprTile = round.tiles.find((tile) => tile.kind === 'expression')!;
    expect(exprTile).toBeDefined();

    await render(
      <ValueOrderingScreen
        clock={createFakeClock(0)}
        tutorialStore={completedStore()}
        sessionSeed={seed}
        persistSession={makePersister()}
      />,
    );
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));

    // Live play: evaluated answer MUST NOT be rendered (zero spoiler).
    expect(screen.queryByTestId(testId(GAME_ID, 'tile-eval', exprTile.id))).toBeNull();

    // Complete the round in ascending order → verdict flips/reveals `= <value>`.
    for (const tile of sortedTilesOf(round)) {
      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tile', String(tile.value))));
    }
    const evalChip = screen.getByTestId(testId(GAME_ID, 'tile-eval', exprTile.id));
    expect(evalChip).toBeOnTheScreen();
    expect(evalChip).toHaveTextContent(`= ${exprTile.value}`);
  });

  it('runs an interactive ordering practice in the tutorial with retry on wrong tap', async () => {
    const onComplete = jest.fn();
    await render(<Tutorial onComplete={onComplete} />);

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-next')));
    expect(screen.getByTestId(testId(GAME_ID, 'value-grid'))).toBeOnTheScreen();

    // Tapping a non-smallest tile first shows retry feedback without completing.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tile', '19')));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-demo-status'))).toHaveTextContent(
      'Not quite — start with the smallest value.',
    );

    // Tap in ascending order: 12 → 3 × 5 (15) → 19.
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tile', '12')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tile', '15')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tile', '19')));

    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-done'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial-done')));
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('uses 2 columns for 4-tile and expression boards with cross-platform length-based font scaling', () => {
    const plain3 = {
      tiles: [
        { id: 'a', kind: 'plain' as const, display: '4', value: 4 },
        { id: 'b', kind: 'plain' as const, display: '9', value: 9 },
        { id: 'c', kind: 'plain' as const, display: '15', value: 15 },
      ],
    };
    const plain4 = {
      tiles: [...plain3.tiles, { id: 'd', kind: 'plain' as const, display: '20', value: 20 }],
    };
    const hardExpr5 = {
      tiles: [
        ...plain4.tiles,
        { id: 'e', kind: 'expression' as const, display: '75% of 120', value: 90 },
      ],
    };
    expect(resolveValueGridColumns(plain3)).toBe(3);
    expect(resolveValueGridColumns(plain4)).toBe(2);
    expect(resolveValueGridColumns(hardExpr5)).toBe(2);
    expect(tileFontSizeFor('75% of 120', 2)).toBeLessThanOrEqual(15);
    expect(tileFontSizeFor('12', 2)).toBeGreaterThan(tileFontSizeFor('75% of 120', 2));
  });
});
