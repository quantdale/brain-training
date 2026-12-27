// INVARIANT: Keep as a leaf module so game-ui primitives import it without pulling @/components/a11y into a cycle; enforces Material 48dp / HIG 44pt minimum target.

import { Platform } from 'react-native';

export const MIN_TOUCH_TARGET = Platform.select({ android: 48, default: 44 });

export const MinTouchTarget = {
  minHeight: MIN_TOUCH_TARGET,
  justifyContent: 'center',
} as const;
