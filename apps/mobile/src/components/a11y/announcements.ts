import { AccessibilityInfo } from 'react-native';

export function announce(message: string): void {
  const text = message.trim();
  if (!text) {
    return;
  }
  AccessibilityInfo.announceForAccessibility(text);
}
