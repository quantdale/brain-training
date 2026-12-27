import { useState } from 'react';
import {
  StyleSheet,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { Fonts, Radii, Spacing, Typography } from '@/theme/tokens';
import { MIN_TOUCH_TARGET } from '@/components/a11y';
import { HAIRLINE } from './radius';
import { Tappable } from './tappable';
import { AppIcon } from './app-icon';

export interface TextFieldProps {
  label?: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  error?: string;
  hint?: string;
  onClear?: () => void;
  disabled?: boolean;
  testID?: string;
  accessibilityLabel?: string;
  autoFocus?: boolean;
  keyboardType?: TextInputProps['keyboardType'];
  returnKeyType?: TextInputProps['returnKeyType'];
  onSubmitEditing?: () => void;
  maxLength?: number;
}

export function TextField({
  label,
  value,
  onChangeText,
  placeholder,
  error,
  hint,
  onClear,
  disabled = false,
  testID,
  accessibilityLabel,
  autoFocus,
  keyboardType,
  returnKeyType,
  onSubmitEditing,
  maxLength,
}: TextFieldProps) {
  const theme = useTheme();
  const [focused, setFocused] = useState(false);
  const showClear = onClear !== undefined && value.length > 0 && !disabled;
  const borderColor = error ? theme.danger : focused ? theme.borderStrong : theme.border;
  const support = error ?? hint;

  return (
    <View style={styles.root}>
      {label ? <ThemedText type="label">{label}</ThemedText> : null}
      <View
        style={[
          styles.box,
          { backgroundColor: theme.surface, borderColor },
          disabled && styles.disabled,
        ]}>
        <TextInput
          testID={testID}
          accessibilityLabel={accessibilityLabel ?? label}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={theme.textMuted}
          editable={!disabled}
          autoFocus={autoFocus}
          keyboardType={keyboardType}
          returnKeyType={returnKeyType}
          onSubmitEditing={onSubmitEditing ? () => onSubmitEditing() : undefined}
          maxLength={maxLength}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={[styles.input, { color: theme.text }]}
        />
        {showClear ? (
          <Tappable
            accessibilityLabel={label ? `Clear ${label}` : 'Clear input'}
            onPress={onClear}
            feedback="tap"
            style={styles.clear}>
            <AppIcon name="close" size={18} />
          </Tappable>
        ) : null}
      </View>
      {support ? (
        <ThemedText type="caption" themeColor={error ? 'dangerText' : 'textSecondary'}>
          {support}
        </ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    rowGap: Spacing.one,
  },
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: Spacing.three,
    borderWidth: HAIRLINE,
    borderRadius: Radii.medium,
  },
  input: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    paddingVertical: Spacing.two,
    fontFamily: Fonts.sans,
    fontSize: Typography.body.size,
    lineHeight: Typography.body.lineHeight,
    fontWeight: Typography.body.weight,
  },
  clear: {
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: {
    opacity: 0.5,
  },
});
