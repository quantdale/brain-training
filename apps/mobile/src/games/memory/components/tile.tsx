import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { GestureResponderEvent } from 'react-native';

import { testId } from '@/sdk';
import { AppIcon } from '@/components/ui/app-icon';
import { Radii } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { Spacing } from '@/theme/tokens';
import { MIN_TOUCH_TARGET } from '@/components/a11y';

import { GAME_ID } from '../types';

export type TileVisualState = 'idle' | 'revealed' | 'trail' | 'selected' | 'error';

export interface TileProps {
  index: number;
  visual: TileVisualState;
  disabled?: boolean;
  onPressTile?: (index: number, event: GestureResponderEvent) => void;
}

export const Tile = memo(function Tile({ index, visual, disabled = false, onPressTile }: TileProps) {
  const theme = useTheme();
  const tileTestID = testId(GAME_ID, 'tile', String(index));

  const backgroundColor =
    visual === 'revealed'
      ? theme.memory
      : visual === 'error'
        ? theme.danger
        : visual === 'selected' || visual === 'trail'
          ? theme.memorySoft
          : theme.surface;

  const borderColor =
    visual === 'revealed' || visual === 'trail'
      ? theme.memory
      : visual === 'selected'
        ? theme.success
        : visual === 'error'
          ? theme.danger
          : theme.border;

  const verdictIcon = visual === 'selected' ? 'check' : visual === 'error' ? 'close' : null;
  const verdictFill = visual === 'selected' ? theme.success : visual === 'error' ? theme.danger : null;
  const verdictOn =
    visual === 'selected' ? theme.successOn : visual === 'error' ? theme.dangerOn : null;

  const accessibilityLabel =
    visual === 'revealed'
      ? `Lit: Tile ${index + 1}`
      : visual === 'selected'
        ? `Correct: Tile ${index + 1}`
        : visual === 'error'
          ? `Wrong pick: Tile ${index + 1}`
          : `Tile ${index + 1}`;

  const accessibilityState =
    visual === 'revealed'
      ? { disabled, selected: false, busy: true }
      : { disabled, selected: visual === 'selected' };

  return (
    <Pressable
      testID={tileTestID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={accessibilityState}
      disabled={disabled}
      onPress={onPressTile ? (event) => onPressTile(index, event) : undefined}
      style={({ pressed }) => [
        styles.tile,
        { backgroundColor, borderColor },
        visual === 'revealed' && styles.litTile,
        pressed && styles.pressed,
      ]}>
      {visual === 'revealed' ? (
        <View
          testID={`${tileTestID}.glow`}
          style={[styles.litCore, { backgroundColor: theme.memoryOn }]}
          importantForAccessibility="no-hide-descendants"
        />
      ) : visual === 'trail' ? (
        <View
          testID={`${tileTestID}.trail`}
          style={[styles.trailPip, { backgroundColor: theme.memory }]}
          importantForAccessibility="no-hide-descendants"
        />
      ) : null}

      {verdictIcon !== null && verdictFill !== null && verdictOn !== null ? (
        <View
          testID={`${tileTestID}.verdict`}
          style={[styles.verdict, { backgroundColor: verdictFill }]}
          importantForAccessibility="no-hide-descendants">
          <AppIcon name={verdictIcon} color={verdictOn} size={12} />
        </View>
      ) : null}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  tile: {
    aspectRatio: 1,
    borderRadius: Radii.medium,
    borderWidth: 1.5,
    minHeight: MIN_TOUCH_TARGET,
    minWidth: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  litTile: {
    borderWidth: 2,
  },
  litCore: {
    width: 14,
    height: 14,
    borderRadius: Radii.pill,
    opacity: 0.92,
  },
  trailPip: {
    width: 8,
    height: 8,
    borderRadius: Radii.pill,
    opacity: 0.65,
  },
  verdict: {
    position: 'absolute',
    top: Spacing.one,
    right: Spacing.one,
    width: Spacing.four,
    height: Spacing.four,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.85,
  },
});
