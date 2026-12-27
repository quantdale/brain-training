import type { ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

export interface KeyboardAvoidingConfig {
  behavior?: 'height' | 'padding' | 'position';
  keyboardVerticalOffset: number;
}

export function getKeyboardAvoidingConfig(keyboardVerticalOffset = 0): KeyboardAvoidingConfig {
  if (Platform.OS === 'ios') {
    return { behavior: 'padding', keyboardVerticalOffset };
  }
  return { behavior: undefined, keyboardVerticalOffset: 0 };
}

export interface KeyboardAvoidingAreaProps {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  keyboardVerticalOffset?: number;
  testID?: string;
}

export function KeyboardAvoidingArea({
  children,
  style,
  keyboardVerticalOffset = 0,
  testID,
}: KeyboardAvoidingAreaProps) {
  if (Platform.OS === 'ios') {
    return (
      <KeyboardAvoidingView
        style={style}
        testID={testID}
        {...getKeyboardAvoidingConfig(keyboardVerticalOffset)}>
        {children}
      </KeyboardAvoidingView>
    );
  }
  return (
    <View style={style} testID={testID}>
      {children}
    </View>
  );
}
