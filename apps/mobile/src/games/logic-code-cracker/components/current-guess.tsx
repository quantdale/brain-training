/**
 * CurrentGuess — BRIO 3D Tabletop Active Guess Row for Code Cracker.
 *
 * Clean recessed circular peg wells on a tactile keycap tray (`borderBottomWidth: 4`)
 * with an inviting active-slot highlight, spring-popped glossy 3D color marbles
 * (specular shine dot + beveled bottom lip + `PegSymbol`), and a clean clear action.
 */
import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { BrioFonts, hexAlpha, useBrioTheme } from '@/brio/theme';
import { usePrefersReducedMotion } from '@/components/game-ui';
import { Spacing } from '@/constants/theme';
import { testId } from '@/sdk';

import { COLOR_LIP_PALETTE, COLOR_NAMES, COLOR_PALETTE } from './color-picker';
import { GameButton } from './button';
import { PEG_SHAPE_NAMES, PegSymbol } from './peg-symbol';
import { useCodePegSize } from './use-code-peg-size';
import { GAME_ID } from '../types';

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
  const popAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (colorIndex === null || reducedMotion) {
      popAnim.setValue(1);
      return;
    }
    popAnim.setValue(0.74);
    const anim = Animated.spring(popAnim, {
      toValue: 1,
      stiffness: 340,
      damping: 16,
      useNativeDriver: true,
    });
    anim.start();
    return () => {
      anim.stop();
    };
  }, [colorIndex, reducedMotion, popAnim]);

  const logicAccent = t.domains.logic;
  const radius = Math.round(pegSize / 2);
  const specW = Math.max(6, Math.round(pegSize * 0.18));
  const specH = Math.max(4, Math.round(pegSize * 0.13));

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
              borderWidth: 1.5,
              borderColor: 'rgba(255, 255, 255, 0.42)',
              borderBottomWidth: 3.5,
              borderBottomColor: COLOR_LIP_PALETTE[colorIndex],
              transform: [{ scale: popAnim }],
            }
          : {
              width: pegSize,
              height: pegSize,
              borderRadius: radius,
              backgroundColor: isActiveNext ? logicAccent.soft : t.surfaceAlt,
              borderWidth: isActiveNext ? 2 : 1.5,
              borderTopWidth: isActiveNext ? 2 : 3,
              borderColor: isActiveNext ? logicAccent.accent : t.border,
              borderTopColor: isActiveNext ? logicAccent.accent : t.cardLip,
              transform: [{ scale: popAnim }],
            },
      ]}>
      {isFilled ? (
        <>
          <View
            style={[
              styles.domeSheen,
              {
                height: Math.max(8, Math.round(pegSize * 0.3)),
                borderRadius: radius,
              },
            ]}
            pointerEvents="none"
          />
          <View
            style={[
              styles.specularDot,
              {
                width: specW,
                height: specH,
                borderRadius: specH / 2,
              },
            ]}
            pointerEvents="none"
          />
          <View style={styles.lowerShade} pointerEvents="none" />
          <PegSymbol colorIndex={colorIndex} size={Math.round(pegSize * 0.5)} />
        </>
      ) : (
        <View
          style={[
            styles.emptyDot,
            { backgroundColor: isActiveNext ? logicAccent.accent : t.inkMuted },
            !isActiveNext && styles.emptyDotQuiet,
          ]}
          pointerEvents="none"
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
            borderColor: isFull ? hexAlpha(t.mint, 0.72) : t.border,
            borderBottomColor: isFull ? t.mintLip : t.cardLip,
          },
        ]}>
        {/* Crisp top inner edge highlight */}
        <View
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.topHighlight,
            {
              backgroundColor: isFull
                ? hexAlpha(t.mint, 0.55)
                : t.dark
                  ? 'rgba(255, 255, 255, 0.08)'
                  : 'rgba(255, 255, 255, 0.9)',
            },
          ]}
        />

        <View style={styles.stripMeta} importantForAccessibility="no-hide-descendants">
          <View
            style={[
              styles.countPill,
              {
                backgroundColor: isFull ? t.mintSoft : logicAccent.soft,
                borderColor: isFull ? hexAlpha(t.mint, 0.4) : logicAccent.softBorder,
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
    borderRadius: 24,
    borderWidth: 1.5,
    borderBottomWidth: 4,
    paddingHorizontal: Spacing.three,
    paddingTop: 12,
    paddingBottom: 16,
    gap: 12,
    overflow: 'hidden',
  },
  topHighlight: {
    position: 'absolute',
    top: 1,
    left: 24,
    right: 24,
    height: 2,
    borderRadius: 99,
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
    fontWeight: '800',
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
  domeSheen: {
    position: 'absolute',
    top: 2,
    left: 5,
    right: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
  },
  specularDot: {
    position: 'absolute',
    top: 5,
    left: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.86)',
    transform: [{ rotate: '-20deg' }],
  },
  lowerShade: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 8,
    backgroundColor: 'rgba(0, 0, 0, 0.14)',
  },
  emptyDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  emptyDotQuiet: {
    opacity: 0.34,
  },
});
