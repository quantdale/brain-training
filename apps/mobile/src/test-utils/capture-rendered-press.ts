import { screen } from '@testing-library/react-native';
import type { GestureResponderEvent } from 'react-native';

/** Capture the rendered handler so tests can deliver an already queued event. */
export function captureRenderedPress(testID: string): (event?: GestureResponderEvent) => void {
  let fiber = screen.getByTestId(testID).unstable_fiber;
  while (fiber !== null) {
    if (typeof fiber.memoizedProps?.onPress === 'function') {
      return fiber.memoizedProps.onPress as (event?: GestureResponderEvent) => void;
    }
    fiber = fiber.return;
  }
  throw new Error(`Missing rendered press handler: ${testID}`);
}
