import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { GestureResponderEvent } from 'react-native';
import { createRng, testId } from '@/sdk';
import { Tutorial, TUTORIAL_DEMO_SEED } from '../components/tutorial';
import { GAME_ID } from '../types';
import { generateRound } from '../generator';
function round(attempt = 0) {
  return generateRound({ rng: createRng(TUTORIAL_DEMO_SEED), roundIndex: attempt, optionsCount: 4,
    minWordLength: 4, maxWordLength: 8, prevAnswer: null });
}
function capture(part: string) {
  let fiber = screen.getByTestId(testId(GAME_ID, part)).unstable_fiber;
  while (fiber !== null) {
    const onPress = fiber.memoizedProps?.onPress;
    if (typeof onPress === 'function') return onPress as (event?: GestureResponderEvent) => void;
    fiber = fiber.return;
  }
  throw new Error('Missing actual native callback: ' + part);
}
async function press(part: string) { await fireEvent.press(screen.getByTestId(testId(GAME_ID, part))); }
function nativeInput() { return { nativeEvent: {} } as GestureResponderEvent; }
function tileOrderFor(scrambled: string, target: string): number[] {
  const used = new Set<number>();
  const order: number[] = [];
  for (const ch of target) {
    const idx = scrambled.split('').findIndex((c, i) => c === ch && !used.has(i));
    used.add(idx);
    order.push(idx);
  }
  return order;
}
async function spellTutorialWord(attempt = 0, wrong = false) {
  const r = round(attempt);
  const order = wrong
    ? r.scrambled.split('').map((_, i) => i) // scrambled is guaranteed != answer
    : tileOrderFor(r.scrambled, r.answer);
  for (const idx of order) {
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'tutorial', 'letter-tile', String(idx))));
  }
}
async function solve() {
  await press('tutorial-next');
  await spellTutorialWord(0, false);
  await press('tutorial-submit');
}
describe('tutorial native input ownership', () => {
  afterEach(() => { jest.restoreAllMocks(); });

  it('preserves normal public controls through a single completion', async () => {
    const complete = jest.fn();
    await render(<Tutorial onComplete={complete} />);
    await solve();
    await press('tutorial-done');
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it('completes only once even before the parent unmounts the tutorial', async () => {
    const complete = jest.fn();
    await render(<Tutorial onComplete={complete} />);
    await solve();
    const done = capture('tutorial-done');
    await act(async () => { done(nativeInput()); done(nativeInput()); });
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it('skips only once and retires a queued intro control', async () => {
    const skip = jest.fn();
    await render(<Tutorial onComplete={jest.fn()} onSkip={skip} />);
    const next = capture('tutorial-next');
    const oldSkip = capture('tutorial-skip');
    await act(async () => { oldSkip(nativeInput()); oldSkip(nativeInput()); next(nativeInput()); });
    expect(skip).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId(testId(GAME_ID, 'tutorial-demo-status'))).toBeNull();
  });

  it('retires completion after the tutorial unmounts', async () => {
    const complete = jest.fn();
    const tree = await render(<Tutorial onComplete={complete} />);
    await solve();
    const old = capture('tutorial-done');
    await tree.unmount();
    await act(async () => old(nativeInput()));
    expect(complete).not.toHaveBeenCalled();
  });

  it('keeps the first submission when two native submit callbacks arrive in one batch', async () => {
    await render(<Tutorial onComplete={jest.fn()} />);
    await press('tutorial-next');
    await spellTutorialWord(0, true);
    const submit = capture('tutorial-submit');
    await act(async () => { submit(nativeInput()); submit(nativeInput()); });
    expect(screen.queryByTestId(testId(GAME_ID, 'tutorial-done'))).toBeNull();
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-retry'))).toBeOnTheScreen();
  });

  it('retires the old attempt after retry and accepts the new displayed answer', async () => {
    await render(<Tutorial onComplete={jest.fn()} />);
    await press('tutorial-next');
    await spellTutorialWord(0, true);
    const oldSubmit = capture('tutorial-submit');
    await press('tutorial-submit');
    await press('tutorial-retry');
    await act(async () => oldSubmit(nativeInput()));
    expect(screen.queryByTestId(testId(GAME_ID, 'tutorial-done'))).toBeNull();
    await spellTutorialWord(1, false);
    await press('tutorial-submit');
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-done'))).toBeOnTheScreen();
  });

  it('rejects a physical delivery reused on a fresh attempt while a new delivery works', async () => {
    await render(<Tutorial onComplete={jest.fn()} />);
    await press('tutorial-next');
    await spellTutorialWord(0, true);
    const wrongSubmit = capture('tutorial-submit');
    const event = nativeInput();
    await act(async () => wrongSubmit(event));
    await press('tutorial-retry');
    await spellTutorialWord(1, false);
    const freshSubmit = capture('tutorial-submit');
    await act(async () => freshSubmit(event));
    expect(screen.queryByTestId(testId(GAME_ID, 'tutorial-done'))).toBeNull();
    await act(async () => freshSubmit(nativeInput()));
    expect(screen.getByTestId(testId(GAME_ID, 'tutorial-done'))).toBeOnTheScreen();
  });

});
