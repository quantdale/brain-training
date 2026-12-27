import { useEffect, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type { GestureResponderEvent } from 'react-native';

import { AppIcon } from '@/components/ui/app-icon';

import { testId } from '@/sdk';
import { Spacing } from '@/constants/theme';
import { MIN_TOUCH_TARGET, usePrefersReducedMotion } from '@/components/a11y';
import { useTheme } from '@/hooks/use-theme';

import { GAME_ID } from '../types';
import type { RoundOutcome, ValueOrderingRound } from '../types';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

export function rankOf(tileId: string, tappedIds: readonly string[]): number | null {
  const index = tappedIds.indexOf(tileId);
  return index === -1 ? null : index + 1;
}

export function resolveValueGridColumns(
  round: ValueOrderingRound,
  explicitColumns?: number,
): number {
  if (explicitColumns !== undefined) return explicitColumns;
  const hasExpressions = round.tiles.some((tile) => tile.kind === 'expression');
  return round.tiles.length === 4 || hasExpressions ? 2 : 3;
}

export function tileFontSizeFor(display: string, columns: number): number {
  const len = display.length;
  if (len <= 5) return columns <= 2 ? 22 : 20;
  if (len <= 8) return columns <= 2 ? 18 : 16;
  if (len <= 11) return columns <= 2 ? 15 : 13;
  return columns <= 2 ? 13 : 12;
}

export interface ValueGridProps {
  readonly round: ValueOrderingRound;
  readonly tappedIds: readonly string[];
  readonly disabled?: boolean;
  readonly onTapTile: (tileId: string, event?: GestureResponderEvent) => void;
  readonly columns?: number;
  readonly outcome?: RoundOutcome | null;
  readonly mistakeTileId?: string | null;
}

export function ValueGrid({
  round,
  tappedIds,
  disabled = false,
  onTapTile,
  columns,
  outcome = null,
  mistakeTileId = null,
}: ValueGridProps) {
  const theme = useTheme();
  const prefersReducedMotion = usePrefersReducedMotion();
  const [revealAnim] = useState(() => new Animated.Value(outcome !== null ? 1 : 0));

  useEffect(() => {
    if (outcome !== null) {
      if (prefersReducedMotion) {
        revealAnim.setValue(1);
        return;
      }
      revealAnim.setValue(0);
      const anim = Animated.timing(revealAnim, {
        toValue: 1,
        duration: 220,
        useNativeDriver: USE_NATIVE_DRIVER,
      });
      anim.start();
      return () => anim.stop();
    }
    revealAnim.setValue(0);
  }, [outcome, prefersReducedMotion, revealAnim]);

  const flipScaleY = revealAnim.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: [0.85, 1.04, 1],
  });

  const resolvedColumns = resolveValueGridColumns(round, columns);
  const tileColumns =
    resolvedColumns === 2 ? 47 : Math.floor(100 / resolvedColumns) - 2;
  const tileAspectRatio =
    resolvedColumns === 2 ? (round.tiles.length >= 5 ? 1.55 : 1.35) : 1;

  return (
    <View style={styles.grid} testID={testId(GAME_ID, 'value-grid')}>
      {round.tiles.map((tile) => {
        const rank = rankOf(tile.id, tappedIds);
        const locked = rank !== null;
        const tileTestID = testId(GAME_ID, 'tile', String(tile.value));
        const isMistake = outcome !== null && tile.id === mistakeTileId;
        const isCorrectPick = outcome !== null && locked && !isMistake;
        const verdictIcon = isCorrectPick ? 'check' : isMistake ? 'close' : null;
        const verdictFill =
          isCorrectPick ? theme.success : isMistake ? theme.danger : null;
        const verdictOn =
          isCorrectPick ? theme.successOn : isMistake ? theme.dangerOn : null;
        const borderColor =
          isCorrectPick ? theme.success : isMistake ? theme.danger : theme.border;
        const backgroundColor =
          outcome !== null
            ? isCorrectPick
              ? theme.successSoft
              : isMistake
                ? theme.dangerSoft
                : theme.surface
            : locked
              ? theme.accentSoft
              : theme.surface;
        const evalSuffix =
          outcome !== null && tile.kind === 'expression'
            ? `, equals ${tile.value}`
            : '';
        const accessibilityLabel =
          isCorrectPick
            ? `Correct pick: ${tile.display}${evalSuffix}, position ${rank} of ${round.tiles.length}`
            : isMistake
              ? `Wrong pick: ${tile.display}${evalSuffix}`
              : outcome !== null
                ? `Tile showing ${tile.display}${evalSuffix}, not placed`
                : `Tile showing ${tile.display}`;
        return (
          <Pressable
            key={tile.id}
            testID={tileTestID}
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel}
            accessibilityHint={outcome !== null ? undefined : 'Tap tiles from smallest to largest value.'}
            accessibilityState={{ disabled: disabled || locked || outcome !== null }}
            disabled={disabled || locked || outcome !== null}
            onPress={(event) => onTapTile(tile.id, event)}
            style={({ pressed }) => [
              styles.tile,
              {
                width: `${tileColumns}%`,
                aspectRatio: tileAspectRatio,
                borderColor,
                borderWidth: verdictIcon !== null ? 2 : 1,
              },
              {
                backgroundColor:
                  outcome === null && !locked && pressed ? theme.backgroundSelected : backgroundColor,
                opacity: (disabled && !locked && outcome === null) || (outcome !== null && !locked && !isMistake) ? 0.5 : 1,
              },
            ]}>
            <Text
              style={[
                styles.tileText,
                {
                  color: theme.text,
                  fontSize: tileFontSizeFor(tile.display, resolvedColumns),
                },
              ]}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
              numberOfLines={2}>
              {tile.display}
            </Text>
            {outcome !== null && tile.kind === 'expression' ? (
              <Animated.View
                pointerEvents="none"
                testID={testId(GAME_ID, 'tile-eval', tile.id)}
                style={[
                  styles.evalReveal,
                  {
                    backgroundColor: theme.backgroundElement,
                    opacity: revealAnim,
                    ...(prefersReducedMotion ? {} : { transform: [{ scaleY: flipScaleY }] }),
                  },
                ]}>
                <Text style={[styles.evalText, { color: theme.textSecondary }]}>
                  = {tile.value}
                </Text>
              </Animated.View>
            ) : null}
            {locked ? (
              <View
                pointerEvents="none"
                style={[
                  styles.rankBadge,
                  { backgroundColor: isCorrectPick ? theme.success : theme.math },
                ]}
                testID={testId(GAME_ID, 'tile-rank', String(rank))}>
                <Text style={[styles.rankText, { color: isCorrectPick ? theme.successOn : theme.mathOn }]}>{rank}</Text>
              </View>
            ) : null}
            {verdictIcon !== null && verdictFill !== null && verdictOn !== null ? (
              <View
                pointerEvents="none"
                testID={`${tileTestID}.verdict`}
                style={[styles.verdictBadge, { backgroundColor: verdictFill }]}
                importantForAccessibility="no-hide-descendants">
                <AppIcon name={verdictIcon} size={16} color={verdictOn} testID={`status-icon-${verdictIcon}`} />
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: Spacing.two,
  },
  tile: {
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
    gap: 4,
  },
  tileText: {
    fontSize: 20,
    fontWeight: '600',
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  evalReveal: {
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  evalText: {
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  rankBadge: {
    position: 'absolute',
    top: 4,
    right: 4,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  rankText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  verdictBadge: {
    position: 'absolute',
    top: 4,
    left: 4,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
});
