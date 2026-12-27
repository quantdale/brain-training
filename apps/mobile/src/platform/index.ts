export {
  platformKind,
  isNativePlatform,
  isWebPlatform,
  supportsHaptics,
  supportsWebVibration,
} from './capabilities';
export type { PlatformKind } from './capabilities';

export {
  useWindowWidth,
  useIsCompactWidth,
  useIsWideWidth,
  useClampedContentWidth,
} from './layout';

export { getKeyboardAvoidingConfig, KeyboardAvoidingArea } from './keyboard';
export type { KeyboardAvoidingConfig, KeyboardAvoidingAreaProps } from './keyboard';

export { MIN_TOUCH_TARGET_SIZE, hitSlopToTouchTarget } from './touch';
