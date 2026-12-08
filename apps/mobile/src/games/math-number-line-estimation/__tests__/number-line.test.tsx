/**
 * Number-line geometry guard (Campaign 076 certification defect): inside the
 * centered feedback card the line wrapper shrink-wrapped to its content and
 * collapsed the track (absolute-positioned children add no intrinsic width),
 * rendering the resolved line as a ~60px pill with squashed labels. The
 * wrapper must stretch to its container in every phase.
 */
import { describe, expect, it } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { testId } from '@/sdk';

import { NumberLine } from '../components/number-line';
import { GAME_ID } from '../types';

type NativeNode = {
  props: { testID?: string; style?: StyleProp<ViewStyle> };
  children?: (NativeNode | string)[];
};

function pathTo(node: NativeNode, id: string): NativeNode[] | undefined {
  if (node.props.testID === id) return [node];
  for (const child of node.children ?? []) {
    if (typeof child === 'string') continue;
    const path = pathTo(child, id);
    if (path) return [node, ...path];
  }
  return undefined;
}

/** First native box within the actual wrapping controls row, not the face. */
function submitLayout(tree: Awaited<ReturnType<typeof render>>) {
  const path = pathTo(tree.toJSON() as NativeNode, testId(GAME_ID, 'submit-estimate'));
  if (!path) throw new Error('Submit is missing');
  const controlsIndex = path.findIndex((node) => {
    const style = StyleSheet.flatten(node.props.style);
    return style?.flexDirection === 'row' && style.flexWrap === 'wrap';
  });
  if (controlsIndex < 0) throw new Error('Actual controls row is missing');
  return StyleSheet.flatten(path[controlsIndex + 1].props.style) ?? {};
}

describe('NumberLine geometry', () => {
  it('stretches the wrapper to its container instead of shrink-wrapping', async () => {
    await render(
      <NumberLine lineMin={0} lineMax={10} target={7} onEstimate={() => {}} />,
    );
    expect(screen.getByTestId(testId(GAME_ID, 'number-line-wrap'))).toHaveStyle({
      alignSelf: 'stretch',
    });
  });

  it('keeps Submit in its growing, constrained cell when choosing and committing a position', async () => {
    const submitted: number[] = [];
    const tree = await render(<NumberLine lineMin={0} lineMax={100} target={37}
      onEstimate={(value) => submitted.push(value)} width={300} />);
    const submit = () => screen.getByTestId(testId(GAME_ID, 'submit-estimate'));
    const expectedCell = { flexGrow: 1, maxWidth: '100%', minWidth: 120 };
    expect(submit().props.accessibilityState.disabled).toBe(true);
    expect(submitLayout(tree)).toMatchObject(expectedCell);
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'number-line')), { nativeEvent: { locationX: 150 } });
    expect(submit().props.accessibilityState.disabled).toBe(false);
    expect(submitLayout(tree)).toMatchObject(expectedCell);
    await fireEvent.press(submit());
    expect(submitted).toEqual([50]);
    expect(submit().props.accessibilityState.disabled).toBe(true);
    expect(submitLayout(tree)).toMatchObject(expectedCell);
  });

  it('AT-01: never renders a live percentage spoiler and hides decile ticks on Hard/Expert', async () => {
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

    expect(collectStrings(tree.toJSON()).join(' ')).not.toMatch(/%/);
    expect(screen.queryByTestId(testId(GAME_ID, 'ruler-ticks'))).toBeNull();

    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'number-line')), { nativeEvent: { locationX: 217 } });
    await fireEvent.press(screen.getByTestId(testId(GAME_ID, 'estimate-increase')));
    expect(screen.getByTestId(testId(GAME_ID, 'line-loupe'))).toBeTruthy();
    expect(collectStrings(tree.toJSON()).join(' ')).not.toMatch(/%/);
    expect(screen.getByTestId(testId(GAME_ID, 'selection-status'))).not.toHaveTextContent(/%/);
  });

  it('PR-19: reaches any Expert [250, 750] target within tolerance in <= 15 accessible actions', async () => {
    const lineMin = 250;
    const lineMax = 750;
    const span = lineMax - lineMin;
    const tolSpan = (2.5 / 100) * span; // 12.5 units on Expert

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

  it('renders the shaded tolerance band on reveal and decile ticks when showTicks is true', async () => {
    await render(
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
  });
});
