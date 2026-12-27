import { Platform } from 'react-native';

export type PlatformKind = 'ios' | 'android' | 'web';

export const platformKind: PlatformKind =
  Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : 'web';

export const isNativePlatform: boolean = platformKind !== 'web';

export const isWebPlatform: boolean = platformKind === 'web';

export function supportsHaptics(): boolean {
  if (isNativePlatform) {
    return true;
  }
  return supportsWebVibration();
}

export function supportsWebVibration(): boolean {
  if (!isWebPlatform || typeof window === 'undefined') {
    return false;
  }
  return typeof window.navigator !== 'undefined' && 'vibrate' in window.navigator;
}
