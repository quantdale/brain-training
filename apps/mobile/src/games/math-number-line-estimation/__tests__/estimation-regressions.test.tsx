import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { NumberLine } from '../components/number-line';
import NumberLineScreen from '../screen';
import { GAME_ID } from '../types';
import { createFakeClock, createInMemoryTutorialStore, testId } from '@/sdk';

jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn(), navigate: jest.fn() }) }));
beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

describe('Number Line actual estimation task', () => {
  it('plays from the numeric target actually shown to the player and reveals its position only after submit', async () => {
    const store = createInMemoryTutorialStore();
    store.setTutorialState(GAME_ID, { completed: true, replayRequested: false, version: '1.0.0' });
    await render(<NumberLineScreen clock={createFakeClock(0)} tutorialStore={store} sessionSeed="observed-target" numberLineWidth={300} />);
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'start')));
    const displayedTarget = Number(screen.getByTestId(testId(GAME_ID, 'target-value')).props.children);
    const displayedMin = Number(screen.getByTestId(testId(GAME_ID, 'line-label-min')).props.children);
    const displayedMax = Number(screen.getByTestId(testId(GAME_ID, 'line-label-max')).props.children);
    const fraction = (displayedTarget - displayedMin) / (displayedMax - displayedMin);
    expect(screen.queryByTestId(testId(GAME_ID, 'line-flag'))).toBeNull();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'number-line')), { nativeEvent: { locationX: fraction * 300 } });
    expect(screen.queryByTestId(testId(GAME_ID, 'line-flag'))).toBeNull();
    expect(screen.queryByTestId(testId(GAME_ID, 'round-hit'))).toBeNull();
    expect(screen.getByTestId(testId(GAME_ID, 'line-selection'))).toBeTruthy();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'submit-estimate')));
    expect(screen.getByTestId(testId(GAME_ID, 'round-hit'))).toBeTruthy();
    expect(screen.getByTestId(testId(GAME_ID, 'line-flag'))).toHaveStyle({ left: `${fraction * 100}%` });
    expect(screen.getByTestId(testId(GAME_ID, 'reveal'))).toHaveTextContent(`The target was ${displayedTarget}. You estimated ${displayedTarget}.`);
  });

  it('provides adjustable actions, a position value and a single explicit commit', async () => {
    const onEstimate = jest.fn();
    await render(<NumberLine lineMin={0} lineMax={100} target={37} onEstimate={onEstimate} width={300} />);
    const line = () => screen.getByTestId(testId(GAME_ID, 'number-line'));
    expect(line()).toHaveStyle({ height: 48 });
    expect(line().props.accessibilityValue).toEqual(expect.objectContaining({ min: 0, max: 100, now: 50 }));
    await fireEvent(line(), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(line().props.accessibilityValue.now).toBe(51);
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'estimate-decrease')));
    expect(line().props.accessibilityValue.now).toBe(50);
    expect(onEstimate).not.toHaveBeenCalled();
    await fireEvent(line(), 'accessibilityAction', { nativeEvent: { actionName: 'activate' } });
    await fireEvent(line(), 'accessibilityAction', { nativeEvent: { actionName: 'activate' } });
    expect(onEstimate).toHaveBeenCalledTimes(1);
    expect(onEstimate).toHaveBeenCalledWith(50);
  });

  it('keeps paused adjustments and commit disabled', async () => {
    const onEstimate = jest.fn();
    await render(<NumberLine lineMin={0} lineMax={100} target={37} onEstimate={onEstimate} width={300} disabled />);
    await fireEvent(screen.getByTestId(testId(GAME_ID, 'number-line')), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'estimate-increase')));
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'submit-estimate')));
    expect(screen.queryByTestId(testId(GAME_ID, 'line-selection'))).toBeNull();
    expect(onEstimate).not.toHaveBeenCalled();
  });

  it('never renders the exact target flag during live estimation', async () => {
    await render(<NumberLine lineMin={0} lineMax={100} target={37} onEstimate={() => {}} width={300} />);
    expect(screen.queryByTestId(testId(GAME_ID, 'line-flag'))).toBeNull();
  });

  it('shows a numeric target while withholding its position until feedback', async () => {
    await render(<NumberLine lineMin={0} lineMax={100} target={37} onEstimate={() => {}} width={300} />);
    expect(screen.getByText('37')).toBeTruthy();
    expect(screen.queryByTestId(testId(GAME_ID, 'line-flag'))).toBeNull();
  });

  it('keeps a tap adjustable and commits only through the reachable submit action', async () => {
    const onEstimate = jest.fn();
    await render(<NumberLine lineMin={0} lineMax={100} target={37} onEstimate={onEstimate} width={300} />);
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'number-line')), { nativeEvent: { locationX: 150 } });
    expect(onEstimate).not.toHaveBeenCalled();
    expect(screen.getByTestId(testId(GAME_ID, 'line-loupe'))).toBeTruthy();
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'submit-estimate')));
    expect(onEstimate).toHaveBeenCalledWith(50);
  });

  it('AT-01: never exposes a live percentage spoiler before submission', async () => {
    const tree = await render(
      <NumberLine lineMin={250} lineMax={750} target={612} onEstimate={() => {}} width={300} showTicks={false} />,
    );
    const collectStrings = (node: unknown): string[] => {
      if (typeof node === 'string') return [node];
      if (!node || typeof node !== 'object') return [];
      const rec = node as { props?: { accessibilityValue?: { text?: string } }; children?: unknown[] };
      const out: string[] = [];
      if (typeof rec.props?.accessibilityValue?.text === 'string') {
        out.push(rec.props.accessibilityValue.text);
      }
      for (const child of rec.children ?? []) {
        out.push(...collectStrings(child));
      }
      return out;
    };

    // Before tapping/selecting: zero `%` anywhere in rendered text or a11y value text.
    expect(collectStrings(tree.toJSON()).join(' ')).not.toMatch(/%/);
    expect(screen.queryByTestId(testId(GAME_ID, 'ruler-ticks'))).toBeNull();

    // After placing and stepping: still zero `%` anywhere!
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'number-line')), { nativeEvent: { locationX: 217 } });
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'estimate-increase')));
    expect(collectStrings(tree.toJSON()).join(' ')).not.toMatch(/%/);
    expect(screen.getByTestId(testId(GAME_ID, 'selection-status'))).not.toHaveTextContent(/%/);
  });

  it('PR-19: reaches any Expert [250, 750] target within tolerance in at most 15 accessible actions', async () => {
    const lineMin = 250;
    const lineMax = 750;
    const span = lineMax - lineMin;
    const tolSpan = (2.5 / 100) * span; // 12.5 units on Expert

    // Verify key extreme and interior targets through real accessible button presses.
    for (const target of [275, 313, 442, 500, 618, 725]) {
      const submitted: number[] = [];
      const view = await render(
        <NumberLine
          lineMin={lineMin}
          lineMax={lineMax}
          target={target}
          onEstimate={(v) => submitted.push(v)}
          width={300}
          showTicks={false}
        />,
      );
      const targetFraction = (target - lineMin) / span;
      let current = 0.5;
      let actions = 0;

      // Coarse steps (±10%) while remaining error > 5%.
      while (Math.abs(targetFraction - current) > 0.05 + 1e-9) {
        if (targetFraction > current) {
          await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'estimate-increase-coarse')));
          current = Math.min(1, Number((current + 0.1).toFixed(6)));
        } else {
          await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'estimate-decrease-coarse')));
          current = Math.max(0, Number((current - 0.1).toFixed(6)));
        }
        actions += 1;
      }

      // Fine steps (±1%) while remaining error > 0.5%.
      while (Math.abs(targetFraction - current) > 0.005 + 1e-9) {
        if (targetFraction > current) {
          await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'estimate-increase')));
          current = Math.min(1, Number((current + 0.01).toFixed(6)));
        } else {
          await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'estimate-decrease')));
          current = Math.max(0, Number((current - 0.01).toFixed(6)));
        }
        actions += 1;
      }

      // If target was exactly at midpoint (0 steps), nudge once + back or press fine once?
      // At midpoint (500), 1 fine step (+5) is still well within 12.5 tolerance, so press once to place!
      if (actions === 0) {
        await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'estimate-increase')));
        actions += 1;
      }

      await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'submit-estimate')));
      actions += 1;

      expect(actions).toBeLessThanOrEqual(15);
      expect(submitted).toHaveLength(1);
      expect(Math.abs(submitted[0] - target)).toBeLessThanOrEqual(tolSpan);
      await view.unmount();
    }
  });

  it('renders the tolerance band on reveal and hides decile ticks only when showTicks is false', async () => {
    const view = await render(
      <NumberLine
        lineMin={0}
        lineMax={100}
        target={50}
        onEstimate={() => {}}
        estimate={52}
        outcome="hit"
        tolerancePct={6}
        width={300}
        showTicks
      />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'tolerance-band'))).toBeTruthy();
    expect(screen.getByTestId(testId(GAME_ID, 'ruler-ticks'))).toBeTruthy();
    await view.unmount();
  });
});
