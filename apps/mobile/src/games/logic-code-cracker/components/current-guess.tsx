/**
 * CurrentGuess — Refined Tabletop Active Guess Row for Code Cracker.
 *
 * Clean circular peg wells on a crisp 1px hairline board tray with an inviting
 * active-slot indicator, matte ceramic marbles (`PegSymbol`), and a clean
 * clear action.
 */
import { useEffect, useState } from 'react';
import { Animated, Platform, StyleSheet, Text, View } from 'react-native';

import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
import { usePrefersReducedMotion } from '@/components/game-ui';
import { Spacing } from '@/constants/theme';
import { testId } from '@/sdk';

import { COLOR_LIP_PALETTE, COLOR_NAMES, COLOR_PALETTE } from './color-picker';
import { GameButton } from './button';
import { PEG_SHAPE_NAMES, PegSymbol } from './peg-symbol';
import { useCodePegSize } from './use-code-peg-size';
import { GAME_ID } from '../types';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

export interface CurrentGuessProps {
  /** The colors currently selected (0-based indices). */
  currentGuess: readonly number[];
  /** Total code length (number of pegs). */
  codeLength: number;
  /** Whether to show the clear button. */
  showClear?: boolean;
  /** Callback when clear is pressed. */
  onClear?: () => void;
}

function CipherSlot({
  index,
  colorIndex,
  isActiveNext,
  pegSize,
}: {
  index: number;
  colorIndex: number | null;
  isActiveNext: boolean;
  pegSize: number;
}) {
  const t = useBrioTheme();
  const reducedMotion = usePrefersReducedMotion();
  const [popAnim] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (colorIndex === null || reducedMotion) {
      popAnim.setValue(1);
      return;
    }
    popAnim.setValue(0.84);
    const anim = Animated.spring(popAnim, {
      toValue: 1,
      stiffness: 340,
      damping: 20,
      useNativeDriver: USE_NATIVE_DRIVER,
    });
    anim.start();
    return () => {
      anim.stop();
    };
  }, [colorIndex, reducedMotion, popAnim]);

  const logicAccent = t.domains.logic;
  const radius = Math.round(pegSize / 2);
  const specW = Math.max(5, Math.round(pegSize * 0.14));
  const specH = Math.max(3, Math.round(pegSize * 0.09));

  const isFilled = colorIndex !== null;

  return (
    <Animated.View
      testID={testId(GAME_ID, 'guess-peg', String(index))}
      accessibilityLabel={
        isFilled
          ? `Slot ${index + 1}: ${COLOR_NAMES[colorIndex]} ${PEG_SHAPE_NAMES[colorIndex]}`
          : `Slot ${index + 1}: empty`
      }
      style={[
        styles.peg,
        isFilled
          ? {
              width: pegSize,
              height: pegSize,
              borderRadius: radius,
              backgroundColor: COLOR_PALETTE[colorIndex],
              borderWidth: 1,
              borderColor: COLOR_LIP_PALETTE[colorIndex],
              borderBottomWidth: 2,
              borderBottomColor: COLOR_LIP_PALETTE[colorIndex],
              transform: [{ scale: popAnim }],
            }
          : {
              width: pegSize,
              height: pegSize,
              borderRadius: radius,
              backgroundColor: isActiveNext ? logicAccent.soft : t.surfaceAlt,
              borderWidth: isActiveNext ? 1.5 : 1,
              borderColor: isActiveNext ? logicAccent.accent : t.border,
              transform: [{ scale: popAnim }],
            },
      ]}>
      {isFilled ? (
        <>
          <View
            style={[
              styles.specularDot,
              {
                pointerEvents: 'none',
                width: specW,
                height: specH,
                borderRadius: specH / 2,
              },
            ]}
          />
          <PegSymbol colorIndex={colorIndex} size={Math.round(pegSize * 0.48)} />
        </>
      ) : (
        <View
          style={[
            styles.emptyDot,
            {
              pointerEvents: 'none',
              backgroundColor: isActiveNext ? logicAccent.accent : t.inkMuted,
            },
            !isActiveNext && styles.emptyDotQuiet,
          ]}
        />
      )}
    </Animated.View>
  );
}

export function CurrentGuess({
  currentGuess,
  codeLength,
  showClear = false,
  onClear,
}: CurrentGuessProps) {
  const t = useBrioTheme();
  const { pegSize, onLayout } = useCodePegSize(codeLength);
  const logicAccent = t.domains.logic;
  const isFull = currentGuess.length === codeLength;

  return (
    <View style={styles.container} testID={testId(GAME_ID, 'current-guess')}>
      <View
        style={[
          styles.deductionTray,
          {
            backgroundColor: t.surface,
            borderColor: isFull ? hexAlpha(t.mint, 0.52) : t.border,
          },
        ]}>
        <View style={styles.stripMeta} importantForAccessibility="no-hide-descendants">
          <View
            style={[
              styles.countPill,
              {
                backgroundColor: isFull ? t.mintSoft : logicAccent.soft,
                borderColor: isFull ? hexAlpha(t.mint, 0.34) : logicAccent.softBorder,
              },
            ]}>
            <View
              style={[
                styles.statusDot,
                { backgroundColor: isFull ? t.mint : logicAccent.accent },
              ]}
            />
            <Text
              style={[
                styles.stripCount,
                { color: isFull ? t.mintText : logicAccent.softText },
              ]}>
              {currentGuess.length}/{codeLength}
            </Text>
          </View>
        </View>

        <View style={styles.pegs} onLayout={onLayout} testID={testId(GAME_ID, 'guess-pegs')}>
          {Array.from({ length: codeLength }, (_, i) => {
            const colorIndex = i < currentGuess.length ? currentGuess[i] : null;
            return (
              <CipherSlot
                key={i}
                index={i}
                colorIndex={colorIndex}
                isActiveNext={i === currentGuess.length}
                pegSize={pegSize}
              />
            );
          })}
        </View>
      </View>

      {showClear && currentGuess.length > 0 && onClear ? (
        <GameButton
          small
          variant="secondary"
          testID={testId(GAME_ID, 'clear-guess')}
          label="Clear"
          onPress={onClear}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    gap: Spacing.two,
    width: '100%',
  },
  deductionTray: {
    position: 'relative',
    width: '100%',
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: Spacing.three,
    paddingTop: 12,
    paddingBottom: 16,
    gap: 12,
    overflow: 'hidden',
  },
  stripMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  countPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 99,
    borderWidth: 1,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  stripCount: {
    fontFamily: BrioFonts.mono,
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  pegs: {
    flexDirection: 'row',
    gap: Spacing.two,
    width: '100%',
    justifyContent: 'center',
  },
  peg: {
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  specularDot: {
    position: 'absolute',
    top: 5,
    left: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.34)',
    transform: [{ rotate: '-20deg' }],
  },
  emptyDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  emptyDotQuiet: {
    opacity: 0.34,
  },
});
