import type { Insets } from 'react-native';
import { MIN_TOUCH_TARGET } from '@/components/a11y';

export const MIN_TOUCH_TARGET_SIZE: number = MIN_TOUCH_TARGET;

export function hitSlopToTouchTarget(renderedSize: number): Insets | null {
  const deficit = MIN_TOUCH_TARGET_SIZE - renderedSize;
  if (deficit <= 0) {
    return null;
  }
  const slop = Math.ceil(deficit / 2);
  return { top: slop, bottom: slop, left: slop, right: slop };
}
