/**
 * CurrentGuess — PRISM Obsidian-Cyan Deduction Strip for Code Cracker.
 *
 * Recessed circular glass wells with a luminous Optical Cyan (`#22D3EE`)
 * active-slot ring, spring-popped luminous crystal orbs (with specular
 * highlight dot + `PegSymbol`), and a clean clear action when tokens are queued.
 */
import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { usePrefersReducedMotion } from '@/components/game-ui';
import { Colors, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { PRISM_DARK, PRISM_LIGHT, PrismFonts, hexAlpha } from '@/prism/theme';
import { testId } from '@/sdk';

import { COLOR_NAMES, COLOR_PALETTE } from './color-picker';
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

const OBSIDIAN_CYAN = '#22D3EE';
const CYAN_LIGHT = '#0891B2';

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
  const theme = useTheme();
  const p = theme.background === Colors.dark.background ? PRISM_DARK : PRISM_LIGHT;
  const reducedMotion = usePrefersReducedMotion();
  const popAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (colorIndex === null || reducedMotion) {
      popAnim.setValue(1);
      return;
    }
    popAnim.setValue(0.76);
    const anim = Animated.spring(popAnim, {
      toValue: 1,
      friction: 5.8,
      tension: 280,
      useNativeDriver: true,
    });
    anim.start();
    return () => {
      anim.stop();
    };
  }, [colorIndex, reducedMotion, popAnim]);

  const cyan = p.dark ? OBSIDIAN_CYAN : CYAN_LIGHT;
  const radius = Math.round(pegSize / 2);
  const specSize = Math.max(5, Math.round(pegSize * 0.15));

  return (
    <Animated.View
      testID={testId(GAME_ID, 'guess-peg', String(index))}
      accessibilityLabel={
        colorIndex !== null
          ? `Slot ${index + 1}: ${COLOR_NAMES[colorIndex]} ${PEG_SHAPE_NAMES[colorIndex]}`
          : `Slot ${index + 1}: empty`
      }
      style={[
        styles.peg,
        {
          width: pegSize,
          height: pegSize,
          borderRadius: radius,
          backgroundColor:
            colorIndex !== null
              ? COLOR_PALETTE[colorIndex]
              : isActiveNext
                ? hexAlpha(cyan, p.dark ? 0.12 : 0.08)
                : p.dark
                  ? '#12151E'
                  : p.surfaceRaised,
          borderColor:
            colorIndex !== null
              ? 'rgba(255, 255, 255, 0.42)'
              : isActiveNext
                ? cyan
                : p.hairline,
          borderWidth: colorIndex !== null || isActiveNext ? 1.5 : 1,
          transform: [{ scale: popAnim }],
        },
      ]}>
      {colorIndex !== null ? (
        <>
          <View
            style={[styles.refractiveRim, { borderRadius: Math.max(0, radius - 2) }]}
            pointerEvents="none"
          />
          <View
            style={[
              styles.specularDot,
              {
                width: specSize,
                height: specSize,
                borderRadius: specSize / 2,
              },
            ]}
            pointerEvents="none"
          />
          <PegSymbol colorIndex={colorIndex} size={Math.round(pegSize * 0.52)} />
        </>
      ) : (
        <View
          style={[
            styles.emptyDot,
            { backgroundColor: isActiveNext ? cyan : p.inkMuted },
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
  const theme = useTheme();
  const p = theme.background === Colors.dark.background ? PRISM_DARK : PRISM_LIGHT;
  const { pegSize, onLayout } = useCodePegSize(codeLength);
  const cyan = p.dark ? OBSIDIAN_CYAN : CYAN_LIGHT;
  const isFull = currentGuess.length === codeLength;

  return (
    <View style={styles.container} testID={testId(GAME_ID, 'current-guess')}>
      <View
        style={[
          styles.deductionStrip,
          {
            backgroundColor: p.surface,
            borderColor: isFull ? hexAlpha(cyan, 0.55) : p.hairline,
          },
        ]}>
        {/* Whisper-thin optical cyan top glint */}
        <View
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.topGlint,
            { backgroundColor: hexAlpha(cyan, isFull ? 0.72 : 0.28) },
          ]}
        />

        <View style={styles.stripMeta} importantForAccessibility="no-hide-descendants">
          <View style={[styles.statusDot, { backgroundColor: isFull ? p.emerald : cyan }]} />
          <Text style={[styles.stripCount, { color: p.inkSecondary }]}>
            {currentGuess.length}/{codeLength}
          </Text>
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
  deductionStrip: {
    position: 'relative',
    width: '100%',
    borderRadius: 22,
    borderWidth: 1,
    paddingHorizontal: Spacing.three,
    paddingTop: 12,
    paddingBottom: 16,
    gap: 10,
    overflow: 'hidden',
  },
  topGlint: {
    position: 'absolute',
    top: 0,
    left: 32,
    right: 32,
    height: 1.5,
    borderRadius: 1,
  },
  stripMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  stripCount: {
    fontFamily: PrismFonts.mono,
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
  refractiveRim: {
    position: 'absolute',
    top: 2,
    right: 2,
    bottom: 2,
    left: 2,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.24)',
  },
  specularDot: {
    position: 'absolute',
    top: 5,
    left: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.8)',
  },
  emptyDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  emptyDotQuiet: {
    opacity: 0.32,
  },
});
