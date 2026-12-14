/**
 * SecretReveal — dramatic Vault Unlocked / Cipher Revealed banner for Code Cracker.
 *
 * Shown during the roundResult phase to reveal the secret code as gleaming
 * beveled enamel tokens inside a brass-trimmed obsidian showcase.
 */
import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { usePrefersReducedMotion } from '@/components/game-ui';
import { Fonts, Radii, Spacing } from '@/constants/theme';
import { useCortexTheme } from '@/reboot/theme';
import { testId } from '@/sdk';

import { COLOR_NAMES, COLOR_PALETTE } from './color-picker';
import { PEG_SHAPE_NAMES, PegSymbol } from './peg-symbol';
import { useCodePegSize } from './use-code-peg-size';
import { GAME_ID } from '../types';

export interface SecretRevealProps {
  /** The secret code to reveal. */
  secretCode: readonly number[];
}

export function SecretReveal({ secretCode }: SecretRevealProps) {
  const p = useCortexTheme();
  const reducedMotion = usePrefersReducedMotion();
  const { pegSize, onLayout } = useCodePegSize(secretCode.length);
  const revealAnim = useRef(new Animated.Value(reducedMotion ? 1 : 0)).current;

  useEffect(() => {
    if (reducedMotion) {
      revealAnim.setValue(1);
      return;
    }
    revealAnim.setValue(0);
    const anim = Animated.spring(revealAnim, {
      toValue: 1,
      friction: 7,
      tension: 180,
      useNativeDriver: true,
    });
    anim.start();
    return () => {
      anim.stop();
    };
  }, [secretCode, reducedMotion, revealAnim]);

  const scale = revealAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.92, 1],
  });

  const radius = Math.round(pegSize / 2);

  return (
    <Animated.View
      style={[
        styles.banner,
        {
          backgroundColor: p.stage,
          borderColor: p.brass,
          opacity: revealAnim,
          transform: [{ scale }],
        },
      ]}
      testID={testId(GAME_ID, 'secret-reveal')}>
      {/* Top brass vault accent rail */}
      <View style={[styles.topRail, { backgroundColor: p.brass }]} pointerEvents="none" />

      <View style={styles.headerBlock}>
        <View style={styles.eyebrowRow}>
          <View style={[styles.eyebrowDot, { backgroundColor: p.brass }]} />
          <Text style={[styles.eyebrow, { color: p.brass }]}>
            VAULT UNLOCKED · CIPHER REVEALED
          </Text>
        </View>
        <Text style={[styles.subtitle, { color: p.stageMuted }]}>
          The code was:
        </Text>
      </View>

      <View
        style={[
          styles.showcase,
          { backgroundColor: p.stageRaised, borderColor: p.stageBorder },
        ]}>
        <View style={styles.pegs} onLayout={onLayout} testID={testId(GAME_ID, 'secret-pegs')}>
          {secretCode.map((colorIndex, i) => (
            <View
              key={i}
              testID={testId(GAME_ID, 'secret-peg', String(i))}
              accessibilityLabel={`${COLOR_NAMES[colorIndex]} ${PEG_SHAPE_NAMES[colorIndex]}`}
              style={[
                styles.peg,
                {
                  width: pegSize,
                  height: pegSize,
                  borderRadius: radius,
                  backgroundColor: COLOR_PALETTE[colorIndex],
                },
              ]}>
              <View
                style={[styles.specularRing, { borderRadius: Math.max(0, radius - 2) }]}
                pointerEvents="none"
              />
              <View style={styles.glossArc} pointerEvents="none" />
              <PegSymbol colorIndex={colorIndex} size={Math.round(pegSize * 0.55)} />
            </View>
          ))}
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  banner: {
    alignItems: 'center',
    width: '100%',
    borderRadius: Radii.large,
    borderWidth: 2,
    overflow: 'hidden',
    paddingBottom: Spacing.three,
    gap: Spacing.twoHalf,
  },
  topRail: {
    height: 4,
    width: '100%',
  },
  headerBlock: {
    alignItems: 'center',
    gap: Spacing.one,
    paddingHorizontal: Spacing.three,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.oneHalf,
  },
  eyebrowDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  eyebrow: {
    fontFamily: Fonts.mono,
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '800',
    letterSpacing: 1.6,
  },
  subtitle: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  showcase: {
    width: '92%',
    borderRadius: Radii.medium,
    borderWidth: 1,
    paddingVertical: Spacing.twoHalf,
    paddingHorizontal: Spacing.two,
  },
  pegs: {
    flexDirection: 'row',
    gap: Spacing.two,
    width: '100%',
    justifyContent: 'center',
  },
  peg: {
    flexShrink: 0,
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.42)',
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
    borderColor: 'rgba(255, 255, 255, 0.25)',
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
});
