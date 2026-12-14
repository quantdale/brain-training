/**
 * CurrentGuess — recessed architectural cipher slots inside an obsidian vault strip.
 *
 * Shows deep recessed empty wells with a phosphor-lime active-slot indicator,
 * gleaming beveled enamel tokens with spring pop-in when filled, and a clear
 * action when digits/tokens are queued.
 */
import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { usePrefersReducedMotion } from '@/components/game-ui';
import { Fonts, Radii, Spacing } from '@/constants/theme';
import { useCortexTheme } from '@/reboot/theme';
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
  const p = useCortexTheme();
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
      friction: 6,
      tension: 280,
      useNativeDriver: true,
    });
    anim.start();
    return () => {
      anim.stop();
    };
  }, [colorIndex, reducedMotion, popAnim]);

  const radius = Math.round(pegSize / 2);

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
            colorIndex !== null ? COLOR_PALETTE[colorIndex] : p.stageRaised,
          borderColor:
            colorIndex !== null
              ? 'rgba(255, 255, 255, 0.42)'
              : isActiveNext
                ? p.phosphor
                : p.stageBorder,
          borderWidth: colorIndex !== null || isActiveNext ? 2 : 1.5,
          transform: [{ scale: popAnim }],
        },
      ]}>
      {colorIndex !== null ? (
        <>
          <View
            style={[styles.specularRing, { borderRadius: Math.max(0, radius - 2) }]}
            pointerEvents="none"
          />
          <View style={styles.glossArc} pointerEvents="none" />
          <PegSymbol colorIndex={colorIndex} size={Math.round(pegSize * 0.55)} />
        </>
      ) : (
        <View
          style={[
            styles.emptyDot,
            { backgroundColor: isActiveNext ? p.phosphor : p.stageBorder },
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
  const p = useCortexTheme();
  const { pegSize, onLayout } = useCodePegSize(codeLength);

  return (
    <View style={styles.container} testID={testId(GAME_ID, 'current-guess')}>
      <View
        style={[
          styles.vaultStrip,
          { backgroundColor: p.stage, borderColor: p.stageBorder },
        ]}>
        <View style={styles.stripHeader} importantForAccessibility="no-hide-descendants">
          <View style={styles.headerLeft}>
            <View
              style={[
                styles.statusDot,
                {
                  backgroundColor:
                    currentGuess.length === codeLength ? p.phosphor : p.brass,
                },
              ]}
            />
            <Text style={[styles.stripLabel, { color: p.stageMuted }]}>
              ACTIVE CIPHER
            </Text>
          </View>
          <Text style={[styles.stripCount, { color: p.stageMuted }]}>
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
  vaultStrip: {
    width: '100%',
    borderRadius: Radii.large,
    borderWidth: 1.5,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.three,
    gap: Spacing.two,
  },
  stripHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.oneHalf,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  stripLabel: {
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.6,
  },
  stripCount: {
    fontFamily: Fonts.mono,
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
  specularRing: {
    position: 'absolute',
    top: 2,
    right: 2,
    bottom: 2,
    left: 2,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.24)',
  },
  glossArc: {
    position: 'absolute',
    top: 3,
    left: 8,
    right: 8,
    height: 5,
    borderRadius: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.26)',
  },
  emptyDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
});
